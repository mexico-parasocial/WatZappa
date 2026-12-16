import type { Server } from '@atproto/xrpc-server'
import type { AppContext } from '../../../../context.js'
import { com } from '../../../../lexicons/index.js'

/*
 * A private decline: kept by the AppView, never written to a repo. The data
 * plane ignores a decline for a post that never invited the caller.
 */
export default function (server: Server, ctx: AppContext) {
  server.add(com.para.feed.declineCollabInvite, {
    auth: ctx.authVerifier.standard,
    handler: async ({ input, auth }) => {
      await ctx.dataplane.setCollabInviteDeclined({
        actorDid: auth.credentials.iss,
        postUri: input.body.post,
        declined: !input.body.undo,
      })
    },
  })
}
