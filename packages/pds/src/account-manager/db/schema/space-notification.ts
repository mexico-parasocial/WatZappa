import type { DidString, SpaceRefString } from '@atproto/syntax'

export interface SpaceNotificationRetry {
  space: SpaceRefString
  repo: DidString
  repoRev: string
  data: Uint8Array
  attempts: number
  retryAt: number
  expiresAt: number
}
export type PartialDB = { space_notification_retry: SpaceNotificationRetry }
