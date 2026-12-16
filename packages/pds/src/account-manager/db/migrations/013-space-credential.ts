import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('space_credential')
    .addColumn('digest', 'varchar', (c) => c.primaryKey())
    .addColumn('member', 'varchar', (c) => c.notNull())
    .addColumn('authority', 'varchar', (c) => c.notNull())
    .addColumn('expiresAt', 'integer', (c) => c.notNull())
    .execute()
  await db.schema
    .createIndex('space_credential_expiry')
    .on('space_credential')
    .column('expiresAt')
    .execute()
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('space_credential').execute()
}
