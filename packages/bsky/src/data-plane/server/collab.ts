import { AtUri } from '@atproto/syntax'
import type { DatabaseSchema } from './db/database-schema.js'

/*
 * Collab posts (PARA docs/collab-posts-spec.md). An author lists invitees in a
 * com.para.feed.collab record next to the post; an invitee becomes a
 * collaborator by publishing a com.para.feed.collabAcceptance. Neither record
 * alone grants anything: the pair is joined here, when either side is indexed,
 * and blocks are checked when the post is read.
 *
 * A valid pair puts a `collab` feed_item on the collaborator's feeds. Its `uri`
 * is the acceptance, so it can never be mistaken for the author's own item or
 * for a repost (PARA has none).
 */

export const MAX_COLLABORATORS = 5

/** Accepted later than this, the post re-enters feeds at acceptance time. */
export const LATE_ACCEPTANCE_MS = 24 * 60 * 60 * 1000

export const COLLAB_COLLECTION = 'com.para.feed.collab'
export const COLLAB_ACCEPTANCE_COLLECTION = 'com.para.feed.collabAcceptance'

const POST_COLLECTIONS = new Set(['app.bsky.feed.post', 'com.para.post'])

export const isCollabPostUri = (uri: string): boolean => {
  try {
    return POST_COLLECTIONS.has(new AtUri(uri).collection)
  } catch {
    return false
  }
}

export type AllowInvites = 'all' | 'following' | 'none'

export const readAllowInvites = (value: unknown): AllowInvites =>
  value === 'all' || value === 'none' ? value : 'following'

/**
 * Whether `inviteeDid` currently accepts invitations from `authorDid`. With no
 * declaration only accounts the invitee follows may invite them.
 */
export const canInvite = async (
  db: DatabaseSchema,
  authorDid: string,
  inviteeDid: string,
): Promise<boolean> => {
  if (authorDid === inviteeDid) return false
  const declaration = await db
    .selectFrom('collab_declaration')
    .where('creator', '=', inviteeDid)
    .select('allowInvites')
    .executeTakeFirst()
  const allow = readAllowInvites(declaration?.allowInvites)
  if (allow === 'all') return true
  if (allow === 'none') return false
  const follow = await db
    .selectFrom('follow')
    .where('creator', '=', inviteeDid)
    .where('subjectDid', '=', authorDid)
    .select('uri')
    .executeTakeFirst()
  return !!follow
}

/** The collaborator's acceptance that counts: their earliest for the post. */
export const findAcceptance = async (
  db: DatabaseSchema,
  postUri: string,
  did: string,
) =>
  db
    .selectFrom('post_collab_acceptance')
    .where('postUri', '=', postUri)
    .where('creator', '=', did)
    .selectAll()
    .orderBy('indexedAt', 'asc')
    .executeTakeFirst()

/** True when the author's invite names `did` and was eligible when indexed. */
export const findEligibleInvite = async (
  db: DatabaseSchema,
  postUri: string,
  did: string,
) =>
  db
    .selectFrom('post_collab_invite')
    .where('postUri', '=', postUri)
    .where('subjectDid', '=', did)
    .where('eligible', '=', true)
    .selectAll()
    .executeTakeFirst()

const sortAtFor = (postSortAt: string, acceptedAt: string): string => {
  const post = Date.parse(postSortAt)
  const accepted = Date.parse(acceptedAt)
  if (Number.isNaN(post) || Number.isNaN(accepted)) return postSortAt
  return accepted - post > LATE_ACCEPTANCE_MS ? acceptedAt : postSortAt
}

/**
 * Makes the collaborator's `collab` feed item match the current invite and
 * acceptance. Returns true when the pair is valid. Idempotent, so it is safe to
 * call from every side of the join, in any indexing order.
 */
export const syncCollabFeedItem = async (
  db: DatabaseSchema,
  postUri: string,
  did: string,
): Promise<boolean> => {
  const [invite, acceptance, postItem] = await Promise.all([
    findEligibleInvite(db, postUri, did),
    findAcceptance(db, postUri, did),
    db
      .selectFrom('feed_item')
      .where('uri', '=', postUri)
      .where('type', '=', 'post')
      .select('sortAt')
      .executeTakeFirst(),
  ])
  const valid = !!invite && !!acceptance
  if (!valid || !postItem) {
    await db
      .deleteFrom('feed_item')
      .where('postUri', '=', postUri)
      .where('originatorDid', '=', did)
      .where('type', '=', 'collab')
      .execute()
    return valid
  }
  await db
    .insertInto('feed_item')
    .values({
      type: 'collab',
      uri: acceptance.uri,
      cid: acceptance.cid,
      postUri,
      originatorDid: did,
      sortAt: sortAtFor(postItem.sortAt, acceptance.indexedAt),
    })
    .onConflict((oc) => oc.doNothing())
    .execute()
  return true
}

/** Re-joins every invitee of a post, e.g. once the post itself is indexed. */
export const syncCollabFeedItemsForPost = async (
  db: DatabaseSchema,
  postUri: string,
) => {
  const invitees = await db
    .selectFrom('post_collab_invite')
    .where('postUri', '=', postUri)
    .select('subjectDid')
    .execute()
  for (const { subjectDid } of invitees) {
    await syncCollabFeedItem(db, postUri, subjectDid)
  }
}

/** Removes a deleted post's invites and its collaborators' feed items. */
export const deleteCollabsForPost = async (
  db: DatabaseSchema,
  postUri: string,
) => {
  await Promise.all([
    db
      .deleteFrom('post_collab_invite')
      .where('postUri', '=', postUri)
      .execute(),
    db
      .deleteFrom('feed_item')
      .where('postUri', '=', postUri)
      .where('type', '=', 'collab')
      .execute(),
  ])
}
