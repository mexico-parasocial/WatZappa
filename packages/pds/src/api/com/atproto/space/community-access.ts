import type { DidString, SpaceRefString } from '@atproto/syntax'
import { InvalidRequestError } from '@atproto/xrpc-server'
import type { OAuthOutput } from '../../../../auth-output.js'
import type { AppContext } from '../../../../context.js'
import {
  communitySpaceUri,
  isCommunitySpaceMember,
} from '../../../../para/community/space.js'
import { toSpaceRef } from './util.js'

/** Only the local community account's members space is eligible for delegated access. */
export async function communityAccess(
  ctx: AppContext,
  auth: OAuthOutput,
  space: SpaceRefString,
) {
  const { spaceDid } = toSpaceRef(space)
  const { did, permissions } = auth.credentials
  permissions.assertSpaceRef(space, { action: 'read' })
  const denied = () =>
    new InvalidRequestError('Space not found', 'SpaceNotFound')
  if (space !== communitySpaceUri(spaceDid)) throw denied()
  return activeCommunitySpace(ctx, did, spaceDid)
}

export async function activeCommunitySpace(
  ctx: AppContext,
  did: DidString,
  spaceDid: DidString,
) {
  const space = communitySpaceUri(spaceDid)
  const denied = () =>
    new InvalidRequestError('Space not found', 'SpaceNotFound')
  const account = await ctx.accountManager.getAccount(spaceDid)
  if (!account || account.deactivatedAt || account.takedownRef) throw denied()
  await ctx.actorStore.ensureLatestSchema(spaceDid)
  return ctx.actorStore.read(spaceDid, async (store) => {
    if (
      !(await store.community.isCommunity()) ||
      !(await isCommunitySpaceMember(store, did))
    )
      throw denied()
    const config = await store.space.getActiveSpaceConfig(space)
    if (config.readPolicy !== 'member-list' || config.appAccessType !== 'open')
      throw denied()
    return { spaceDid, config }
  })
}
