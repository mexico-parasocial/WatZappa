import type { Server } from '@atproto/xrpc-server'
import type { AppContext } from '../../../../context.js'
import { com } from '../../../../lexicons/index.js'
import { communitySpaceUri } from '../../../../para/community/space.js'
import { toLexConfig } from '../../../../simplespace/config.js'
import type { SimpleSpaceManager } from '../../../../simplespace/manager.js'
import { communityAccess } from '../space/community-access.js'
import { assertSpaceOwner, toSpaceRef } from '../space/util.js'

export default function (
  server: Server,
  ctx: AppContext,
  manager: SimpleSpaceManager,
) {
  server.add(com.atproto.simplespace.getSpace, {
    auth: ctx.authVerifier.spaceAuthorization({
      checkTakedown: true,
      checkDeactivated: true,
      authorize: () => {
        // Performed in the handler as it requires the `space` param
      },
    }),
    handler: async ({ params, auth, res }) => {
      const { space } = params
      res.setHeader('Cache-Control', 'private, no-store')
      const { spaceDid } = toSpaceRef(space)
      if (
        spaceDid !== auth.credentials.did &&
        space === communitySpaceUri(spaceDid)
      ) {
        const { config } = await communityAccess(ctx, auth, space)
        return {
          encoding: 'application/json' as const,
          body: toLexConfig(config),
        }
      }
      assertSpaceOwner(auth, space, { action: 'read_self' })
      return {
        encoding: 'application/json' as const,
        body: await manager.getSpace(space),
      }
    },
  })
}
