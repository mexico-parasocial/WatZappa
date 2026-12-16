import type { Server } from '@atproto/xrpc-server'
import type { AppContext } from '../../../../context.js'
import { com } from '../../../../lexicons/index.js'
import { spaceCredentialAuth } from './read-auth.js'
import { assertSpaceRead } from './util.js'

export default function (server: Server, ctx: AppContext) {
  server.add(com.atproto.space.unregisterNotify, {
    auth: spaceCredentialAuth(ctx),
    handler: async ({ input, auth }) => {
      const { space, service } = input.body
      const { iss } = auth.credentials
      assertSpaceRead(auth, space, iss)
      // Withdrawal must work even after the service disappears from the DID document.
      await ctx.actorStore.transact(iss, async (txn) => {
        await txn.space.getActiveSpaceConfig(space)
        await txn.space.removeCredentialRecipient(space, service)
      })
    },
  })
}
