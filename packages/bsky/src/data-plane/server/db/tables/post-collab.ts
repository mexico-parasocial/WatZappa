export const inviteTableName = 'post_collab_invite'
export const acceptanceTableName = 'post_collab_acceptance'
export const declineTableName = 'post_collab_decline'
export const declarationTableName = 'collab_declaration'

/** One invitee named by an author's com.para.feed.collab record. */
export interface PostCollabInvite {
  postUri: string
  subjectDid: string
  authorDid: string
  collabUri: string
  /** Display order, from the record's array order. */
  position: number
  /** Whether the invitee's declaration allowed the invite when indexed. */
  eligible: boolean
  invitedAt: string
  indexedAt: string
}

export interface PostCollabAcceptance {
  uri: string
  cid: string
  creator: string
  postUri: string
  postCid: string
  createdAt: string
  indexedAt: string
}

export interface PostCollabDecline {
  actorDid: string
  postUri: string
  createdAt: string
}

export interface CollabDeclaration {
  uri: string
  cid: string
  creator: string
  allowInvites: string
  indexedAt: string
}

export type PartialDB = {
  [inviteTableName]: PostCollabInvite
  [acceptanceTableName]: PostCollabAcceptance
  [declineTableName]: PostCollabDecline
  [declarationTableName]: CollabDeclaration
}
