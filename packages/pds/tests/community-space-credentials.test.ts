import { TID } from '@atproto/common'
import { P256Keypair, Secp256k1Keypair } from '@atproto/crypto'
import { OAuthVerifier } from '@atproto/oauth-provider/verifier'
import {
  COMMIT_MAC_TYPE,
  type Commit,
  LtHash,
  MAC_HEADER,
  RECORD_MAC_TYPE,
  WANT_MAC_HEADER,
  createSpaceSigHeaders,
  createSpaceToken,
  encapsulate,
  formatWantMacHeader,
  parseMacHeader,
  spaceHostAud,
  verifyCommitMac,
  verifyRecord,
  verifyRepoStarFull,
  verifySpaceToken,
} from '@atproto/space'
import type { AtUriString } from '@atproto/syntax'
import {
  type MethodAuthContext,
  type Server,
  createServiceAuthHeaders,
  verifyJwt,
} from '@atproto/xrpc-server'
import * as accounts from '../src/account-manager/db/index.js'
import { getDb, getMigrator } from '../src/actor-store/db/index.js'
import { SpaceTransactor } from '../src/actor-store/space/transactor.js'
import getSpace from '../src/api/com/atproto/simplespace/getSpace.js'
import applyWrites from '../src/api/com/atproto/space/applyWrites.js'
import createRecord from '../src/api/com/atproto/space/createRecord.js'
import deleteRecord from '../src/api/com/atproto/space/deleteRecord.js'
import getDelegationToken from '../src/api/com/atproto/space/getDelegationToken.js'
import getLatestCommit from '../src/api/com/atproto/space/getLatestCommit.js'
import getRecord from '../src/api/com/atproto/space/getRecord.js'
import getRepo from '../src/api/com/atproto/space/getRepo.js'
import getSpaceCredential from '../src/api/com/atproto/space/getSpaceCredential.js'
import listRecords from '../src/api/com/atproto/space/listRecords.js'
import listRepoOps from '../src/api/com/atproto/space/listRepoOps.js'
import listRepos from '../src/api/com/atproto/space/listRepos.js'
import notifyWrite from '../src/api/com/atproto/space/notifyWrite.js'
import putRecord from '../src/api/com/atproto/space/putRecord.js'
import registerNotify from '../src/api/com/atproto/space/registerNotify.js'
import unregisterNotify from '../src/api/com/atproto/space/unregisterNotify.js'
import { AuthVerifier } from '../src/auth-verifier.js'
import type { AppContext } from '../src/context.js'
import { permissionsForSubject } from '../src/oauth-space-permissions.js'
import {
  communitySpaceUri,
  projectCommunitySpace,
} from '../src/para/community/space.js'
import { CommunityStore } from '../src/para/community/store.js'
import { prepareCreate } from '../src/repo/index.js'
import { SimpleSpaceManager } from '../src/simplespace/manager.js'
import { SpaceWriteNotifications } from '../src/space-write-notifications.js'

const authority = 'did:web:community.example'
const writer = 'did:web:bob.example'
const member = 'did:web:alice.example'
const space = communitySpaceUri(authority)
const scope =
  'atproto space:com.para.space.community?authority=' +
  authority +
  '&skey=members&action=read'

