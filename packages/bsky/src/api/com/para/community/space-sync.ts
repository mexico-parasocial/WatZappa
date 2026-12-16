import { P256Keypair } from '@atproto/crypto'
import { ui8Equals } from '@atproto/lex-data'
import { isDidString } from '@atproto/lex-schema'
import {
  COMMIT_MAC_TYPE,
  MAC_HEADER,
  WANT_MAC_HEADER,
  createSpaceSigHeaders,
  encapsulate,
  formatWantMacHeader,
  parseMacHeader,
  verifyRepoStar,
  verifySpaceToken,
} from '@atproto/space'
import { type DidString, SpaceRef, type SpaceRefString } from '@atproto/syntax'
import {
  ForbiddenError,
  InvalidRequestError,
  type Server,
} from '@atproto/xrpc-server'
import type { AppContext } from '../../../../context.js'
import {
  getKeyAsDidKey,
  getServiceEndpoint,
  unpackIdentityKeys,
  unpackIdentityServices,
} from '../../../../data-plane/index.js'
import { com } from '../../../../lexicons/index.js'

const maxBytes = 4 * 1024 * 1024
const maxWriters = 32
type Entry = com.para.community.syncSpace.Entry
type Snapshot = Map<
  string,
  {
    writer: com.atproto.space.listRepos.Repo
    kem: string
    records: Entry[]
    bytes: number
  }
>
type Session = {
  space: SpaceRefString
  kid: DidString
  key: P256Keypair
  snapshot: Snapshot
  busy?: boolean
  expires: number
}

function authority(space: SpaceRefString) {
  const { spaceDid } = SpaceRef.parse(space)
  if (
    new SpaceRef(spaceDid, 'com.para.space.community', 'members').toString() !==
    space
  ) {
    throw new InvalidRequestError('Expected a community members space')
  }
  return spaceDid
}

export default function (server: Server, ctx: AppContext) {
  const sessions = new Map<string, Session>()
  const service = () => ctx.cfg.serverDid + '#atproto_space_syncer'
  function enabled() {
    if (!ctx.cfg.spaceSyncEnabled)
      throw new ForbiddenError('Space sync disabled')
  }

  async function requireMember(space: SpaceRefString, viewer: string) {
    enabled()
    if (!isDidString(viewer)) throw new ForbiddenError('Account required')
    const { roles } = await ctx.dataplane.getParaCommunityAuthorization({
      community: `at://${authority(space)}/com.para.community.profile/self`,
      viewerDid: viewer,
      subject: viewer,
      action: 'read_space',
    })
    const id = JSON.stringify([viewer, space])
    if (!roles.includes('member')) {
      sessions.delete(id)
      throw new ForbiddenError('Active membership required')
    }
    return id
  }

  server.add(com.para.community.getSpaceSyncKey, {
    auth: ctx.authVerifier.standard,
    handler: async ({ auth, params: { space }, res }) => {
      res.setHeader('Cache-Control', 'private, no-store')
      const id = await requireMember(space, auth.credentials.iss)
      const current = sessions.get(id)
      if (current && current.expires > Date.now() + 60_000) {
        return {
          encoding: 'application/json',
          body: { credentialKid: current.kid, service: service() },
        }
      }
      const key = await P256Keypair.create()
      const kid = key.did()
      if (!isDidString(kid)) throw new Error('Invalid sync key')
      if (sessions.size >= 8 && !sessions.has(id)) {
        throw new InvalidRequestError('Space sync busy, retry later')
      }
      const session: Session = {
        key,
        kid,
        space,
        snapshot: new Map(),
        expires: Date.now() + 120_000,
      }
      sessions.set(id, session)
      setTimeout(() => {
        if (sessions.get(id) === session) sessions.delete(id)
      }, 120_000).unref()
      return {
        encoding: 'application/json',
        body: { credentialKid: kid, service: service() },
      }
    },
  })

  server.add(com.para.community.syncSpace, {
    auth: ctx.authVerifier.standard,
    handler: async ({ auth, input, res }) => {
      res.setHeader('Cache-Control', 'private, no-store')
      const { space } = input.body
      const id = await requireMember(space, auth.credentials.iss)
      const session = sessions.get(id)
      if (!session || session.expires <= Date.now())
        throw new ForbiddenError('Request a new space sync key')
      if (session.busy)
        throw new InvalidRequestError('Sync already in progress')
      session.busy = true
      try {
        const previous = session.snapshot
        const { snapshot, expires } = await reconcile(
          ctx,
          session.key,
          previous,
          input.body,
          service(),
        ).catch(() => {
          // Outbound errors can contain the credential or private record data.
          throw new InvalidRequestError('Could not verify space snapshot')
        })
        await requireMember(space, auth.credentials.iss)
        if (
          sessions.get(id) !== session ||
          session.snapshot !== previous ||
          Date.now() >= Math.min(expires, session.expires)
        ) {
          throw new InvalidRequestError('Space sync changed or expired, retry')
        }
        session.snapshot = snapshot
        return {
          encoding: 'application/json',
          body: {
            space,
            records: Array.from(snapshot.values()).flatMap(
              (repo) => repo.records,
            ),
          },
        }
      } finally {
        session.busy = false
      }
    },
  })

  const noticeAuth = async (
    req: Parameters<typeof ctx.authVerifier.verifyServiceJwt>[0],
  ) => {
    enabled()
    const { iss } = await ctx.authVerifier.verifyServiceJwt(req, {
      iss: null,
      aud: service(),
    })
    return { credentials: { iss } }
  }
  function invalidate(space: SpaceRefString, iss: string) {
    if (iss !== authority(space))
      throw new ForbiddenError('Expected space authority')
    // Notifications are hints only. Replacing the map also fences in-flight reads.
    for (const session of sessions.values()) {
      if (session.space === space) session.snapshot = new Map()
    }
  }
  server.add(com.atproto.space.notifyWrite, {
    auth: noticeAuth,
    handler: async ({ auth, input }) => {
      const { space, spaceRev, data } = input.body
      if (!spaceRev || data.length !== 32)
        throw new InvalidRequestError('Expected sequenced write')
      invalidate(space, auth.credentials.iss)
    },
  })
  server.add(com.atproto.space.notifySpaceDeleted, {
    auth: noticeAuth,
    handler: async ({ auth, input }) => {
      invalidate(input.body.space, auth.credentials.iss)
    },
  })
}

