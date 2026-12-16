// @ts-nocheck
/**
 * GENERATED CODE - DO NOT MODIFY
 */
import { type ValidationResult, BlobRef } from '@atproto/lexicon'
import { CID } from 'multiformats/cid'
import { validate as _validate } from '../../../../lexicons.js'
import {
  type $Typed,
  is$typed as _is$typed,
  type OmitKey,
} from '../../../../util.js'

const is$typed = _is$typed,
  validate = _validate
const id = 'com.para.community.wikiPage'

export interface Main {
  $type: 'com.para.community.wikiPage'
  communityUri: string
  kind: 'page' | 'megathread' | (string & {})
  slug: string
  title: string
  body: string
  /** For megathreads: the post that hosts the discussion. */
  threadUri?: string
  /** The latest poll in this discussion. */
  pollUri?: string
  /** Earlier voting rounds in publication order, oldest first. */
  previousPollUris?: string[]
  pinned?: boolean
  sortOrder?: number
  createdBy: string
  createdAt: string
  updatedAt: string
  [k: string]: unknown
}

const hashMain = 'main'

export function isMain<V>(v: V) {
  return is$typed(v, id, hashMain)
}

export function validateMain<V>(v: V) {
  return validate<Main & V>(v, id, hashMain, true)
}

export {
  type Main as Record,
  isMain as isRecord,
  validateMain as validateRecord,
}
