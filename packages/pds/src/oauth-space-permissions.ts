import {
  ScopePermissionsTransition,
  SpacePermission,
} from '@atproto/oauth-scopes'
import type { DidString } from '@atproto/syntax'

// Static client metadata cannot enumerate the DIDs of future users. Resolve
// self only after token verification, never against a request's repo field.
export function permissionsForSubject(
  scope: string | undefined,
  did: DidString,
) {
  return new ScopePermissionsTransition(
    scope?.split(' ').map((raw) => {
      if (!raw.startsWith('space:')) return raw
      const grant = SpacePermission.fromString(raw)
      return grant?.isSelfAuthority
        ? grant.withResolvedAuthority(did).toString()
        : raw
    }),
  )
}
