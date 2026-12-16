import { AtUri, type AtUriString } from '@atproto/syntax'
import { InvalidRequestError, type Server } from '@atproto/xrpc-server'
import type { AppContext } from '../../../../context.js'
import { com } from '../../../../lexicons/index.js'
import { resHeaders } from '../../../util.js'

/*
 * The Colaboradores sheet: a collab post's author and co-authors. Pending
 * invitees are listed only for the author; see views.postCollaborators.
 */
export default function (server: Server, ctx: AppContext) {
  server.add(com.para.feed.getPostCollaborators, {
    auth: ctx.authVerifier.standardOptional,
    handler: async ({ params, auth, req }) => {
      const viewer = auth.credentials.iss
      const labelers = ctx.reqLabelers(req)
      const hydrateCtx = await ctx.hydrator.createContext({ labelers, viewer })
      const uri = params.post as AtUriString
      const state = await ctx.hydrator.hydratePosts([{ uri }], hydrateCtx)
      const post = ctx.views.post(uri, state)
      if (!post) {
        throw new InvalidRequestError('Post not found', 'NotFound')
      }
      return {
        encoding: 'application/json' as const,
        body: {
          post: uri,
          author: ctx.views.profileBasic(new AtUri(uri).did, state),
          collaborators: ctx.views.postCollaborators(uri, state),
        },
        headers: resHeaders({ labelers: hydrateCtx.labelers }),
      }
    },
  })
}
