import type { Insertable, Selectable } from 'kysely'
import type { Cid } from '@atproto/lex-data'
import { AtUri, normalizeDatetimeAlways } from '@atproto/syntax'
import { NOTIFICATION_REASON } from '../../../../api/app/bsky/notification/constants.js'
import { com } from '../../../../lexicons.js'
import type { BackgroundQueue } from '../../background.js'
import { isCollabPostUri, syncCollabFeedItem } from '../../collab.js'
import type { DatabaseSchema } from '../../db/database-schema.js'
import type { Database } from '../../db/index.js'
import type { Notification } from '../../db/tables/notification.js'
import type { PostCollabAcceptance } from '../../db/tables/post-collab.js'
import { RecordProcessor } from '../processor.js'

/*
 * A collaborator's acceptance (see ../../collab.ts). It is stored even when no
 * invite names its author yet, because the author's record can arrive later
 * from another repo. Only the earliest acceptance per (account, post) counts;
 * later ones are duplicates.
 */

type IndexedAcceptance = Selectable<PostCollabAcceptance> & {
  /** Whether the invite named this account when the acceptance was indexed. */
  valid: boolean
}

const insertFn = async (
  db: DatabaseSchema,
  uri: AtUri,
  cid: Cid,
  obj: com.para.feed.collabAcceptance.Main,
  timestamp: string,
): Promise<IndexedAcceptance | null> => {
  const postUri = obj.subject.uri
  if (!isCollabPostUri(postUri) || new AtUri(postUri).host === uri.host) {
    return null
  }
  const inserted = await db
    .insertInto('post_collab_acceptance')
    .values({
      uri: uri.toString(),
      cid: cid.toString(),
      creator: uri.host,
      postUri,
      postCid: obj.subject.cid,
      createdAt: normalizeDatetimeAlways(obj.createdAt),
      indexedAt: timestamp,
    })
    .onConflict((oc) => oc.doNothing())
    .returningAll()
    .executeTakeFirst()
  if (!inserted) return null
  // Accepting withdraws an earlier private decline.
  await db
    .deleteFrom('post_collab_decline')
    .where('actorDid', '=', uri.host)
    .where('postUri', '=', postUri)
    .execute()
  const valid = await syncCollabFeedItem(db, postUri, uri.host)
  return { ...inserted, valid }
}

const findDuplicate = async (
  db: DatabaseSchema,
  uri: AtUri,
  obj: com.para.feed.collabAcceptance.Main,
): Promise<AtUri | null> => {
  const found = await db
    .selectFrom('post_collab_acceptance')
    .where('creator', '=', uri.host)
    .where('postUri', '=', obj.subject.uri)
    .select('uri')
    .executeTakeFirst()
  return found ? new AtUri(found.uri) : null
}

const deleteFn = async (
  db: DatabaseSchema,
  uri: AtUri,
): Promise<IndexedAcceptance | null> => {
  const deleted = await db
    .deleteFrom('post_collab_acceptance')
    .where('uri', '=', uri.toString())
    .returningAll()
    .executeTakeFirst()
  if (!deleted) return null
  await db
    .deleteFrom('feed_item')
    .where('uri', '=', deleted.uri)
    .where('type', '=', 'collab')
    .execute()
  return { ...deleted, valid: false }
}

const notifsForInsert = (
  acceptance: IndexedAcceptance,
): Insertable<Notification>[] =>
  acceptance.valid
    ? [
        {
          did: new AtUri(acceptance.postUri).host,
          author: acceptance.creator,
          recordUri: acceptance.uri,
          recordCid: acceptance.cid,
          reason: NOTIFICATION_REASON.COLLAB_ACCEPT,
          reasonSubject: acceptance.postUri,
          sortAt: acceptance.indexedAt,
        },
      ]
    : []

const notifsForDelete = (
  prev: IndexedAcceptance,
  replacedBy: IndexedAcceptance | null,
) => ({
  notifs: replacedBy ? notifsForInsert(replacedBy) : [],
  toDelete: [prev.uri],
})

export type PluginType = ReturnType<typeof makePlugin>

export const makePlugin = (db: Database, background: BackgroundQueue) =>
  new RecordProcessor(db, background, {
    schema: com.para.feed.collabAcceptance.main,
    insertFn,
    findDuplicate,
    deleteFn,
    notifsForInsert,
    notifsForDelete,
  })

export default makePlugin
