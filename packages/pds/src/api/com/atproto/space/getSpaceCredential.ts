import {
  SPACE_TOKEN_TYPES,
  createSpaceToken,
  isP256DidKey,
  spaceHostAud,
  verifySpaceToken,
} from '@atproto/space'
import { InvalidRequestError, type Server } from '@atproto/xrpc-server'
import type { AppContext } from '../../../../context.js'
import { com } from '../../../../lexicons/index.js'
import { communityAccess } from './community-access.js'
import { rememberCredential } from './read-auth.js'

export default function (server: Server, ctx: AppContext) {
  server.add(com.atproto.space.getSpaceCredential, {
    auth: ctx.authVerifier.spaceAuthorization({
      checkTakedown: true,
      checkDeactivated: true,
      authorize: () => {
        /* Scoped in communityAccess. */
      },
    }),
    handler: async ({ auth, input, res }) => {
      res.setHeader('Cache-Control', 'private, no-store')
      const { space, credentialKid, delegationToken, clientAttestation } =
        input.body
      if (!isP256DidKey(credentialKid))
        throw new InvalidRequestError('Expected a P-256 did:key')
      if (clientAttestation !== undefined)
        throw new InvalidRequestError(
          'App attestations are unsupported',
          'InvalidClientAttestation',
        )
      const invalid = () =>
        new InvalidRequestError('Invalid delegation', 'InvalidDelegationToken')
      if (!delegationToken || delegationToken.length > 8192) throw invalid()
      const { spaceDid } = await communityAccess(ctx, auth, space)
      const subject = auth.credentials.did
      // Never select a local key from the unverified JWT issuer.
      const key = await ctx.actorStore.keypair(subject)
      const { payload } = await verifySpaceToken(
        'delegation',
        delegationToken,
        {
          getSigningKey: () => key.did(),
          sub: space,
          aud: spaceHostAud(spaceDid),
        },
      ).catch(() => {
        throw invalid()
      })
      const { iss, iat, exp, jti } = payload
      const now = Math.floor(Date.now() / 1000)
      if (
        iss !== subject ||
        !Number.isSafeInteger(iat) ||
        !Number.isSafeInteger(exp) ||
        iat > now ||
        exp <= now ||
        exp <= iat ||
        exp - iat > SPACE_TOKEN_TYPES.delegation.expiresInSec
      )
        throw invalid()
      if (
        !(await ctx.authVerifier.oauthVerifier.replayManager.uniqueSpaceDelegation(
          iss,
          jti,
          exp,
        ))
      )
        throw invalid()
      const credential = await createSpaceToken(
        'credential',
        { iss: spaceDid, sub: space, keyId: credentialKid, expiresInSec: 60 },
        await ctx.actorStore.keypair(spaceDid),
      )
      await rememberCredential(ctx, credential, spaceDid, subject)
      return { encoding: 'application/json' as const, body: { credential } }
    },
  })
}
