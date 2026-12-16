import { DAY, getPdsEndpoint, getServiceEndpoint } from '@atproto/common'
import type { IdResolver } from '@atproto/identity'
import { isValidDid } from '@atproto/syntax'

export const SPACE_REGISTRATION_TTL = DAY

/** A bare DID selects its PDS. A service fragment must resolve exactly. */
export async function resolveSpaceService(
  resolver: IdResolver,
  service: string,
): Promise<string | undefined> {
  const [did, fragment, extra] = service.split('#')
  if (
    !isValidDid(did) ||
    fragment === '' ||
    extra !== undefined ||
    /\s/.test(service)
  )
    return
  const doc = await resolver.did.resolve(did)
  if (!doc || doc.id !== did) return
  return fragment
    ? getServiceEndpoint(doc, { id: '#' + fragment })
    : getPdsEndpoint(doc)
}
