import type { CommunityPatch } from '@atproto/common'
import { getDb, getMigrator } from '../src/actor-store/db/index.js'
import { SpaceTransactor } from '../src/actor-store/space/transactor.js'
import {
  communitySpaceUri,
  projectCommunitySpace,
} from '../src/para/community/space.js'
import { CommunityStore } from '../src/para/community/store.js'

it('backfills earlier members and rolls back roster changes with the chain', async () => {
  await using db = getDb(':memory:')
  const migrator = getMigrator(db)
  await migrator.migrateToOrThrow('006')
  await migrator.migrateToLatestOrThrow()
  const authority = 'did:web:community.example'
  const alice = 'did:web:alice.example'
  const uri = communitySpaceUri(authority)
  const roster = new SpaceTransactor(authority, db)
  const fold = new CommunityStore(db)
  const patch: CommunityPatch = {
    members: [],
    openedOffers: [],
    closedOffers: [],
    effects: [],
  }
  const head = { seq: 1, uri: 'event-1', cid: 'first' }
  await fold.apply(
    {
      ...patch,
      members: [[alice, { status: 'active', offices: [], since: 1 }]],
    },
    {
      ...head,
      settings: { governanceMode: 'hierarchical', admissionMode: 'open' },
    },
  )
  await projectCommunitySpace(
    { community: fold, space: roster },
    authority,
    patch,
  )
  expect(await roster.getMember(uri, alice)).toEqual({ read: 1, write: 1 })
  const serviceDid = 'did:web:syncer.example'
  await roster.recordCredentialRecipient({
    space: uri,
    serviceDid,
    serviceEndpoint: 'https://syncer.example',
    registeredBy: alice,
    expiresAt: new Date(Date.now() + 60000).toISOString(),
  })
  const block = (abort: boolean) =>
    db.transaction(async (tx) => {
      const community = new CommunityStore(tx)
      const space = new SpaceTransactor(authority, tx)
      const change: CommunityPatch = {
        ...patch,
        members: [[alice, { status: 'blocked', offices: [], since: 2 }]],
      }
      await community.apply(change, { seq: 2, uri: 'event-2', cid: 'second' })
      await projectCommunitySpace({ community, space }, authority, change)
      expect(await space.getMember(uri, alice)).toBeUndefined()
      expect(await space.getCredentialRecipients(uri)).toHaveLength(0)
      if (abort) throw new Error('abort event')
    })
  await expect(block(true)).rejects.toThrow('abort event')
  expect(await fold.isActiveMember(alice)).toBe(true)
  expect(await roster.getMember(uri, alice)).toEqual({ read: 1, write: 1 })
  expect(await roster.getCredentialRecipients(uri)).toHaveLength(1)
  await block(false)
  expect(await roster.getCredentialRecipients(uri)).toHaveLength(0)
  expect(await fold.isActiveMember(alice)).toBe(false)
  expect(await roster.getMember(uri, alice)).toBeUndefined()
})
