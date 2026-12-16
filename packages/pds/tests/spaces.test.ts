import { randomUUID } from 'node:crypto'
import { type SeedClient, TestNetworkNoAppView } from '@atproto/dev-env'
import {
  COMMIT_MAC_TYPE,
  LtHash,
  MAC_HEADER,
  RECORD_MAC_TYPE,
  WANT_MAC_HEADER,
  encapsulate,
  formatWantMacHeader,
  parseMacHeader,
  verifyRecord,
  verifyRepoStarFull,
} from '@atproto/space'
import { type DidString, SpaceRef } from '@atproto/syntax'
import { getMigrator } from '../src/actor-store/db/index.js'
import basicSeed from './seeds/basic.js'

/*
 * The repo-host half of atproto Spaces (api/com/atproto/space): an account's own
 * space repos, behind PDS_SPACES_ENABLED, OAuth sessions only (CD-P3).
 *
 * OAuth tokens are stubbed rather than minted through a browser flow, the
 * reference PDS's approach: `authenticateRequest` is replaced, so the scope
 * check, the handlers and storage are all real. A request has to present a DPoP
 * authorization header to take the OAuth path at all.
 */

const SPACE_TYPE = 'com.example.group'
const COLLECTION = 'com.example.note'
const OTHER_COLLECTION = 'com.example.other'

type Res = { status: number; body: any; bytes: Uint8Array; headers: Headers }

