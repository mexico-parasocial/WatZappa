import { toDatetimeString } from '@atproto/syntax'
import { InvalidRequestError, type Server } from '@atproto/xrpc-server'
import type { AppContext } from '../../../../context.js'
import { com } from '../../../../lexicons/index.js'
import { isCommunitySpaceMember } from '../../../../para/community/space.js'
import {
  SPACE_REGISTRATION_TTL,
  resolveSpaceService,
} from '../../../../space-service.js'
import { spaceCredentialAuth } from './read-auth.js'
import { assertSpaceRead } from './util.js'

export default function (server: Server, ctx: AppContext) {
  server.add(com.atproto.space.registerNotify, {
    auth: spaceCredentialAuth(ctx),
    handler: async ({ input, auth }) => {
      const { space, service } = input.body
      const { iss, member } = auth.credentials
      assertSpaceRead(auth, space, iss)
      const endpoint = await resolveSpaceService(ctx.idResolver, service).catch(
        () => undefined,
      )
      if (!endpoint)
        throw new InvalidRequestError(
          'Cannot resolve syncer service',
          'ServiceNotResolvable',
        )
      const expiresAt = toDatetimeString(Date.now() + SPACE_REGISTRATION_TTL)
      await ctx.actorStore.transact(iss, async (txn) => {
        await txn.space.getActiveSpaceConfig(space)
        if (!(await isCommunitySpaceMember(txn, member)))
          throw new InvalidRequestError('Space not found', 'SpaceNotFound')
        await txn.space.recordCredentialRecipient({
          space,
          serviceDid: service,
          serviceEndpoint: endpoint,
          expiresAt,
          registeredBy: member,
        })
      })
      return { encoding: 'application/json' as const, body: { expiresAt } }
    },
  })
}
