import type { DidString } from '@atproto/syntax'
import type { Server } from '@atproto/xrpc-server'
import type { AppContext } from '../../../../context.js'
import { com } from '../../../../lexicons/index.js'
import { spaceCredentialAuth } from './read-auth.js'
import { assertSpaceRead, toSpaceRef } from './util.js'

export default function (server: Server, ctx: AppContext) {
  server.add(com.atproto.space.listRepos, {
    auth: spaceCredentialAuth(ctx),
    handler: async ({ params, auth }) => {
      const { space, limit, cursor } = params
      const { spaceDid } = toSpaceRef(space)
      assertSpaceRead(auth, space, spaceDid)
      const writers = await ctx.actorStore.read(spaceDid, async (store) => {
        await store.space.getActiveSpaceConfig(space)
        return store.space.listWriters(space, { limit, cursor })
      })
      return {
        encoding: 'application/json' as const,
        body: {
          cursor: writers.at(-1)?.spaceRev,
          repos: writers.map(({ did, repoRev, data, spaceRev }) => ({
            did: did as DidString,
            repoRev,
            data,
            spaceRev,
          })),
        },
      }
    },
  })
}
