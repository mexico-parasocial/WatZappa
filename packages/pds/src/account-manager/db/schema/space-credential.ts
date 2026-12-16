import type { DidString } from '@atproto/syntax'

export type PartialDB = {
  space_credential: {
    digest: string
    member: DidString
    authority: DidString
    expiresAt: number
  }
}
