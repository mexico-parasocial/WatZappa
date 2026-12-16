import { expect, it, vi } from 'vitest'
import { communitySpaceAccess } from '../src/data-plane/server/community-space-access.js'
import type { Database } from '../src/data-plane/server/db/index.js'

const authority = 'did:plc:community'
const subject = 'did:plc:alice'
function fixture() {
  const row = {
    did: subject,
    status: 'active',
    offices: [] as string[],
    since: 1,
    suspendedUntil: null,
  }
  const query = {
    selectFrom: vi.fn().mockReturnThis(),
    selectAll: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    execute: vi.fn(async () => [row]),
  }
  const db = { db: query } as unknown as Database
  const check = (audience: Parameters<typeof communitySpaceAccess>[3]) =>
    communitySpaceAccess(db, authority, subject, audience)
  return { row, query, check }
}
it('rechecks the folded membership after appointment and removal', async () => {
  const { row, query, check } = fixture()
  expect(await check('announcements')).toBe('read')
  expect(query.where).toHaveBeenCalledWith('community', '=', authority)
  expect(query.where).toHaveBeenCalledWith('did', 'in', [subject])
  row.offices = ['moderator']
  expect(await check('moderation')).toBe('read-write')
  expect(await check('announcements')).toBe('read-write')
  row.offices = []
  expect(await check('moderation')).toBe('none')
  expect(await check('members')).toBe('read-write')
})
it('denies council even to owners and denies suspended or absent members', async () => {
  const { row, query, check } = fixture()
  row.offices = ['owner']
  expect(await check('council')).toBe('none')
  row.status = 'suspended'
  expect(await check('members')).toBe('none')
  query.execute.mockResolvedValueOnce([])
  expect(await check('announcements')).toBe('none')
})
