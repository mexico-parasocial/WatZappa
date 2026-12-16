// @ts-nocheck
/**
 * GENERATED CODE - DO NOT MODIFY
 */
import { type HeadersMap, XRPCError } from '@atproto/xrpc'
import { type ValidationResult, BlobRef } from '@atproto/lexicon'
import { CID } from 'multiformats/cid'
import { validate as _validate } from '../../../../lexicons.js'
import {
  type $Typed,
  is$typed as _is$typed,
  type OmitKey,
} from '../../../../util.js'
import type * as ComParaCommunityListActivities from './listActivities.js'

const is$typed = _is$typed,
  validate = _validate
const id = 'com.para.community.getActivity'

export type QueryParams = {
  uri: string
}
export type InputSchema = undefined

export interface OutputSchema {
  activity: ComParaCommunityListActivities.ActivityView
  ledger: LedgerEntryView[]
  /** Oldest first by measuredAt. */
  measurements: MeasurementView[]
  /** The latest answer per author, subject and role. */
  acknowledgements: AcknowledgementView[]
}

export interface CallOptions {
  signal?: AbortSignal
  headers?: HeadersMap
}

export interface Response {
  success: boolean
  headers: HeadersMap
  data: OutputSchema
}

export class NotFoundError extends XRPCError {
  constructor(src: XRPCError) {
    super(src.status, src.error, src.message, src.headers, { cause: src })
  }
}

export function toKnownErr(e: any) {
  if (e instanceof XRPCError) {
    if (e.error === 'NotFound') return new NotFoundError(e)
  }

  return e
}

export interface LedgerEntryView {
  $type?: 'com.para.community.getActivity#ledgerEntryView'
  uri: string
  cid: string
  author: string
  /** The com.para.community.activityLedgerEntry record. */
  record: { [_ in string]: unknown }
  indexedAt: string
}

const hashLedgerEntryView = 'ledgerEntryView'

export function isLedgerEntryView<V>(v: V) {
  return is$typed(v, id, hashLedgerEntryView)
}

export function validateLedgerEntryView<V>(v: V) {
  return validate<LedgerEntryView & V>(v, id, hashLedgerEntryView)
}

export interface MeasurementView {
  $type?: 'com.para.community.getActivity#measurementView'
  uri: string
  cid: string
  author: string
  /** Written by one of the community's current organizers. Any other measurement is an independent count. */
  official: boolean
  /** The record was changed after it was first indexed. `record` is always the first version. */
  edited: boolean
  /** The first indexed version of the com.para.community.activityMeasurement record. */
  record: { [_ in string]: unknown }
  indexedAt: string
}

const hashMeasurementView = 'measurementView'

export function isMeasurementView<V>(v: V) {
  return is$typed(v, id, hashMeasurementView)
}

export function validateMeasurementView<V>(v: V) {
  return validate<MeasurementView & V>(v, id, hashMeasurementView)
}

export interface AcknowledgementView {
  $type?: 'com.para.community.getActivity#acknowledgementView'
  uri: string
  cid: string
  author: string
  role: 'recipient' | 'contributor' | (string & {})
  response: 'accepted' | 'rejected' | 'partial' | (string & {})
  /** The ledger entry or activity answered. */
  subjectUri: string
  /** The acknowledgement pins the version of its subject served now. False means the subject changed after it was answered. */
  current: boolean
  /** The record was changed after it was first indexed. `record` is always the first version. */
  edited: boolean
  /** The first indexed version of the com.para.community.activityAcknowledgement record. */
  record: { [_ in string]: unknown }
  indexedAt: string
}

const hashAcknowledgementView = 'acknowledgementView'

export function isAcknowledgementView<V>(v: V) {
  return is$typed(v, id, hashAcknowledgementView)
}

export function validateAcknowledgementView<V>(v: V) {
  return validate<AcknowledgementView & V>(v, id, hashAcknowledgementView)
}
