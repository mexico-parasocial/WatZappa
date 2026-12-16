import { createHash } from 'node:crypto'
import {
  parseSpaceToken,
  verifyCredentialSig,
  verifySpaceToken,
} from '@atproto/space'
import { type DidString, isValidDid } from '@atproto/syntax'
import {
  AuthRequiredError,
  type MethodAuthVerifier,
} from '@atproto/xrpc-server'
import type { OAuthOutput } from '../../../../auth-output.js'
import type { AppContext } from '../../../../context.js'
import { communitySpaceUri } from '../../../../para/community/space.js'
import { appendVary } from '../../../../util/http.js'
import { activeCommunitySpace } from './community-access.js'

export type SpaceReadAuth =
  | OAuthOutput
  | {
      credentials: {
        type: 'space_credential'
        member: DidString
        iss: DidString
        audience: DidString
        space: string
      }
    }

const digest = (jwt: string) => createHash('sha256').update(jwt).digest('hex')

// The upstream credential has no member claim. Only credentials minted here
// after OAuth delegation have a local subject for the OD-9 revocation check.
export async function rememberCredential(
  ctx: AppContext,
  jwt: string,
  authority: DidString,
  member: DidString,
) {
  const { payload } = parseSpaceToken('credential', jwt)
  const db = ctx.accountManager.db.db
  const expired = db
    .selectFrom('space_credential')
    .select('digest')
    .where('expiresAt', '<=', Date.now())
    .limit(100)
  await db
    .deleteFrom('space_credential')
    .where('digest', 'in', expired)
    .execute()
  await db
    .insertInto('space_credential')
    .values({
      digest: digest(jwt),
      authority,
      member,
      expiresAt: payload.exp * 1000,
    })
    .execute()
}

/** Signed sync reads or the existing OAuth-only self read. Never used for writes. */
export function authorizationOrSpaceCredential(
  ctx: AppContext,
): MethodAuthVerifier<SpaceReadAuth> {
  const oauth = ctx.authVerifier.spaceAuthorization({
    authorize: () => {
      /* Scoped in assertSpaceRead. */
    },
  })
  return async (request) => {
    const { req, res } = request
    const match = /^Atproto-Space-Credential (\S+)$/i.exec(
      req.headers.authorization ?? '',
    )
    if (!match) return oauth(request)
    res.setHeader('Cache-Control', 'private, no-store')
    appendVary(res, 'Authorization')
    const invalid = () =>
      new AuthRequiredError('Invalid space credential', 'InvalidCredential')
    const jwt = match[1]
    if (
      jwt.length > 8192 ||
      [
        'authorization',
        'signature',
        'signature-input',
        'atproto-space-audience',
      ].some((h) => req.headersDistinct[h]?.length !== 1)
    )
      throw invalid()
    const audience = req.headers['atproto-space-audience']
    if (typeof audience !== 'string' || !isValidDid(audience))
      throw new AuthRequiredError('Invalid space audience', 'BadSpaceAudience')
    const binding = await ctx.accountManager.db.db
      .selectFrom('space_credential')
      .select(['member', 'authority'])
      .where('digest', '=', digest(jwt))
      .where('expiresAt', '>', Date.now())
      .executeTakeFirst()
    if (!binding) throw invalid()
    const { member, authority } = binding
    const space = communitySpaceUri(authority)
    const key = await ctx.actorStore.keypair(authority)
    const { payload } = await verifySpaceToken('credential', jwt, {
      sub: space,
      getSigningKey: () => key.did(),
    }).catch(() => {
      throw invalid()
    })
    if (payload.iss !== authority || !payload.cnf) throw invalid()
    await verifyCredentialSig(req.headers, payload.cnf.kid).catch(() => {
      throw new AuthRequiredError(
        'Invalid HTTP message signature',
        'BadSpaceSignature',
      )
    })
    const account = await ctx.accountManager.getAccount(member)
    if (!account || account.deactivatedAt || account.takedownRef)
      throw invalid()
    await activeCommunitySpace(ctx, member, authority)
    if (
      audience !== authority &&
      !(await ctx.actorStore.read(authority, (store) =>
        store.space.hasWriter(space, audience),
      ))
    ) {
      throw new AuthRequiredError(
        'Unknown space repo audience',
        'BadSpaceAudience',
      )
    }
    return {
      credentials: {
        type: 'space_credential' as const,
        member,
        iss: authority,
        space,
        audience,
      },
    }
  }
}

/** Registration and discovery are restricted to signed requests addressed to the authority. */
export function spaceCredentialAuth(
  ctx: AppContext,
): MethodAuthVerifier<Exclude<SpaceReadAuth, OAuthOutput>> {
  const verify = authorizationOrSpaceCredential(ctx)
  return async (request) => {
    const result = await verify(request)
    if (!('credentials' in result)) return result
    const { credentials } = result
    if (
      credentials.type !== 'space_credential' ||
      credentials.audience !== credentials.iss
    )
      throw new AuthRequiredError(
        'Expected a signed credential addressed to the space authority',
        'BadSpaceAudience',
      )
    return { credentials }
  }
}
