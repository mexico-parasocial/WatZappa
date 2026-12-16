import { expect, it, vi } from 'vitest'
import { P256Keypair, Secp256k1Keypair } from '@atproto/crypto'
import { cidForCbor } from '@atproto/lex-data'
import { lexStringify } from '@atproto/lex-json'
import {
  COMMIT_MAC_TYPE,
  MAC_HEADER,
  RepoCommit,
  WANT_MAC_HEADER,
  computeCommitMac,
  createSpaceToken,
  decapsulate,
  formatMacHeader,
  parseWantMacHeader,
  serializeRepo,
  verifyCredentialSig,
} from '@atproto/space'
import { type DidString, SpaceRef } from '@atproto/syntax'
import type { Server } from '@atproto/xrpc-server'
import install from '../src/api/com/para/community/space-sync.js'
import { AppContext } from '../src/context.js'
import { com } from '../src/lexicons/index.js'

const authority = 'did:example:community'
const viewer = 'did:example:member'
const repo = 'did:example:writer'
const space = new SpaceRef(
  authority,
  'com.para.space.community',
  'members',
).toString()
const service = 'did:example:app#atproto_space_syncer'
const path = { collection: 'com.example.post', rkey: 'first' } as const

async function setup() {
  const host = await Secp256k1Keypair.create()
  const kem = await P256Keypair.create({ exportable: true })
  const state = {
    active: true,
    corrupt: false,
    removed: false,
    rev: '3l23456722222',
    afterRead: () => {},
  }
  const bytes = Uint8Array.of(0xa1, 0x61, 0x78, 1)
  const tree = RepoCommit.fromRecords([
    { ...path, cid: await cidForCbor(bytes) },
  ])
  const key = (did: string) => ({
    Type: 'Multikey',
    PublicKeyMultibase: did.slice(8),
  })
  const res = { setHeader: vi.fn() }
  type Handler = (
    args: unknown,
  ) => Promise<{ body: { credentialKid: DidString; records: unknown[] } }>
  const handlers = new Map<string, Handler>()
  const server = {
    add: ({ $lxm }: { $lxm: string }, route: { handler: Handler }) =>
      handlers.set($lxm, route.handler),
  }
  const call = (method: string, body: object, iss = viewer) =>
    handlers.get(method)!({
      res,
      auth: { credentials: { iss } },
      input: { body },
      params: { space },
    })
  const getKey = async (iss = viewer) =>
    (await call('com.para.community.getSpaceSyncKey', {}, iss)).body
      .credentialKid
  const requests: string[] = []
  const federatedFetch: typeof fetch = async (input, init) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    const method = url.pathname.split('.').pop()!
    requests.push(method)
    await verifyCredentialSig(Object.fromEntries(request.headers), kid)
    expect(request.headers.get('atproto-space-audience')).toBe(
      method === 'getRepo' ? repo : authority,
    )
    expect(request.redirect).toBe('error')
    if (method === 'registerNotify') {
      expect(await request.json()).toEqual({ space, service })
      return Response.json({
        expiresAt: new Date(Date.now() + 60000).toISOString(),
      })
    }
    const commit = tree.toCommit({ space, repo, rev: state.rev })
    if (method === 'listRepos') {
      if (state.removed || url.searchParams.has('cursor'))
        return Response.json({ repos: [] })
      return new Response(
        lexStringify({
          repos: [
            {
              did: repo,
              repoRev: state.rev,
              spaceRev: state.rev,
              data: commit.data,
            },
          ],
          cursor: state.rev,
        }),
        { headers: { 'content-type': 'application/json' } },
      )
    }
    const secret = decapsulate(
      kem,
      parseWantMacHeader(
        request.headers.get(WANT_MAC_HEADER) ?? undefined,
        COMMIT_MAC_TYPE,
      ),
    )
    const mac = formatMacHeader(
      COMMIT_MAC_TYPE,
      computeCommitMac(secret, commit),
    )
    const chunks: Uint8Array[] = []
    for await (const chunk of serializeRepo(commit, [
      {
        ...path,
        bytes: state.corrupt ? Uint8Array.of(0xa1, 0x61, 0x78, 2) : bytes,
      },
    ]))
      chunks.push(chunk)
    state.afterRead()
    return new Response(Buffer.concat(chunks), {
      headers: {
        'content-type': 'application/octet-stream',
        [MAC_HEADER]: mac,
      },
    })
  }
  const ctx = {
    cfg: { spaceSyncEnabled: true, serverDid: 'did:example:app' },
    authVerifier: {},
    safeClient: AppContext.prototype.safeClient,
    federatedFetch,
    dataplane: {
      getParaCommunityAuthorization: async () => ({
        roles: state.active ? ['member'] : [],
      }),
      getIdentityByDid: async () => ({
        keys: Buffer.from(
          JSON.stringify({
            atproto: key(host.did()),
            atproto_kem: key(kem.did()),
          }),
        ),
        services: Buffer.from(
          JSON.stringify({
            atproto_pds: {
              Type: 'AtprotoPersonalDataServer',
              URL: 'https://pds.example',
            },
          }),
        ),
      }),
    },
  }
  install(server as unknown as Server, ctx as unknown as AppContext)
  const kid = await getKey()
  const credential = await createSpaceToken(
    'credential',
    { iss: authority, sub: space, keyId: kid, expiresInSec: 60 },
    host,
  )
  const sync = async (subscribe = false, iss = viewer) =>
    (
      await call(
        'com.para.community.syncSpace',
        { space, credential, subscribe },
        iss,
      )
    ).body.records
  const notice = (iss = authority) =>
    call(
      'com.atproto.space.notifyWrite',
      { space, spaceRev: state.rev, data: new Uint8Array(32) },
      iss,
    )
  return { state, requests, sync, notice, getKey, res, call }
}

