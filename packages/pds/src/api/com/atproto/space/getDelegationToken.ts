import { createSpaceToken, spaceHostAud } from '@atproto/space'
import type { Server } from '@atproto/xrpc-server'
import type { AppContext } from '../../../../context.js'
import { com } from '../../../../lexicons/index.js'
import { communityAccess } from './community-access.js'

export default function (server: Server, ctx: AppContext) {
  server.add(com.atproto.space.getDelegationToken, {
    auth: ctx.authVerifier.spaceAuthorization({
      checkTakedown: true,
      checkDeactivated: true,
      authorize: () => {
        /* Scoped in communityAccess. */
      },
    }),
    handler: async ({ auth, params: { space }, res }) => {
      res.setHeader('Cache-Control', 'private, no-store')
      const { spaceDid } = await communityAccess(ctx, auth, space)
      const iss = auth.credentials.did
      const token = await createSpaceToken(
        'delegation',
        { iss, sub: space, aud: spaceHostAud(spaceDid) },
        await ctx.actorStore.keypair(iss),
      )
      return { encoding: 'application/json' as const, body: { token } }
    },
  })
}
