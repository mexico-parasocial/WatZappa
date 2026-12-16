import { mapDefined } from '@atproto/common'
import { AtUri, type AtUriString } from '@atproto/syntax'
import type { Server } from '@atproto/xrpc-server'
import type { AppContext } from '../../../../context.js'
import { com } from '../../../../lexicons/index.js'
import { resHeaders } from '../../../util.js'

/*
 * The requesting account's pending collab invitations. The data plane leaves
 * out accepted and privately declined ones; posts whose author the viewer
 * blocks are dropped here.
 */
export default function (server: Server, ctx: AppContext) {
  server.add(com.para.feed.getCollabInvites, {
    auth: ctx.authVerifier.standard,
    handler: async ({ params, auth, req }) => {
      const viewer = auth.credentials.iss
      const labelers = ctx.reqLabelers(req)
      const hydrateCtx = await ctx.hydrator.createContext({ labelers, viewer })
      const res = await ctx.dataplane.getCollabInvites({
        actorDid: viewer,
        limit: params.limit,
        cursor: params.cursor,
      })
      const refs = res.invites.map((invite) => ({
        uri: invite.postUri as AtUriString,
      }))
      const state = await ctx.hydrator.hydratePosts(refs, hydrateCtx)
      const invites = mapDefined(res.invites, (invite) => {
        const uri = invite.postUri as AtUriString
        const authorDid = new AtUri(uri).did
        if (
          ctx.views.viewerBlockExists(authorDid, state) ||
          ctx.views.viewerMuteExists(authorDid, state)
        ) {
          return undefined
        }
        const post = ctx.views.post(uri, state)
        if (!post) return undefined
        return {
          post,
          invitedAt:
            invite.invitedAt as com.para.feed.defs.CollabInviteView['invitedAt'],
        }
      })
      return {
        encoding: 'application/json' as const,
        body: { invites, cursor: res.cursor || undefined },
        headers: resHeaders({ labelers: hydrateCtx.labelers }),
      }
    },
  })
}
