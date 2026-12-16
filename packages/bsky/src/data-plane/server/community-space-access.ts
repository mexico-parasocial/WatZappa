import { getAuthoritySnapshot } from './community-authority.js'
import { communityAccountUri } from './community-membership.js'
import type { Database } from './db/index.js'

// Eligibility only. Callers must bind the authority to the requested space
// and the subject to the authenticated principal before consulting this.
export async function communitySpaceAccess(
  db: Database,
  authority: string,
  subject: string,
  audience: 'members' | 'announcements' | 'moderation' | 'council',
  now = Date.now(),
): Promise<'none' | 'read' | 'read-write'> {
  // OD-9 has no council office yet. Owners cannot substitute for it.
  if (audience === 'council') return 'none'
  const snapshot = await getAuthoritySnapshot(
    db,
    communityAccountUri(authority),
    subject,
    now,
  )
  if (snapshot.membershipState !== 'active') return 'none'
  const staff =
    snapshot.roles.includes('moderator') || snapshot.roles.includes('owner')
  switch (audience) {
    case 'members':
      return 'read-write'
    case 'moderation':
      return staff ? 'read-write' : 'none'
    case 'announcements':
      return staff ? 'read-write' : 'read'
    default:
      return 'none'
  }
}
