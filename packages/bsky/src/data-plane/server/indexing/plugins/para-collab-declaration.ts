import type { Selectable } from 'kysely'
import type { Cid } from '@atproto/lex-data'
import type { AtUri } from '@atproto/syntax'
import { com } from '../../../../lexicons.js'
import type { BackgroundQueue } from '../../background.js'
import { readAllowInvites } from '../../collab.js'
import type { DatabaseSchema } from '../../db/database-schema.js'
import type { Database } from '../../db/index.js'
import type { CollabDeclaration } from '../../db/tables/post-collab.js'
import { RecordProcessor } from '../processor.js'

/*
 * Who may invite an account to co-author. It is read when an invite is
 * indexed, so changing it never ends a collaboration that already exists.
 */

type IndexedDeclaration = Selectable<CollabDeclaration>

const insertFn = async (
  db: DatabaseSchema,
  uri: AtUri,
  cid: Cid,
  obj: com.para.feed.collabDeclaration.Main,
  timestamp: string,
): Promise<IndexedDeclaration | null> => {
  if (uri.rkey !== 'self') return null
  return (
    (await db
      .insertInto('collab_declaration')
      .values({
        uri: uri.toString(),
        cid: cid.toString(),
        creator: uri.host,
        allowInvites: readAllowInvites(obj.allowInvites),
        indexedAt: timestamp,
      })
      .onConflict((oc) => oc.doNothing())
      .returningAll()
      .executeTakeFirst()) ?? null
  )
}

const deleteFn = async (
  db: DatabaseSchema,
  uri: AtUri,
): Promise<IndexedDeclaration | null> =>
  (await db
    .deleteFrom('collab_declaration')
    .where('uri', '=', uri.toString())
    .returningAll()
    .executeTakeFirst()) ?? null

export type PluginType = ReturnType<typeof makePlugin>

export const makePlugin = (db: Database, background: BackgroundQueue) =>
  new RecordProcessor(db, background, {
    schema: com.para.feed.collabDeclaration.main,
    insertFn,
    findDuplicate: async () => null,
    deleteFn,
    notifsForInsert: () => [],
    notifsForDelete: () => ({ notifs: [], toDelete: [] }),
  })

export default makePlugin
