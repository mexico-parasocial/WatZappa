import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('post_collab_invite')
    .addColumn('postUri', 'varchar', (col) => col.notNull())
    .addColumn('subjectDid', 'varchar', (col) => col.notNull())
    .addColumn('authorDid', 'varchar', (col) => col.notNull())
    .addColumn('collabUri', 'varchar', (col) => col.notNull())
    .addColumn('position', 'integer', (col) => col.notNull())
    .addColumn('eligible', 'boolean', (col) => col.notNull())
    .addColumn('invitedAt', 'varchar', (col) => col.notNull())
    .addColumn('indexedAt', 'varchar', (col) => col.notNull())
    .addPrimaryKeyConstraint('post_collab_invite_pkey', [
      'postUri',
      'subjectDid',
    ])
    .execute()
  await db.schema
    .createIndex('post_collab_invite_subject_idx')
    .on('post_collab_invite')
    .columns(['subjectDid', 'invitedAt', 'postUri'])
    .execute()
  await db.schema
    .createIndex('post_collab_invite_collab_uri_idx')
    .on('post_collab_invite')
    .column('collabUri')
    .execute()

  await db.schema
    .createTable('post_collab_acceptance')
    .addColumn('uri', 'varchar', (col) => col.primaryKey())
    .addColumn('cid', 'varchar', (col) => col.notNull())
    .addColumn('creator', 'varchar', (col) => col.notNull())
    .addColumn('postUri', 'varchar', (col) => col.notNull())
    .addColumn('postCid', 'varchar', (col) => col.notNull())
    .addColumn('createdAt', 'varchar', (col) => col.notNull())
    .addColumn('indexedAt', 'varchar', (col) => col.notNull())
    .addUniqueConstraint('post_collab_acceptance_creator_post_unique', [
      'creator',
      'postUri',
    ])
    .execute()
  await db.schema
    .createIndex('post_collab_acceptance_post_idx')
    .on('post_collab_acceptance')
    .column('postUri')
    .execute()

  // Declines are AppView state, never a repo record, so nobody can list who
  // turned down whom.
  await db.schema
    .createTable('post_collab_decline')
    .addColumn('actorDid', 'varchar', (col) => col.notNull())
    .addColumn('postUri', 'varchar', (col) => col.notNull())
    .addColumn('createdAt', 'varchar', (col) => col.notNull())
    .addPrimaryKeyConstraint('post_collab_decline_pkey', [
      'actorDid',
      'postUri',
    ])
    .execute()

  await db.schema
    .createTable('collab_declaration')
    .addColumn('uri', 'varchar', (col) => col.primaryKey())
    .addColumn('cid', 'varchar', (col) => col.notNull())
    .addColumn('creator', 'varchar', (col) => col.notNull().unique())
    .addColumn('allowInvites', 'varchar', (col) => col.notNull())
    .addColumn('indexedAt', 'varchar', (col) => col.notNull())
    .execute()
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('collab_declaration').execute()
  await db.schema.dropTable('post_collab_decline').execute()
  await db.schema.dropTable('post_collab_acceptance').execute()
  await db.schema.dropTable('post_collab_invite').execute()
}
