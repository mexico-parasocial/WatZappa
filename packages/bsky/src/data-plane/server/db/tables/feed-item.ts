export const tableName = 'feed_item'

export interface FeedItem {
  uri: string
  cid: string
  /** 'collab' puts a co-authored post on a collaborator's feeds; `uri` is their acceptance. */
  type: 'post' | 'repost' | 'collab'
  postUri: string
  originatorDid: string
  sortAt: string
}

export type PartialDB = { [tableName]: FeedItem }
