import { ForbiddenError, type Server } from '@atproto/xrpc-server'
import type { AppContext } from '../../../../context.js'
import { com } from '../../../../lexicons/index.js'
import {
  type PreparedCreate,
  type PreparedUpdate,
  prepareCreate,
  prepareUpdate,
  spaceRecordUri,
} from '../../../../repo/index.js'
import { asRequestError } from './util.js'
import { assertSpaceWrite } from './write-access.js'

export default function (server: Server, ctx: AppContext) {
  server.add(com.atproto.space.putRecord, {
    auth: ctx.authVerifier.spaceAuthorization({
      checkTakedown: true,
      checkDeactivated: true,
      authorize: () => {
        // Performed in the handler as it requires the request body
      },
    }),
    rateLimit: [
      {
        name: 'repo-write-hour',
        calcKey: ({ auth }) => auth.credentials.did,
        calcPoints: () => 2,
      },
      {
        name: 'repo-write-day',
        calcKey: ({ auth }) => auth.credentials.did,
        calcPoints: () => 2,
      },
    ],
    opts: {
      jsonLimit: 1_000_000,
    },
    handler: async ({ input, auth }) => {
      const did = auth.credentials.did
      const { space, repo, collection, rkey, record } = input.body
      if (repo !== did) {
        throw new ForbiddenError('repo must match authenticated user')
      }
      await assertSpaceWrite(ctx, space, did)

      await ctx.actorStore.ensureLatestSchema(did)
      const { write, commit } = await ctx.actorStore.transact(
        did,
        async (actorTxn) => {
          // Resolve to what this write actually is, so an app granted only `update`
          // isn't asked for `create` too.
          const uri = spaceRecordUri(space, did, collection, rkey)
          const exists = await actorTxn.space.hasRecord(uri.toString())

          auth.credentials.permissions.assertSpaceRef(space, {
            action: exists ? 'update' : 'create',
            collection,
          })

          const writeInfo = {
            did,
            space,
            collection,
            rkey,
            record,
            validate: input.body.validate,
          }
          const write = await asRequestError<PreparedCreate | PreparedUpdate>(
            () =>
              exists ? prepareUpdate(writeInfo) : prepareCreate(writeInfo),
          )

          const commit = await actorTxn.space.applyWrites(space, [write])
          return { write, commit }
        },
      )

      await ctx.spaceWriteNotifications.notify(space, did, commit)
      return {
        encoding: 'application/json' as const,
        body: {
          uri: write.uri.toString(),
          cid: write.cid.toString(),
          validationStatus: write.validationStatus,
        },
      }
    },
  })
}
