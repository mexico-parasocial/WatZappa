import { MINUTE, SECOND, TID } from '@atproto/common'
import {
  type DidString,
  type SpaceRefString,
  isValidDid,
} from '@atproto/syntax'
import { ForbiddenError, InvalidRequestError } from '@atproto/xrpc-server'
import type { AppContext } from '../../../../context.js'
import { com } from '../../../../lexicons/index.js'
import { spaceLogger } from '../../../../logger.js'
import {
  communitySpaceUri,
  isCommunitySpaceMember,
} from '../../../../para/community/space.js'
import {
  SPACE_REGISTRATION_TTL,
  resolveSpaceService,
} from '../../../../space-service.js'
import { activeCommunitySpace } from './community-access.js'
import { toSpaceRef } from './util.js'

/** Keep unrelated authorities closed. Only a local chain can authorize a member contribution. */
export async function assertSpaceWrite(
  ctx: AppContext,
  space: SpaceRefString,
  writer: DidString,
) {
  const { spaceDid } = toSpaceRef(space)
  if (spaceDid === writer) return
  if (space !== communitySpaceUri(spaceDid))
    throw new InvalidRequestError(
      'Unsupported space authority',
      'SpaceNotSupported',
    )
  const { config } = await activeCommunitySpace(ctx, writer, spaceDid)
  if (config.writePolicy !== 'member-list')
    throw new ForbiddenError('Space does not allow member writes')
}

/** The same authority transaction sequences local commits and authenticated PDS notifications. */
export async function processNotifyWrite(
  ctx: AppContext,
  input: com.atproto.space.notifyWrite.$InputBody,
): Promise<void> {
  const { space, repo, repoRev, data } = input
  const { spaceDid } = toSpaceRef(space)
  if (input.spaceRev !== undefined || input.prevSpaceRev !== undefined)
    throw new InvalidRequestError(
      'Only the authority can assign space revisions',
    )
  if (data.length !== 32)
    throw new InvalidRequestError('Expected a SHA-256 commit digest')
  if (TID.fromStr(repoRev).timestamp() > (Date.now() + 5 * MINUTE) * 1000)
    throw new InvalidRequestError('Repo revision is in the future', 'FutureRev')
  if (
    space !== communitySpaceUri(spaceDid) ||
    !(await ctx.accountManager.getAccount(spaceDid))
  )
    throw new InvalidRequestError('Space not found', 'SpaceNotFound')
  await ctx.actorStore.ensureLatestSchema(spaceDid)
  const sequence = await ctx.actorStore.transact(spaceDid, async (txn) => {
    const config = await txn.space.getActiveSpaceConfig(space)
    if (
      config.writePolicy !== 'member-list' ||
      config.appAccessType !== 'open' ||
      !(await txn.community.isCommunity()) ||
      !(await isCommunitySpaceMember(txn, repo))
    )
      throw new ForbiddenError('notifyWrite writer is not authorized')
    return txn.space.recordWriter(space, repo, repoRev, data)
  })

  if (!sequence) return
  // Do not send historical notices to services that subscribe while work is queued.
  const expiresThrough = new Date(
    Date.now() + SPACE_REGISTRATION_TTL,
  ).toISOString()
  ctx.backgroundQueue.add(async (_, signal) => {
    let cursor: string | undefined
    while (!signal.aborted) {
      const page = await ctx.actorStore.read(spaceDid, (store) =>
        store.space.getWriteSubscriptions(space, expiresThrough, cursor),
      )
      if (!page.length) return
      for (const { serviceDid, registeredBy, expiresAt } of page) {
        if (signal.aborted) return
        if (!registeredBy || !isValidDid(registeredBy)) continue
        try {
          const endpoint = await resolveSpaceService(ctx.idResolver, serviceDid)
          if (!endpoint) continue
          const method = com.atproto.space.notifyWrite
          const { headers } = await ctx.serviceAuthHeaders(
            spaceDid,
            serviceDid,
            method.$lxm,
          )
          const account = await ctx.accountManager.getAccount(registeredBy)
          if (!account || account.deactivatedAt || account.takedownRef) continue
          const subscribed = await ctx.actorStore.read(
            spaceDid,
            async (store) =>
              (await store.space.hasSubscription(
                space,
                serviceDid,
                registeredBy,
                expiresAt,
              )) && (await isCommunitySpaceMember(store, registeredBy)),
          )
          if (!subscribed) continue
          await ctx.safeClient(endpoint).xrpc(method, {
            body: { space, repo, repoRev, data, ...sequence },
            headers,
            signal: AbortSignal.any([signal, AbortSignal.timeout(10 * SECOND)]),
          })
        } catch {
          if (!signal.aborted)
            spaceLogger.warn('Could not forward Space update to subscriber')
        }
      }
      cursor = page.at(-1)!.serviceDid
    }
  })
}