it('binds local credentials to the member, authority, space and client key and consumes the delegation once', async () => {
  await using db = getDb(':memory:')
  await getMigrator(db).migrateToLatestOrThrow()
  const store = {
    community: new CommunityStore(db),
    space: new SpaceTransactor(authority, db),
  }
  await using writerDb = getDb(':memory:')
  await getMigrator(writerDb).migrateToLatestOrThrow()
  const writerStore = {
    community: new CommunityStore(writerDb),
    space: new SpaceTransactor(writer, writerDb),
  }
  const update = async (status: 'active' | 'blocked', seq: number) => {
    await store.community.apply(
      {
        members: [
          [member, { status, offices: [], since: seq }],
          [writer, { status, offices: [], since: seq }],
        ],
        openedOffers: [],
        closedOffers: [],
        effects: [],
      },
      {
        seq,
        uri: 'event-' + seq,
        cid: 'cid-' + seq,
        settings: { governanceMode: 'hierarchical', admissionMode: 'open' },
      },
    )
  }
  await update('active', 1)
  await projectCommunitySpace(store, authority, {
    members: [],
    openedOffers: [],
    closedOffers: [],
    effects: [],
  })
  const userKey = await Secp256k1Keypair.create()
  const hostKey = await Secp256k1Keypair.create()
  const client = await P256Keypair.create()
  const oauthVerifier = new OAuthVerifier({
    issuer: 'https://host.example',
    keyset: [],
  })
  await using accountDb = accounts.getDb(':memory:')
  await accounts.getMigrator(accountDb).migrateToLatestOrThrow()
  const kem = await P256Keypair.create({ exportable: true })
  const service = 'did:web:syncer.example#atproto_space_syncer'
  let endpoint = 'https://first.example'
  const tasks: ((ctx: unknown, signal: AbortSignal) => Promise<void>)[] = []
  const flush = async () => {
    while (tasks.length) await tasks.shift()!(ctx, new AbortController().signal)
  }
  const sent: {
    url: string
    body: unknown
    headers: Record<string, string>
  }[] = []
  let unavailable = false
  const ctx = {
    backgroundQueue: {
      add: (task: (typeof tasks)[number]) => tasks.push(task),
    },
    idResolver: {
      did: {
        resolve: async (did: string) => ({
          id: did,
          service: [
            {
              id: service,
              type: 'AtprotoSpaceSyncer',
              serviceEndpoint: endpoint,
            },
          ],
        }),
      },
    },
    serviceAuthHeaders: async (iss: string, aud: string, lxm: string) =>
      createServiceAuthHeaders({ iss, aud, lxm, keypair: hostKey }),
    safeClient: (url: string) => ({
      xrpc: async (
        method: { $lxm: string },
        options: (typeof sent)[number],
      ) => {
        if (method.$lxm !== 'com.atproto.space.notifyWrite')
          throw new Error('unexpected method')
        sent.push({ url, body: options.body, headers: options.headers })
      },
    }),
    get spaceWriteNotifications(): SpaceWriteNotifications {
      return queue
    },
    authVerifier: { spaceAuthorization: () => undefined, oauthVerifier },
    accountManager: {
      db: accountDb,
      getAccount: async (did: string) =>
        did === authority || did === member || did === writer ? { did } : null,
    },
    actorStore: {
      openDb: async () => ({
        db: db.db,
        close: async () => {
          /* Shared fixture. */
        },
      }),
      kemKeypair: async () => kem,
      ensureLatestSchema: async () => {},
      read: async (did: string, fn: (s: typeof store) => unknown) =>
        fn(did === writer ? writerStore : store),
      transact: async (
        did: string,
        fn: (s: typeof store) => Promise<unknown>,
      ) => {
        if (unavailable && did === authority)
          throw new Error('temporarily unavailable')
        return (did === writer ? writerDb : db).transaction((tx) =>
          fn({
            space: new SpaceTransactor(did, tx),
            community: new CommunityStore(tx),
          }),
        )
      },
      keypair: async (did: string) => (did === member ? userKey : hostKey),
    },
  } as unknown as AppContext
  const queue = new SpaceWriteNotifications(ctx)
  // Exercise the registered handlers without a listening socket. The fixture
  // supplies the already authenticated principal, never a payload identity.
  const routes = new Map<
    string,
    (args: unknown) => Promise<{ body: Record<string, string> }>
  >()
  const server = {
    add: (
      { $lxm }: { $lxm: string },
      cfg: {
        handler: (args: unknown) => Promise<{ body: Record<string, string> }>
      },
    ) => routes.set($lxm, cfg.handler),
  } as unknown as Server
  getDelegationToken(server, ctx)
  getSpaceCredential(server, ctx)
  getSpace(server, ctx, new SimpleSpaceManager(ctx.actorStore))
  const request = (method: string, body = {}, grant = scope) => {
    const auth = {
      credentials: {
        did: member,
        permissions: permissionsForSubject(grant, member),
      },
    }
    return routes.get(method)!({
      auth,
      params: { space },
      input: { body },
      res: { setHeader: () => {} },
    })
  }
  const delegate = () => request('com.atproto.space.getDelegationToken')
  const describe = () => request('com.atproto.simplespace.getSpace')
  const exchange = (delegationToken: string, credentialKid = client.did()) =>
    request('com.atproto.space.getSpaceCredential', {
      space,
      credentialKid,
      delegationToken,
    })
  await expect(describe()).resolves.toMatchObject({ body: { uri: space } })
  await expect(
    request('com.atproto.space.getDelegationToken', {}, scope + '_self'),
  ).rejects.toThrow()
  const {
    body: { token },
  } = await delegate()
  await expect(exchange(token, userKey.did())).rejects.toThrow('P-256')
  const other = { iss: member, sub: space, aud: spaceHostAud(authority) }
  for (const bad of [
    await createSpaceToken(
      'delegation',
      { ...other, sub: space + '2' },
      userKey,
    ),
    await createSpaceToken(
      'delegation',
      { ...other, aud: spaceHostAud(member) },
      userKey,
    ),
    await createSpaceToken('delegation', { ...other, iss: authority }, userKey),
    await createSpaceToken(
      'delegation',
      { ...other, expiresInSec: -1 },
      userKey,
    ),
    await createSpaceToken('delegation', other, hostKey),
  ])
    await expect(exchange(bad)).rejects.toThrow('Invalid delegation')
  const {
    body: { credential },
  } = await exchange(token)
  const { payload } = await verifySpaceToken('credential', credential, {
    sub: space,
    getSigningKey: () => hostKey.did(),
  })
  expect(payload.iss).toBe(authority)
  expect(payload.cnf?.kid).toBe(client.did())
  await expect(exchange(token)).rejects.toThrow('Invalid delegation')
  const collection = 'com.example.note'
  const rkey = 'welcome'
  const write = await prepareCreate({
    did: authority,
    space,
    collection,
    rkey,
    record: { $type: collection, text: 'welcome' },
    validate: false,
  })
  await db.transaction((tx) =>
    new SpaceTransactor(authority, tx).applyWrites(space, [write]),
  )
  const { keyShare, sharedSecret } = await encapsulate(kem.did())
  const signed = await createSpaceSigHeaders(client, {
    authorization: 'Atproto-Space-Credential ' + credential,
    audience: authority,
  })
  const headers = {
    ...signed,
    [WANT_MAC_HEADER]: formatWantMacHeader(RECORD_MAC_TYPE, keyShare),
  }
  const register = <T>(install: typeof getRecord) => {
    type ReadRoute = {
      auth: (req: unknown) => Promise<unknown>
      handler: (
        req: unknown,
      ) => Promise<{ body: T; headers: Record<string, string> }>
    }
    let route!: ReadRoute
    install(
      {
        add: (_: unknown, config: ReadRoute) => {
          route = config
        },
      } as unknown as Server,
      ctx,
    )
    return async (
      h: Record<string, string> = headers,
      params = { space, repo: authority as string, collection, rkey },
      target = service,
    ) => {
      const req = {
        headers: h,
        headersDistinct: Object.fromEntries(
          Object.entries(h).map(([k, v]) => [k, [v]]),
        ),
      }
      const res = {
        getHeader: () => undefined,
        setHeader: () => {},
        appendHeader: () => {},
      }
      const auth = await route.auth({ req, res, params })
      return route.handler({
        req,
        res,
        params: { ...params, limit: 10 },
        auth,
        input: { body: { space: params.space, service: target } },
      })
    }
  }
  const read = register<Parameters<typeof verifyRecord>[0]>(getRecord)
  const result = await read()
  expect(
    await verifyRecord(result.body, {
      uri: write.uri.toString(),
      sharedSecret,
      mac: parseMacHeader(result.headers[MAC_HEADER], RECORD_MAC_TYPE),
    }),
  ).toBe(true)
  const wrongKey = await createSpaceSigHeaders(await P256Keypair.create(), {
    authorization: signed.authorization,
    audience: authority,
  })
  await expect(read({ ...headers, ...wrongKey })).rejects.toThrow('signature')
  await expect(
    read({ ...headers, authorization: signed.authorization + 'x' }),
  ).rejects.toThrow('Invalid space credential')
  await expect(read(signed)).rejects.toThrow('MAC header')
  await expect(read({ ...headers, signature: 'broken' })).rejects.toThrow(
    'signature',
  )
  await expect(
    read({ ...headers, 'atproto-space-audience': member }),
  ).rejects.toThrow('signature')
  await expect(
    read(headers, { space, repo: member, collection, rkey }),
  ).rejects.toThrow('audience')
  await expect(
    read(headers, {
      space:
        'at://did:web:community.example/space/com.para.space.community/other',
      repo: authority,
      collection,
      rkey,
    }),
  ).rejects.toThrow('scoped')
  const listed = await register<unknown>(listRecords)(signed)
  expect(listed.body).toMatchObject({ records: [{ rkey, collection }] })
  const syncHeaders = {
    ...signed,
    [WANT_MAC_HEADER]: formatWantMacHeader(COMMIT_MAC_TYPE, keyShare),
  }
  const latest = await register<{ commit: Commit }>(getLatestCommit)(
    syncHeaders,
  )
  const delta = await register<{ commit: Commit }>(listRepoOps)(syncHeaders)
  for (const response of [latest, delta]) {
    expect(
      verifyCommitMac(
        sharedSecret,
        response.body.commit,
        parseMacHeader(response.headers[MAC_HEADER], COMMIT_MAC_TYPE),
      ),
    ).toBe(true)
  }
  expect(delta.body).toMatchObject({
    ops: [{ rkey, collection }],
    commit: latest.body.commit,
  })
  const star = await register<AsyncIterable<Uint8Array>>(getRepo)(syncHeaders)
  const verified = await verifyRepoStarFull(star.body, {
    space,
    repo: authority,
    sharedSecret,
    mac: parseMacHeader(star.headers[MAC_HEADER], COMMIT_MAC_TYPE),
  })
  expect(verified.records.map((record) => record.rkey)).toEqual([rkey])
  expect(verified.commit.rev).toBe(latest.body.commit.rev)
  const grant =
    scope +
    '&collection=' +
    collection +
    '&action=create&action=update&action=delete'
  const contribution = {
    space,
    repo: writer,
    collection,
    rkey,
    record: { $type: collection, text: 'from Bob' },
    validate: false,
  }
  for (const install of [
    createRecord,
    putRecord,
    applyWrites,
    deleteRecord,
    notifyWrite,
  ])
    install(server, ctx)
  const contribute = (method: string, body: object, permissions = grant) =>
    routes.get('com.atproto.space.' + method)!({
      auth: {
        credentials: {
          did: writer,
          permissions: permissionsForSubject(permissions, writer),
        },
      },
      input: { body },
    })
  const writerHeaders = {
    ...headers,
    ...(await createSpaceSigHeaders(client, {
      authorization: signed.authorization,
      audience: writer,
    })),
  }
  const readWriter = () =>
    read(writerHeaders, { space, repo: writer, collection, rkey })
  const writers = register<{
    repos: {
      did: string
      repoRev: string
      spaceRev: string
      data: Uint8Array
    }[]
  }>(listRepos)
  await expect(readWriter()).rejects.toThrow('audience')
  await expect(
    contribute('createRecord', contribution, scope),
  ).rejects.toThrow()
  const subscribe = register<{ expiresAt: string }>(registerNotify)
  const withdraw = register<unknown>(unregisterNotify)
  await expect(
    subscribe(signed, undefined, 'https://invalid.example'),
  ).rejects.toThrow('resolve')
  const registration = await subscribe(signed)
  expect(Date.parse(registration.body.expiresAt)).toBeGreaterThan(
    Date.now() + 23 * 3600000,
  )
  await subscribe(signed)
  expect(await store.space.getCredentialRecipients(space)).toHaveLength(1)
  const created = await contribute('createRecord', contribution)
  expect(
    await store.space.getRecord(created.body.uri as AtUriString),
  ).toBeNull()
  const first = (await writers(signed)).body.repos
  expect(first).toHaveLength(1)
  expect(first[0].did).toBe(writer)
  const state = await writerStore.space.getRepoState(space)
  expect(first[0].repoRev).toBe(state?.rev)
  expect([...first[0].data]).toEqual([...new LtHash(state!.setHash!).digest()])
  const notice = {
    space,
    repo: writer,
    repoRev: first[0].repoRev,
    data: first[0].data,
  }
  endpoint = 'https://second.example'
  await flush()
  expect(sent).toHaveLength(1)
  expect(sent[0].url).toBe(endpoint)
  expect(sent[0].body).toMatchObject({ ...notice, spaceRev: first[0].spaceRev })
  expect(sent[0].body).not.toHaveProperty('record')
  await expect(
    verifyJwt(
      sent[0].headers.authorization.slice(7),
      service,
      'com.atproto.space.notifyWrite',
      async () => hostKey.did(),
    ),
  ).resolves.toMatchObject({ iss: authority })
  const deliver = (iss: string, aud: string, body = notice) =>
    routes.get('com.atproto.space.notifyWrite')!({
      auth: { credentials: { iss, aud } },
      input: { body },
    })
  await expect(deliver(member, authority)).rejects.toThrow('claimed writer')
  await expect(deliver(writer, member)).rejects.toThrow('space authority')
  await expect(
    deliver(writer, authority, { ...notice, data: new Uint8Array(1) }),
  ).rejects.toThrow('digest')
  await expect(
    deliver(writer, authority, {
      ...notice,
      repoRev: TID.fromTime((Date.now() + 600000) * 1000, 0).toString(),
    }),
  ).rejects.toThrow('future')
  await deliver(writer, spaceHostAud(authority))
  expect((await writers(signed)).body.repos).toEqual(first)
  await flush()
  expect(sent).toHaveLength(1)
  await expect(subscribe(writerHeaders)).rejects.toThrow('authority')
  expect((await readWriter()).body.value).toMatchObject({ text: 'from Bob' })
  unavailable = true
  await contribute('putRecord', {
    ...contribution,
    record: { $type: collection, text: 'updated' },
  })
  await contribute('applyWrites', {
    space,
    repo: writer,
    validate: false,
    writes: [
      {
        $type: 'com.atproto.space.applyWrites#create',
        collection,
        rkey: 'second',
        value: contribution.record,
      },
    ],
  })
  expect((await writers(signed)).body.repos).toEqual(first)
  const queued = await accountDb.db
    .selectFrom('space_notification_retry')
    .selectAll()
    .execute()
  expect(queued).toHaveLength(1)
  expect(queued[0].repoRev).toBe(
    (await writerStore.space.getRepoState(space))?.rev,
  )
  unavailable = false
  await accountDb.db
    .updateTable('space_notification_retry')
    .set({ retryAt: 0 })
    .execute()
  await new SpaceWriteNotifications(ctx).retryPending()
  await deliver(writer, authority)
  expect((await writers(signed)).body.repos[0].repoRev).toBe(queued[0].repoRev)
  expect((await readWriter()).body.value).toMatchObject({ text: 'updated' })
  await flush()
  expect(sent).toHaveLength(2)
  expect(sent[1].body).toMatchObject({
    repoRev: queued[0].repoRev,
    prevSpaceRev: first[0].spaceRev,
  })
  await contribute('deleteRecord', { space, repo: writer, collection, rkey })
  await expect(readWriter()).rejects.toThrow('Could not locate record')
  endpoint = ''
  await withdraw(signed)
  await withdraw(signed)
  expect(await store.space.getCredentialRecipients(space)).toHaveLength(0)
  endpoint = 'https://second.example'
  await flush()
  expect(sent).toHaveLength(2)
  await subscribe(signed)
  await contribute('createRecord', contribution)
  const next = await delegate()
  // Leave the projected roster stale to prove access follows the chain.
  await update('blocked', 2)
  await flush()
  expect(sent).toHaveLength(2)
  await expect(subscribe(signed)).rejects.toThrow('Space not found')
  await expect(contribute('createRecord', contribution)).rejects.toThrow(
    'Space not found',
  )
  await expect(deliver(writer, authority)).rejects.toThrow('not authorized')
  await expect(writers(signed)).rejects.toThrow('Space not found')
  await expect(read()).rejects.toThrow('Space not found')
  await expect(exchange(next.body.token)).rejects.toThrow('Space not found')
  await expect(describe()).rejects.toThrow('Space not found')
  await expect(delegate()).rejects.toThrow('Space not found')
  await update('active', 3)
  await accountDb.db
    .updateTable('space_credential')
    .set({ expiresAt: 0 })
    .execute()
  await expect(read()).rejects.toThrow('Invalid space credential')
})

