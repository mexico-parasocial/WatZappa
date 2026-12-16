import type { Kysely } from 'kysely'

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable('space_credential_recipient')
    .addColumn('registeredBy', 'varchar')
    .execute()
  await db.schema
    .createIndex('space_recipient_member')
    .on('space_credential_recipient')
    .columns(['space', 'registeredBy'])
    .execute()
}
export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropIndex('space_recipient_member').execute()
  await db.schema
    .alterTable('space_credential_recipient')
    .dropColumn('registeredBy')
    .execute()
}