describe('spaces', () => {
  let network: TestNetworkNoAppView
  let sc: SeedClient
  let alice: DidString
  let bob: DidString
  let carol: DidString

  // Set per call by asOAuth and read by the stub.
  let oauth: { did: string; scope: string } | undefined

  beforeAll(async () => {
    network = await TestNetworkNoAppView.create({
      pds: { spacesEnabled: true },
    })
    sc = network.getSeedClient()
    await basicSeed(sc)
    alice = sc.dids.alice as DidString
    bob = sc.dids.bob as DidString
    carol = sc.dids.carol as DidString

    const verifier = network.pds.ctx.authVerifier.oauthVerifier
    const real = verifier.authenticateRequest.bind(verifier)
    verifier.authenticateRequest = (async (...args: unknown[]) => {
      if (!oauth) return (real as (...a: unknown[]) => unknown)(...args)
      return { sub: oauth.did, scope: oauth.scope }
    }) as typeof verifier.authenticateRequest
  })

  afterAll(async () => {
    await network.close()
  })

  const spaceOf = (authority: string, skey = 'self') =>
    `at://${authority}/space/${SPACE_TYPE}/${skey}`

  const grant = (authority: string, params: string) =>
    `atproto space:${SPACE_TYPE}?authority=${authority}&${params}`

  const fullGrant = (authority: string) =>
    grant(
      authority,
      `collection=${COLLECTION}&action=read&action=create&action=update&action=delete`,
    )

  const call = async (
    nsid: string,
    opts: {
      headers?: Record<string, string>
      params?: Record<string, string | number | boolean>
      body?: unknown
    } = {},
  ): Promise<Res> => {
    const url = new URL(`/xrpc/${nsid}`, network.pds.url)
    for (const [key, value] of Object.entries(opts.params ?? {})) {
      url.searchParams.set(key, String(value))
    }
    const res = await fetch(url, {
      method: opts.body === undefined ? 'GET' : 'POST',
      headers: {
        ...opts.headers,
        ...(opts.body === undefined
          ? {}
          : { 'content-type': 'application/json' }),
      },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    })
    const bytes = new Uint8Array(await res.arrayBuffer())
    let body: any
    try {
      body = JSON.parse(new TextDecoder().decode(bytes))
    } catch {
      body = undefined
    }
    return { status: res.status, body, bytes, headers: res.headers }
  }

  const asOAuth = async <T>(
    did: string,
    scope: string,
    fn: (headers: Record<string, string>) => Promise<T>,
  ): Promise<T> => {
    oauth = { did, scope }
    try {
      return await fn({ authorization: 'DPoP test-oauth-token' })
    } finally {
      oauth = undefined
    }
  }

  const note = (text: string) => ({ $type: COLLECTION, text })

  const seedSpace = (did: DidString, space: string) =>
    network.pds.ctx.actorStore.transact(did, (tx) =>
      tx.space.createSpace(SpaceRef.parse(space).toString(), {
        readPolicy: 'member-list',
        readManagingApp: null,
        writePolicy: 'member-list',
        writeManagingApp: null,
        appAccessType: 'open',
        appAllowed: '[]',
      }),
    )

  const create = (
    headers: Record<string, string>,
    did: string,
    space: string,
    rkey: string,
    record: unknown = note(rkey),
    collection = COLLECTION,
  ) =>
    call('com.atproto.space.createRecord', {
      headers,
      body: { space, repo: did, collection, rkey, record },
    })

  describe('own space repo, over OAuth', () => {
    it('announces Spaces only when its routes are enabled', async () => {
      const res = await call('com.atproto.server.describeServer')
      expect(res.status).toBe(200)
      expect(res.body.spacesAlpha).toBe(true)
    })

    it('requires explicit creation before an owner writes', async () => {
      const space = spaceOf(alice, 'never-created')
      await asOAuth(alice, fullGrant(alice), async (headers) => {
        const res = await create(headers, alice, space, 'no-implicit-space')
        expect(res.status).toBe(400)
        expect(res.body.error).toBe('SpaceNotFound')
      })
      expect(
        await network.pds.ctx.actorStore.read(alice, (store) =>
          store.space.getSpace(space),
        ),
      ).toBeNull()
    })

    it('writes, reads, lists, updates and deletes a record', async () => {
      const space = spaceOf(alice, 'crud')
      await seedSpace(alice, space)
      await asOAuth(alice, fullGrant(alice), async (headers) => {
        const created = await create(headers, alice, space, 'one')
        expect(created.status).toBe(200)
        expect(created.body.uri).toBe(`${space}/${alice}/${COLLECTION}/one`)
        expect(created.body.validationStatus).toBe('unknown')

        const got = await call('com.atproto.space.getRecord', {
          headers,
          params: { space, repo: alice, collection: COLLECTION, rkey: 'one' },
        })
        expect(got.status).toBe(200)
        expect(got.body.value).toEqual(note('one'))
        expect(got.body.cid).toBe(created.body.cid)

        const put = await call('com.atproto.space.putRecord', {
          headers,
          body: {
            space,
            repo: alice,
            collection: COLLECTION,
            rkey: 'one',
            record: note('one, edited'),
          },
        })
        expect(put.status).toBe(200)
        expect(put.body.cid).not.toBe(created.body.cid)

        await create(headers, alice, space, 'two')
        const listed = await call('com.atproto.space.listRecords', {
          headers,
          params: { space, repo: alice },
        })
        expect(listed.status).toBe(200)
        expect(listed.body.records.map((r: any) => r.rkey).sort()).toEqual([
          'one',
          'two',
        ])

        const deleted = await call('com.atproto.space.deleteRecord', {
          headers,
          body: { space, repo: alice, collection: COLLECTION, rkey: 'two' },
        })
        expect(deleted.status).toBe(200)
        // Idempotent, as com.atproto.repo.deleteRecord is.
        const again = await call('com.atproto.space.deleteRecord', {
          headers,
          body: { space, repo: alice, collection: COLLECTION, rkey: 'two' },
        })
        expect(again.status).toBe(200)

        const gone = await call('com.atproto.space.getRecord', {
          headers,
          params: { space, repo: alice, collection: COLLECTION, rkey: 'two' },
        })
        expect(gone.status).toBe(400)
        expect(gone.body.error).toBe('RecordNotFound')
      })
    })

    it('applies a batch as one revision', async () => {
      const space = spaceOf(alice, 'batch')
      await seedSpace(alice, space)
      await asOAuth(alice, fullGrant(alice), async (headers) => {
        const res = await call('com.atproto.space.applyWrites', {
          headers,
          body: {
            space,
            repo: alice,
            writes: [
              {
                $type: 'com.atproto.space.applyWrites#create',
                collection: COLLECTION,
                rkey: 'a',
                value: note('a'),
              },
              {
                $type: 'com.atproto.space.applyWrites#create',
                collection: COLLECTION,
                rkey: 'b',
                value: note('b'),
              },
            ],
          },
        })
        expect(res.status).toBe(200)
        expect(res.body.results).toHaveLength(2)

        const ops = await call('com.atproto.space.listRepoOps', {
          headers,
          params: { space, repo: alice },
        })
        expect(ops.status).toBe(200)
        expect(ops.body.ops).toHaveLength(2)
        expect(new Set(ops.body.ops.map((op: any) => op.rev)).size).toBe(1)
        expect(ops.body.commit).toBeDefined()
      })
    })

    it('clears repo records and oplog atomically while leaving other spaces intact', async () => {
      const space = spaceOf(alice, 'clear-internal')
      const other = spaceOf(alice, 'clear-other')
      await seedSpace(alice, space)
      await seedSpace(alice, other)
      await asOAuth(alice, fullGrant(alice), async (headers) => {
        expect((await create(headers, alice, space, 'one')).status).toBe(200)
        expect((await create(headers, alice, other, 'one')).status).toBe(200)
      })
      const ctx = network.pds.ctx
      const old = await ctx.actorStore.read(alice, (store) =>
        store.space.getRepoState(space),
      )
      const ref = SpaceRef.parse(space).toString()
      const result = await ctx.actorStore.transact(alice, (tx) =>
        tx.space.clearRecords(ref),
      )
      expect(result).not.toBeNull()
      expect(result!.rev > old!.rev!).toBe(true)
      expect([...result!.setHash]).toEqual([...new LtHash().state()])
      expect(
        await ctx.actorStore.read(alice, (store) =>
          store.space.listCollections(space),
        ),
      ).toEqual([])
      await asOAuth(alice, fullGrant(alice), async (headers) => {
        const cleared = await call('com.atproto.space.listRepoOps', {
          headers,
          params: { space, repo: alice },
        })
        expect(cleared.body.ops).toEqual([])
        const retained = await call('com.atproto.space.getRecord', {
          headers,
          params: {
            space: other,
            repo: alice,
            collection: COLLECTION,
            rkey: 'one',
          },
        })
        expect(retained.status).toBe(200)
      })
      expect(
        await ctx.actorStore.transact(alice, (tx) =>
          tx.space.clearRecords(ref),
        ),
      ).toBeNull()
    })

    it('requires delete grants for every collection before clearing', async () => {
      const space = spaceOf(alice, 'clear-route')
      await seedSpace(alice, space)
      const both = grant(
        alice,
        `collection=${COLLECTION}&collection=${OTHER_COLLECTION}&action=read&action=create&action=delete`,
      )
      await asOAuth(alice, both, async (headers) => {
        expect((await create(headers, alice, space, 'one')).status).toBe(200)
        expect(
          (
            await create(
              headers,
              alice,
              space,
              'two',
              { $type: OTHER_COLLECTION, text: 'two' },
              OTHER_COLLECTION,
            )
          ).status,
        ).toBe(200)
      })
      await asOAuth(alice, fullGrant(alice), async (headers) => {
        const denied = await call('com.atproto.space.clearRecords', {
          headers,
          body: { space, repo: alice },
        })
        expect(denied.status).toBeGreaterThanOrEqual(400)
        expect(denied.body.message).toMatch(/space:/)
      })
      expect(
        await network.pds.ctx.actorStore.read(alice, (store) =>
          store.space.listCollections(space),
        ),
      ).toHaveLength(2)
      await asOAuth(alice, both, async (headers) => {
        const cleared = await call('com.atproto.space.clearRecords', {
          headers,
          body: { space, repo: alice },
        })
        expect(cleared.status).toBe(200)
        const repeated = await call('com.atproto.space.clearRecords', {
          headers,
          body: { space, repo: alice },
        })
        expect(repeated.status).toBe(200)
      })
      expect(
        await network.pds.ctx.actorStore.read(alice, (store) =>
          store.space.listCollections(space),
        ),
      ).toEqual([])
    })

    it('serves a STAR repo authenticated by a KEM response MAC', async () => {
      const space = spaceOf(alice, 'export')
      await seedSpace(alice, space)
      await asOAuth(alice, fullGrant(alice), async (headers) => {
        await create(headers, alice, space, 'x')
        await create(headers, alice, space, 'y')

        const latest = await call('com.atproto.space.getLatestCommit', {
          headers,
          params: { space, repo: alice },
        })
        expect(latest.status).toBe(200)

        const kemKey = await network.pds.ctx.actorStore.kemKeypair(alice)
        expect(kemKey).toBeDefined()
        const { keyShare, sharedSecret } = await encapsulate(kemKey!.did())
        const star = await call('com.atproto.space.getRepo', {
          headers: {
            ...headers,
            [WANT_MAC_HEADER]: formatWantMacHeader(COMMIT_MAC_TYPE, keyShare),
          },
          params: { space, repo: alice },
        })
        expect(star.status).toBe(200)
        expect([...star.bytes.subarray(0, 4)]).toEqual([0x2a, 0x6c, 0x01, 0])
        const verified = await verifyRepoStarFull([star.bytes], {
          space,
          repo: alice,
          sharedSecret,
          mac: parseMacHeader(
            star.headers.get(MAC_HEADER) ?? undefined,
            COMMIT_MAC_TYPE,
          ),
        })
        expect(verified.records.map((r) => r.rkey).sort()).toEqual(['x', 'y'])
        expect(verified.commit.rev).toBe(latest.body.commit.rev)
        expect(star.headers.get('vary')).toContain(WANT_MAC_HEADER)
        expect(star.headers.get('access-control-expose-headers')).toContain(
          MAC_HEADER,
        )
      })
    })

    it('authenticates a single record and refuses a malformed MAC request', async () => {
      const space = spaceOf(alice, 'record-mac')
      await seedSpace(alice, space)
      await asOAuth(alice, fullGrant(alice), async (headers) => {
        const created = await create(headers, alice, space, 'proof')
        const kemKey = await network.pds.ctx.actorStore.kemKeypair(alice)
        const { keyShare, sharedSecret } = await encapsulate(kemKey!.did())
        const record = await call('com.atproto.space.getRecord', {
          headers: {
            ...headers,
            [WANT_MAC_HEADER]: formatWantMacHeader(RECORD_MAC_TYPE, keyShare),
          },
          params: { space, repo: alice, collection: COLLECTION, rkey: 'proof' },
        })
        expect(record.status).toBe(200)
        expect(
          await verifyRecord(record.body, {
            uri: created.body.uri,
            sharedSecret,
            mac: parseMacHeader(
              record.headers.get(MAC_HEADER) ?? undefined,
              RECORD_MAC_TYPE,
            ),
          }),
        ).toBe(true)
        const malformed = await call('com.atproto.space.getLatestCommit', {
          headers: { ...headers, [WANT_MAC_HEADER]: 'bad' },
          params: { space, repo: alice },
        })
        expect(malformed.status).toBe(400)
        expect(malformed.body.error).toBe('BadSpaceMac')
      })
    })

    it('migrates a store created before Spaces on first use', async () => {
      const store = network.pds.ctx.actorStore
      const db = await store.openDb(carol)
      try {
        await getMigrator(db).migrateToOrThrow('001')
      } finally {
        db.close()
      }
      ;(store as unknown as { upToDate: Set<string> }).upToDate.delete(carol)

      await asOAuth(
        carol,
        `${fullGrant(carol)}&manage=create`,
        async (headers) => {
          const created = await call('com.atproto.simplespace.createSpace', {
            headers,
            body: {
              spaceType: SPACE_TYPE,
              skey: 'self',
              readPolicy: {
                $type: 'com.atproto.simplespace.defs#memberListPolicy',
              },
              writePolicy: {
                $type: 'com.atproto.simplespace.defs#memberListPolicy',
              },
              appAccess: { $type: 'com.atproto.simplespace.defs#open' },
            },
          })
          expect(created.status).toBe(200)
          const res = await create(headers, carol, spaceOf(carol), 'first')
          expect(res.status).toBe(200)
        },
      )
    })
  })

  describe('refusals', () => {
    it('refuses a password session (CD-P3)', async () => {
      const headers = sc.getHeaders(alice)
      const write = await create(headers, alice, spaceOf(alice), 'nope')
      expect(write.status).toBe(401)
      expect(write.body.error).toBe('OAuthRequired')

      const read = await call('com.atproto.space.listRecords', {
        headers,
        params: { space: spaceOf(alice), repo: alice },
      })
      expect(read.status).toBe(401)
      expect(read.body.error).toBe('OAuthRequired')
    })

    it('refuses a legacy OAuth token without a space grant', async () => {
      await asOAuth(alice, 'atproto transition:generic', async (headers) => {
        const res = await create(headers, alice, spaceOf(alice), 'legacy')
        expect(res.status).toBeGreaterThanOrEqual(400)
        expect(res.body.message).toMatch(/space:/)
      })
    })

    it('enforces the collection and action a grant names', async () => {
      const space = spaceOf(alice, 'scoped')
      await seedSpace(alice, space)
      const createOnly = grant(alice, `collection=${COLLECTION}&action=create`)
      await asOAuth(alice, createOnly, async (headers) => {
        expect((await create(headers, alice, space, 'ok')).status).toBe(200)

        const otherCollection = await create(
          headers,
          alice,
          space,
          'no',
          { $type: OTHER_COLLECTION, text: 'no' },
          OTHER_COLLECTION,
        )
        expect(otherCollection.status).toBeGreaterThanOrEqual(400)
        expect(otherCollection.body.message).toMatch(/space:/)

        const del = await call('com.atproto.space.deleteRecord', {
          headers,
          body: { space, repo: alice, collection: COLLECTION, rkey: 'ok' },
        })
        expect(del.status).toBeGreaterThanOrEqual(400)
        expect(del.body.message).toMatch(/space:/)

        const read = await call('com.atproto.space.listRecords', {
          headers,
          params: { space, repo: alice },
        })
        expect(read.status).toBeGreaterThanOrEqual(400)
        expect(read.body.message).toMatch(/space:/)
      })
    })

    it('refuses a write into a space another account governs', async () => {
      const space = spaceOf(bob)
      await asOAuth(alice, fullGrant(bob), async (headers) => {
        const res = await create(headers, alice, space, 'foreign')
        expect(res.status).toBe(400)
        expect(res.body.error).toBe('SpaceNotSupported')
      })
    })

    it('refuses a write to another account repo', async () => {
      await asOAuth(alice, fullGrant(bob), async (headers) => {
        const res = await create(headers, bob, spaceOf(bob), 'impersonated')
        expect(res.status).toBe(403)
      })
    })

    it('does not reveal another account repo', async () => {
      const space = spaceOf(alice, 'private')
      await seedSpace(alice, space)
      await asOAuth(alice, fullGrant(alice), (headers) =>
        create(headers, alice, space, 'mine'),
      )
      await asOAuth(bob, fullGrant(alice), async (headers) => {
        const res = await call('com.atproto.space.getRecord', {
          headers,
          params: { space, repo: alice, collection: COLLECTION, rkey: 'mine' },
        })
        expect(res.status).toBe(400)
        expect(res.body.error).toBe('RepoNotFound')
      })
    })

    it('refuses a record that references a blob', async () => {
      await asOAuth(alice, fullGrant(alice), async (headers) => {
        const res = await create(headers, alice, spaceOf(alice), 'blob', {
          $type: COLLECTION,
          text: 'with a blob',
          image: {
            $type: 'blob',
            ref: {
              $link:
                'bafkreie5737gdxlw5i64vzichcalba3z2v5n6icifvx5xytvske7mr3hpm',
            },
            mimeType: 'image/png',
            size: 4,
          },
        })
        expect(res.status).toBe(400)
        expect(res.body.error).toBe('SpaceBlobsNotSupported')
      })
    })

    it('answers 501 for a Spaces method it does not implement', async () => {
      const res = await call('com.atproto.space.listSpaces', {
        headers: sc.getHeaders(alice),
        params: { space: spaceOf(alice) },
      })
      expect(res.status).toBe(501)
      expect(res.body.error).toBe('MethodNotImplemented')
    })

    it.each([
      'com.atproto.memberspace.listMembers',
      'com.atproto.managedspace.checkUserAccess',
    ])('does not proxy unsupported policy method %s', async (lxm) => {
      const res = await call(lxm, { headers: sc.getHeaders(alice) })
      expect(res.status).toBe(501)
      expect(res.body.error).toBe('MethodNotImplemented')
    })

    it('never mints service auth for a Spaces method', async () => {
      for (const lxm of [
        'com.atproto.space.notifyWrite',
        'com.atproto.memberspace.listMembers',
        'com.atproto.managedspace.checkUserAccess',
        'com.atproto.personalspace.policy',
      ]) {
        const res = await call('com.atproto.server.getServiceAuth', {
          headers: sc.getHeaders(alice),
          params: { aud: 'did:web:authority.example', lxm },
        })
        expect(res.status).toBe(400)
        expect(res.body.message).toMatch(/Spaces method/)
      }
    })
  })

  describe('simplespace host, owner only', () => {
    const PERSONAL = 'com.para.space.personal'
    const RECORD = 'com.para.collection.record'
    const memberList = {
      $type: 'com.atproto.simplespace.defs#memberListPolicy',
    }
    const open = { $type: 'com.atproto.simplespace.defs#open' }
    const ownerGrant = (did: string) =>
      `atproto space:${PERSONAL}?authority=${did}&collection=${RECORD}` +
      '&action=read&action=create&action=update&action=delete' +
      '&manage=create&manage=update&manage=delete'

    const createSpace = (
      headers: Record<string, string>,
      skey: string,
      readPolicy: unknown = memberList,
    ) =>
      call('com.atproto.simplespace.createSpace', {
        headers,
        body: {
          spaceType: PERSONAL,
          skey,
          readPolicy,
          writePolicy: memberList,
          appAccess: open,
        },
      })

    const collection = (name: string) => ({
      $type: RECORD,
      name,
      items: [
        { kind: 'note', note: 'private', addedAt: new Date().toISOString() },
      ],
      createdAt: new Date().toISOString(),
    })

    it('bridges private memberspace management and legacy configuration', async () => {
      await asOAuth(alice, ownerGrant(alice), async (headers) => {
        const policy = {
          $type: 'com.atproto.memberspace.policy',
          allowedApps: [],
        }
        const created = await call('com.atproto.space.createSpace', {
          headers,
          body: { spaceType: PERSONAL, skey: 'new-management', policy },
        })
        expect(created.status).toBe(200)
        const space = created.body.uri
        const got = await call('com.atproto.space.getSpace', {
          headers,
          params: { space },
        })
        expect(got.status).toBe(200)
        expect(got.body.policy.allowedApps).toEqual([])
        const legacy = await call('com.atproto.simplespace.getSpace', {
          headers,
          params: { space },
        })
        expect(legacy.body.appAccess.allowed).toEqual([])
        const updated = await call('com.atproto.space.updateSpace', {
          headers,
          body: { space, policy: { $type: 'com.atproto.memberspace.policy' } },
        })
        expect(updated.status).toBe(200)
        const after = await call('com.atproto.space.getSpace', {
          headers,
          params: { space },
        })
        expect(after.body.policy.allowedApps).toBeUndefined()
        const deleted = await call('com.atproto.space.deleteSpace', {
          headers,
          body: { space },
        })
        expect(deleted.status).toBe(200)
        const gone = await call('com.atproto.space.getSpace', {
          headers,
          params: { space },
        })
        expect(gone.body.error).toBe('SpaceNotFound')
      })
    })

    it('rejects unsupported policies and enforces owner and management grants', async () => {
      await asOAuth(alice, ownerGrant(alice), async (headers) => {
        for (const policy of [
          { $type: 'com.atproto.memberspace.policy', publicRead: true },
          { $type: 'com.atproto.memberspace.policy', publicWrite: true },
          { $type: 'com.atproto.memberspace.policy', publishMembers: true },
          { $type: 'com.atproto.memberspace.policy', publishPolicy: true },
          { $type: 'com.atproto.personalspace.policy' },
        ]) {
          const res = await call('com.atproto.space.createSpace', {
            headers,
            body: { spaceType: PERSONAL, skey: 'unsupported', policy },
          })
          expect(res.status).toBe(400)
          expect(res.body.error).toBe('UnsupportedPolicy')
        }
        const created = await call('com.atproto.space.createSpace', {
          headers,
          body: {
            spaceType: PERSONAL,
            skey: 'new-auth',
            policy: { $type: 'com.atproto.memberspace.policy' },
          },
        })
        expect(created.status).toBe(200)
        const rejectedUpdate = await call('com.atproto.space.updateSpace', {
          headers,
          body: {
            space: created.body.uri,
            policy: {
              $type: 'com.atproto.memberspace.policy',
              publicRead: true,
            },
          },
        })
        expect(rejectedUpdate.body.error).toBe('UnsupportedPolicy')
        const unchanged = await call('com.atproto.space.getSpace', {
          headers,
          params: { space: created.body.uri },
        })
        expect(unchanged.body.policy.publicRead).toBe(false)
      })
      const space = `at://${alice}/space/${PERSONAL}/new-auth`
      await asOAuth(bob, ownerGrant(alice), async (headers) => {
        const res = await call('com.atproto.space.getSpace', {
          headers,
          params: { space },
        })
        expect(res.body.error).toBe('NotSpaceOwner')
        const deleteAttempt = await call('com.atproto.space.deleteSpace', {
          headers,
          body: { space },
        })
        expect(deleteAttempt.body.error).toBe('NotSpaceOwner')
      })
      await asOAuth(
        alice,
        `atproto space:${PERSONAL}?authority=${alice}&action=read`,
        async (headers) => {
          const res = await call('com.atproto.space.deleteSpace', {
            headers,
            body: { space },
          })
          expect(res.status).toBeGreaterThanOrEqual(400)
        },
      )
      const password = await call('com.atproto.space.getSpace', {
        headers: sc.getHeaders(alice),
        params: { space },
      })
      expect(password.body.error).toBe('OAuthRequired')
    })

    it('creates, reads, reconfigures and deletes an owned space', async () => {
      await asOAuth(alice, ownerGrant(alice), async (headers) => {
        const created = await createSpace(headers, 'lifecycle')
        expect(created.status).toBe(200)
        const space = created.body.uri
        expect(space).toBe(`at://${alice}/space/${PERSONAL}/lifecycle`)

        const again = await createSpace(headers, 'lifecycle')
        expect(again.status).toBe(400)
        expect(again.body.error).toBe('SpaceAlreadyExists')

        const got = await call('com.atproto.simplespace.getSpace', {
          headers,
          params: { space },
        })
        expect(got.status).toBe(200)
        expect(got.body.readPolicy.$type).toBe(memberList.$type)
        expect(got.body.writePolicy.$type).toBe(memberList.$type)

        const updated = await call('com.atproto.simplespace.updateSpace', {
          headers,
          body: {
            space,
            appAccess: {
              $type: 'com.atproto.simplespace.defs#allowList',
              allowed: ['https://para.example/client-metadata.json'],
            },
          },
        })
        expect(updated.status).toBe(200)
        const policy = await network.pds.ctx.actorStore.read(alice, (store) =>
          store.space.db.db
            .selectFrom('space_policy')
            .selectAll()
            .where('uri', '=', space)
            .executeTakeFirstOrThrow(),
        )
        expect(JSON.parse(policy.policyJson).allowedApps).toEqual([
          'https://para.example/client-metadata.json',
        ])

        const members = await call('com.atproto.simplespace.listMembers', {
          headers,
          params: { space },
        })
        expect(members.status).toBe(200)
        expect(members.body.members).toEqual([])

        const written = await call('com.atproto.space.createRecord', {
          headers,
          body: {
            space,
            repo: alice,
            collection: RECORD,
            rkey: 'kept-until-delete',
            record: collection('Lecturas'),
          },
        })
        expect(written.status).toBe(200)

        const deleted = await call('com.atproto.simplespace.deleteSpace', {
          headers,
          body: { space },
        })
        expect(deleted.status).toBe(200)
        const removedPolicy = await network.pds.ctx.actorStore.read(
          alice,
          (store) =>
            store.space.db.db
              .selectFrom('space_policy')
              .selectAll()
              .where('uri', '=', space)
              .executeTakeFirst(),
        )
        expect(removedPolicy).toBeUndefined()

        const revived = await call('com.atproto.space.createRecord', {
          headers,
          body: {
            space,
            repo: alice,
            collection: RECORD,
            rkey: 'revived',
            record: collection('Must stay deleted'),
          },
        })
        expect(revived.status).toBe(400)
        expect(revived.body.error).toBe('SpaceNotFound')
        const tombstone = await network.pds.ctx.actorStore.read(
          alice,
          (store) => store.space.getSpace(space),
        )
        expect(tombstone?.deletedAt).toBeTruthy()

        const gone = await call('com.atproto.simplespace.getSpace', {
          headers,
          params: { space },
        })
        expect(gone.status).toBe(400)
        expect(gone.body.error).toBe('SpaceNotFound')

        // The owner's own repo in the space goes with it.
        const record = await call('com.atproto.space.getRecord', {
          headers,
          params: {
            space,
            repo: alice,
            collection: RECORD,
            rkey: 'kept-until-delete',
          },
        })
        expect(record.body.error).toBe('RecordNotFound')
      })
    })

    it('accepts only a member-list policy', async () => {
      await asOAuth(alice, ownerGrant(alice), async (headers) => {
        const pub = await createSpace(headers, 'public', {
          $type: 'com.atproto.simplespace.defs#publicPolicy',
        })
        expect(pub.status).toBe(400)
        expect(pub.body.error).toBe('UnsupportedPolicy')

        const space = (await createSpace(headers, 'stays-private')).body.uri
        const opened = await call('com.atproto.simplespace.updateSpace', {
          headers,
          body: {
            space,
            readPolicy: { $type: 'com.atproto.simplespace.defs#publicPolicy' },
          },
        })
        expect(opened.status).toBe(400)
        expect(opened.body.error).toBe('UnsupportedPolicy')
      })
    })

    it('requires a manage grant and ownership', async () => {
      const readOnly = `atproto space:${PERSONAL}?authority=${alice}&action=read`
      await asOAuth(alice, readOnly, async (headers) => {
        const res = await createSpace(headers, 'no-manage')
        expect(res.status).toBeGreaterThanOrEqual(400)
        expect(res.body.message).toMatch(/space:/)
      })

      const space = await asOAuth(
        alice,
        ownerGrant(alice),
        async (headers) => (await createSpace(headers, 'owned')).body.uri,
      )
      await asOAuth(bob, ownerGrant(alice), async (headers) => {
        const res = await call('com.atproto.simplespace.getSpace', {
          headers,
          params: { space },
        })
        expect(res.status).toBe(400)
        expect(res.body.error).toBe('NotSpaceOwner')
      })

      const password = await call('com.atproto.simplespace.createSpace', {
        headers: sc.getHeaders(alice),
        body: {
          spaceType: PERSONAL,
          readPolicy: memberList,
          writePolicy: memberList,
          appAccess: open,
        },
      })
      expect(password.status).toBe(401)
      expect(password.body.error).toBe('OAuthRequired')
    })

    it('does not add members yet', async () => {
      const res = await call('com.atproto.simplespace.putMember', {
        headers: sc.getHeaders(alice),
        body: {
          space: `at://${alice}/space/${PERSONAL}/civic-tree`,
          did: bob,
          read: true,
          write: false,
        },
      })
      expect(res.status).toBe(501)
    })

    it('supports PARA civic tree backup and recovery with a create-only grant', async () => {
      const skey = 'civic-tree'
      const scope = `atproto space:${PERSONAL}?authority=${bob}&skey=${skey}&collection=${RECORD}&action=read_self&action=create&manage=create`
      await asOAuth(bob, scope, async (headers) => {
        const appAccess = {
          $type: 'com.atproto.simplespace.defs#allowList',
          allowed: ['https://para.example/client.json'],
        }
        const space = `at://${bob}/space/${PERSONAL}/${skey}`
        const created = await call('com.atproto.simplespace.createSpace', {
          headers,
          body: {
            spaceType: PERSONAL,
            skey,
            readPolicy: memberList,
            writePolicy: memberList,
            appAccess,
          },
        })
        expect(created.body).toEqual({ uri: space })
        const config = await call('com.atproto.simplespace.getSpace', {
          headers,
          params: { space },
        })
        expect(config.body.appAccess).toEqual(appAccess)
        const roster = await call('com.atproto.simplespace.listMembers', {
          headers,
          params: { space },
        })
        expect(roster.body).toEqual({ members: [] })
        const key = { space, repo: bob, collection: RECORD, rkey: 'ideas' }
        const record = collection('Ideas')
        const write = () =>
          call('com.atproto.space.createRecord', {
            headers,
            body: { ...key, record, validate: true },
          })
        const saved = await write()
        expect(saved.body.uri).toBe(`${space}/${bob}/${RECORD}/ideas`)
        expect((await write()).body.error).toBe('RecordAlreadyExists')
        const list = await call('com.atproto.space.listRecords', {
          headers,
          params: { space, repo: bob, collection: RECORD, excludeValues: true },
        })
        expect(list.body.records).toEqual([
          { collection: RECORD, rkey: 'ideas', cid: saved.body.cid },
        ])
        const read = await call('com.atproto.space.getRecord', {
          headers,
          params: key,
        })
        expect(read.body).toEqual({
          uri: saved.body.uri,
          cid: saved.body.cid,
          value: record,
        })
        const remove = await call('com.atproto.space.deleteRecord', {
          headers,
          body: key,
        })
        expect(remove.status).toBe(403)
      })
    })

    it('validates a collection record in the personal space', async () => {
      await asOAuth(alice, ownerGrant(alice), async (headers) => {
        const space = (await createSpace(headers, 'civic-tree')).body.uri
        const ok = await call('com.atproto.space.createRecord', {
          headers,
          body: {
            space,
            repo: alice,
            collection: RECORD,
            rkey: 'reading-list',
            record: collection('Lecturas'),
          },
        })
        expect(ok.status).toBe(200)
        expect(ok.body.validationStatus).toBe('valid')

        const invalid = await call('com.atproto.space.createRecord', {
          headers,
          body: {
            space,
            repo: alice,
            collection: RECORD,
            rkey: 'no-name',
            record: {
              $type: RECORD,
              items: [],
              createdAt: new Date().toISOString(),
            },
          },
        })
        expect(invalid.status).toBe(400)
      })
    })

    it('refuses a collection record in the public repo', async () => {
      const res = await call('com.atproto.repo.createRecord', {
        headers: sc.getHeaders(alice),
        body: {
          repo: alice,
          collection: RECORD,
          record: collection('Pública por error'),
        },
      })
      expect(res.status).toBe(400)
      expect(res.body.message).toMatch(/only in a space/)
    })
  })

  describe('privacy', () => {
    it('keeps space writes off the firehose and the public repo', async () => {
      const sentinel = `SENTINEL-${randomUUID()}`
      const sentinelRkey = `rk${randomUUID().replaceAll('-', '').slice(0, 12)}`
      const space = spaceOf(alice, `leak${sentinelRkey}`)
      await seedSpace(alice, space)

      const seqBefore = await network.pds.ctx.sequencer.curr()
      const commitBefore = await call('com.atproto.sync.getLatestCommit', {
        params: { did: alice },
      })

      await asOAuth(alice, fullGrant(alice), async (headers) => {
        const res = await create(headers, alice, space, sentinelRkey, {
          $type: COLLECTION,
          text: sentinel,
        })
        expect(res.status).toBe(200)
      })

      // No event at all: not a commit, not an #identity, nothing to replay.
      expect(await network.pds.ctx.sequencer.curr()).toBe(seqBefore)

      const commitAfter = await call('com.atproto.sync.getLatestCommit', {
        params: { did: alice },
      })
      expect(commitAfter.body).toEqual(commitBefore.body)

      const publicList = await call('com.atproto.repo.listRecords', {
        params: { repo: alice, collection: COLLECTION },
      })
      expect(JSON.stringify(publicList.body)).not.toContain(sentinel)

      const publicCar = await call('com.atproto.sync.getRepo', {
        params: { did: alice },
      })
      expect(publicCar.status).toBe(200)
      const carText = Buffer.from(publicCar.bytes).toString('latin1')
      expect(carText).not.toContain(sentinel)
      expect(carText).not.toContain(sentinelRkey)
    })
  })
})

describe('spaces disabled', () => {
  let network: TestNetworkNoAppView
  let sc: SeedClient

  beforeAll(async () => {
    network = await TestNetworkNoAppView.create({})
    sc = network.getSeedClient()
    await basicSeed(sc)
  })

  afterAll(async () => {
    await network.close()
  })

  it('does not advertise Spaces when its routes are disabled', async () => {
    const res = await fetch(
      new URL('/xrpc/com.atproto.server.describeServer', network.pds.url),
    )
    expect(res.status).toBe(200)
    expect(await res.json()).not.toHaveProperty('spacesAlpha')
  })

  it('answers 501 locally instead of proxying', async () => {
    const alice = sc.dids.alice
    const url = new URL('/xrpc/com.atproto.space.createRecord', network.pds.url)
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        ...sc.getHeaders(alice),
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        space: `at://${alice}/space/${SPACE_TYPE}/self`,
        repo: alice,
        collection: COLLECTION,
        record: { $type: COLLECTION, text: 'off' },
      }),
    })
    expect(res.status).toBe(501)
    expect((await res.json()).error).toBe('MethodNotImplemented')
  })
})
