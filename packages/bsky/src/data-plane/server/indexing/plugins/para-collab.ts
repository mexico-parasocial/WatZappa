import type { Insertable } from 'kysely'
import type { Cid } from '@atproto/lex-data'
import { AtUri, normalizeDatetimeAlways } from '@atproto/syntax'
import { NOTIFICATION_REASON } from '../../../../api/app/bsky/notification/constants.js'
import { com } from '../../../../lexicons.js'
import type { BackgroundQueue } from '../../background.js'
import {
  MAX_COLLABORATORS,
  canInvite,
  findAcceptance,
  isCollabPostUri,
  syncCollabFeedItem,
} from '../../collab.js'
import type { DatabaseSchema } from '../../db/database-schema.js'
import type { Database } from '../../db/index.js'
import type { Notification } from '../../db/tables/notification.js'
import { RecordProcessor } from '../processor.js'

/*
 * An author's invite list for one of their posts (see ../../collab.ts). Edits
 * arrive as delete + insert of the same URI, so `insertFn` must rebuild the
 * whole list and `deleteFn` must undo all of it.
 */

type IndexedCollab = {
  uri: string
  cid: string
  author: string
  postUri: string
  indexedAt: string
  /** Every invitee in the record, in display order. */
  invitees: string[]
  /** Invitees that passed their invite settings. Only these are notified. */
  eligible: string[]
}

type Notif = Insertable<Notification>

const insertFn = async (
  db: DatabaseSchema,
  uri: AtUri,
  cid: Cid,
  obj: com.para.feed.collab.Main,
  timestamp: string,
): Promise<IndexedCollab | null> => {
  let postUri: AtUri
  try {
    postUri = new AtUri(obj.post)
  } catch {
    return null
  }
  // The invite lives beside the post, like a threadgate, so only the post's
  // author can write it.
  if (
    postUri.host !== uri.host ||
    postUri.rkey !== uri.rkey ||
    !isCollabPostUri(obj.post)
  ) {
    return null
  }
  // Replies cannot be co-authored. A post that is not indexed yet is let
  // through; its own indexing re-joins the invites.
  const reply = await db
    .selectFrom('post')
    .where('uri', '=', obj.post)
    .where('replyParent', 'is not', null)
    .select('uri')
    .unionAll(
      db
        .selectFrom('para_post')
        .where('uri', '=', obj.post)
        .where('replyParent', 'is not', null)
        .select('uri'),
    )
    .executeTakeFirst()
  if (reply) return null

  const seen = new Set<string>()
  const invitees: { did: string; invitedAt: string }[] = []
  for (const invitee of obj.invitees) {
    if (invitees.length >= MAX_COLLABORATORS) break
    if (invitee.did === uri.host || seen.has(invitee.did)) continue
    seen.add(invitee.did)
    invitees.push({
      did: invitee.did,
      invitedAt: normalizeDatetimeAlways(invitee.invitedAt),
    })
  }

  const rows = await Promise.all(
    invitees.map(async (invitee, position) => {
      // Someone who already accepted stays a collaborator when the author
      // edits the list, even if they have since closed their invitations.
      const eligible =
        (await canInvite(db, uri.host, invitee.did)) ||
        !!(await findAcceptance(db, obj.post, invitee.did))
      return {
        postUri: obj.post,
        subjectDid: invitee.did,
        authorDid: uri.host,
        collabUri: uri.toString(),
        position,
        eligible,
        invitedAt: invitee.invitedAt,
        indexedAt: timestamp,
      }
    }),
  )
  if (rows.length) {
    await db
      .insertInto('post_collab_invite')
      .values(rows)
      .onConflict((oc) => oc.doNothing())
      .execute()
  }
  for (const row of rows) {
    await syncCollabFeedItem(db, row.postUri, row.subjectDid)
  }
  return {
    uri: uri.toString(),
    cid: cid.toString(),
    author: uri.host,
    postUri: obj.post,
    indexedAt: timestamp,
    invitees: rows.map((row) => row.subjectDid),
    eligible: rows.filter((row) => row.eligible).map((row) => row.subjectDid),
  }
}

const findDuplicate = async (): Promise<AtUri | null> => null

const deleteFn = async (
  db: DatabaseSchema,
  uri: AtUri,
): Promise<IndexedCollab | null> => {
  const rows = await db
    .deleteFrom('post_collab_invite')
    .where('collabUri', '=', uri.toString())
    .returningAll()
    .execute()
  if (!rows.length) return null
  for (const row of rows) {
    await syncCollabFeedItem(db, row.postUri, row.subjectDid)
  }
  const ordered = rows.sort((a, b) => a.position - b.position)
  return {
    uri: uri.toString(),
    cid: '',
    author: uri.host,
    postUri: ordered[0].postUri,
    indexedAt: ordered[0].indexedAt,
    invitees: ordered.map((row) => row.subjectDid),
    eligible: ordered
      .filter((row) => row.eligible)
      .map((row) => row.subjectDid),
  }
}

const inviteNotifs = (collab: IndexedCollab, dids: string[]): Notif[] =>
  dids.map((did) => ({
    did,
    author: collab.author,
    recordUri: collab.uri,
    recordCid: collab.cid,
    reason: NOTIFICATION_REASON.COLLAB_INVITE,
    reasonSubject: collab.postUri,
    sortAt: collab.indexedAt,
  }))

const notifsForInsert = (collab: IndexedCollab) =>
  inviteNotifs(collab, collab.eligible)

// An edit notifies only the newly invited. Earlier invitations keep their
// notification, since the record URI they point at is unchanged.
const notifsForDelete = (
  prev: IndexedCollab,
  replacedBy: IndexedCollab | null,
) => {
  if (!replacedBy) {
    return { notifs: [], toDelete: [prev.uri] }
  }
  const before = new Set(prev.eligible)
  return {
    notifs: inviteNotifs(
      replacedBy,
      replacedBy.eligible.filter((did) => !before.has(did)),
    ),
    toDelete: [],
  }
}

export type PluginType = ReturnType<typeof makePlugin>

export const makePlugin = (db: Database, background: BackgroundQueue) =>
  new RecordProcessor(db, background, {
    schema: com.para.feed.collab.main,
    insertFn,
    findDuplicate,
    deleteFn,
    notifsForInsert,
    notifsForDelete,
  })

export default makePlugin