it('binds a signed notification to its XRPC method without relaxing normal service audiences', async () => {
  const keypair = await Secp256k1Keypair.create()
  const verifier = new AuthVerifier(
    {} as AppContext['accountManager'],
    {
      did: {
        resolve: async () => ({
          id: writer,
          verificationMethod: [
            {
              id: writer + '#atproto',
              type: 'Multikey',
              controller: writer,
              publicKeyMultibase: keypair.did().slice('did:key:'.length),
            },
          ],
        }),
      },
    } as unknown as AppContext['idResolver'],
    new OAuthVerifier({ issuer: 'https://host.example', keyset: [] }),
    { dids: { pds: 'did:web:host.example' } } as ConstructorParameters<
      typeof AuthVerifier
    >[3],
  )
  const method = 'com.atproto.space.notifyWrite'
  const auth = async (lxm: string, signingKey = keypair) => {
    const { headers } = await createServiceAuthHeaders({
      iss: writer,
      aud: spaceHostAud(authority),
      lxm,
      keypair: signingKey,
    })
    return {
      req: { headers, url: '/xrpc/' + method },
      res: {
        getHeader: () => undefined,
        setHeader: () => {},
        appendHeader: () => {},
      },
    } as unknown as MethodAuthContext
  }
  const valid = await auth(method)
  await expect(verifier.spaceNotificationAuth(valid)).resolves.toMatchObject({
    credentials: { iss: writer, aud: spaceHostAud(authority) },
  })
  await expect(verifier.userServiceAuth(valid)).rejects.toThrow('audience')
  await expect(
    verifier.spaceNotificationAuth(await auth('com.atproto.space.listRepos')),
  ).rejects.toThrow('lxm')
  await expect(
    verifier.spaceNotificationAuth(
      await auth(method, await Secp256k1Keypair.create()),
    ),
  ).rejects.toThrow()
})