async function resolveHost(ctx: AppContext, did: string, id: string) {
  const identity = await ctx.dataplane.getIdentityByDid({ did })
  const service = getServiceEndpoint(
    unpackIdentityServices(identity.services),
    { id: 'atproto_pds', type: 'AtprotoPersonalDataServer' },
  )
  const key = getKeyAsDidKey(unpackIdentityKeys(identity.keys), { id })
  if (!service || !key) throw new Error('Incomplete DID document')
  return { service, key }
}

async function reconcile(
  ctx: AppContext,
  key: P256Keypair,
  previous: Snapshot,
  { space, credential, subscribe }: com.para.community.syncSpace.$InputBody,
  service: string,
) {
  const did = authority(space)
  const host = await resolveHost(ctx, did, 'atproto')
  const { payload } = await verifySpaceToken('credential', credential, {
    sub: space,
    getSigningKey: () => host.key,
  })
  const expires = payload.exp * 1000
  if (
    payload.iss !== did ||
    payload.cnf?.kid !== key.did() ||
    expires <= Date.now()
  )
    throw new Error('Invalid space credential')
  const client = ctx.safeClient(host.service, maxBytes)
  const signal = AbortSignal.timeout(15_000)
  const sign = (audience: DidString) =>
    createSpaceSigHeaders(key, {
      authorization: 'Atproto-Space-Credential ' + credential,
      audience,
    })
  if (subscribe) {
    await client.xrpc(com.atproto.space.registerNotify, {
      body: { space, service },
      headers: await sign(did),
      signal,
    })
  }
  // Always start from the first page so missed notices and removed writers heal.
  const snapshot: Snapshot = new Map()
  let cursor: string | undefined
  let count = 0
  let size = 0
  do {
    const page = await client.xrpc(com.atproto.space.listRepos, {
      params: { space, cursor, limit: maxWriters },
      headers: await sign(did),
      signal,
    })
    if (!page.body.repos.length) break
    for (const writer of page.body.repos) {
      const repo = writer.did
      if (snapshot.size >= maxWriters || snapshot.has(repo))
        throw new Error('Unstable or oversized writer list')
      const { key: kem, service: writerService } = await resolveHost(
        ctx,
        repo,
        'atproto_kem',
      )
      if (writerService !== host.service)
        throw new Error('Only local writers supported')
      const cached = previous.get(repo)
      if (
        cached &&
        cached.kem === kem &&
        cached.writer.repoRev === writer.repoRev &&
        ui8Equals(cached.writer.data, writer.data)
      ) {
        count += cached.records.length
        size += cached.bytes
        snapshot.set(repo, cached)
      } else {
        const { keyShare, sharedSecret } = await encapsulate(kem)
        const response = await client.xrpc(com.atproto.space.getRepo, {
          params: { space, repo },
          signal,
          headers: {
            ...(await sign(repo)),
            [WANT_MAC_HEADER]: formatWantMacHeader(COMMIT_MAC_TYPE, keyShare),
          },
        })
        const bytes = response.body.byteLength
        size += bytes
        await using verified = await verifyRepoStar([response.body], {
          space,
          repo,
          sharedSecret,
          mac: parseMacHeader(
            response.headers.get(MAC_HEADER) ?? undefined,
            COMMIT_MAC_TYPE,
          ),
        })
        if (
          verified.commit.rev !== writer.repoRev ||
          !ui8Equals(verified.commit.data, writer.data)
        )
          throw new Error('Writer state changed')
        const records: Entry[] = []
        for await (const {
          collection,
          rkey,
          cid,
          record,
        } of verified.records) {
          if (++count > 1000) throw new Error('Too many records')
          records.push({
            repo,
            collection,
            rkey,
            cid: cid.toString(),
            value: record,
          })
        }
        snapshot.set(repo, { writer, kem, bytes, records })
      }
      if (count > 1000 || size > maxBytes) throw new Error('Space too large')
    }
    cursor = page.body.cursor
  } while (cursor)
  return { snapshot, expires }
}
