import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('space_notification_retry')
    .addColumn('space', 'varchar', (c) => c.notNull())
    .addColumn('repo', 'varchar', (c) => c.notNull())
    .addColumn('repoRev', 'varchar', (c) => c.notNull())
    .addColumn('data', 'blob', (c) => c.notNull())
    .addColumn('attempts', 'integer', (c) => c.notNull())
    .addColumn('retryAt', 'integer', (c) => c.notNull())
    .addColumn('expiresAt', 'integer', (c) => c.notNull())
    .addPrimaryKeyConstraint('space_notification_retry_pk', ['repo', 'space'])
    .execute()
  await db.schema
    .createIndex('space_notification_due')
    .on('space_notification_retry')
    .column('retryAt')
    .execute()
}
export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('space_notification_retry').execute()
}