it('verifies signed reads, reuses unchanged repos and reconciles missed writes and removals', async () => {
  const { sync, state, requests, res } = await setup()
  expect(await sync(true)).toEqual([
    { repo, ...path, cid: expect.any(String), value: { x: 1 } },
  ])
  expect(res.setHeader).toHaveBeenCalledWith(
    'Cache-Control',
    'private, no-store',
  )
  expect(requests).toEqual([
    'registerNotify',
    'listRepos',
    'getRepo',
    'listRepos',
  ])
  await sync()
  expect(requests.filter((m) => m === 'getRepo')).toHaveLength(1)
  state.rev = '3l23456722223'
  await sync()
  expect(requests.filter((m) => m === 'getRepo')).toHaveLength(2)
  state.removed = true
  expect(await sync()).toEqual([])
})

it('invalidates only for the authority and never publishes a partial or tampered snapshot', async () => {
  const { sync, state, notice, call } = await setup()
  await sync()
  state.corrupt = true
  await expect(notice(viewer)).rejects.toThrow('authority')
  expect(await sync()).toHaveLength(1)
  await notice()
  await expect(sync()).rejects.toThrow('verify')
  await expect(sync()).rejects.toThrow('verify')
  state.corrupt = false
  state.afterRead = () => {
    void call('com.atproto.space.notifySpaceDeleted', { space }, authority)
  }
  await expect(sync()).rejects.toThrow('changed')
})

it('binds keys to members and rechecks access after fetching', async () => {
  const { sync, state, getKey, requests } = await setup()
  await getKey(repo)
  await expect(sync(false, repo)).rejects.toThrow('verify')
  expect(requests).toEqual([])
  state.afterRead = () => {
    state.active = false
  }
  await expect(sync()).rejects.toThrow('membership')
  await expect(getKey()).rejects.toThrow('membership')
  await expect(sync()).rejects.toThrow('membership')
})

it('bounds decoded bytes across multiple responses from a host', async () => {
  const client = AppContext.prototype.safeClient.call(
    {
      federatedFetch: async () => Response.json({ repos: [] }),
    } as unknown as AppContext,
    'https://pds.example',
    14,
  )
  const read = () =>
    client.xrpc(com.atproto.space.listRepos, { params: { space } })
  await expect(read()).resolves.toMatchObject({ body: { repos: [] } })
  await expect(read()).rejects.toThrow()
})
