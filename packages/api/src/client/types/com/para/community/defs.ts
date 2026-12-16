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
import type * as ComAtprotoRepoStrongRef from '../../atproto/repo/strongRef.js'
import type * as AppBskyActorDefs from '../../../app/bsky/actor/defs.js'

const is$typed = _is$typed,
  validate = _validate
const id = 'com.para.community.defs'

export interface Summary {
  $type?: 'com.para.community.defs#summary'
  members: number
  visiblePosters: number
  policyPosts: number
  matterPosts: number
  badgeHolders: number
}

const hashSummary = 'summary'

export function isSummary<V>(v: V) {
  return is$typed(v, id, hashSummary)
}

export function validateSummary<V>(v: V) {
  return validate<Summary & V>(v, id, hashSummary)
}

export interface Person {
  $type?: 'com.para.community.defs#person'
  did?: string
  handle?: string
  displayName?: string
  avatar?: string
}

const hashPerson = 'person'

export function isPerson<V>(v: V) {
  return is$typed(v, id, hashPerson)
}

export function validatePerson<V>(v: V) {
  return validate<Person & V>(v, id, hashPerson)
}

export interface ModeratorView {
  $type?: 'com.para.community.defs#moderatorView'
  did?: string
  handle?: string
  displayName?: string
  avatar?: string
  role: string
  badge: string
  capabilities: string[]
  validFrom?: string
  validUntil?: string
  ratifiedBy?: string
}

const hashModeratorView = 'moderatorView'

export function isModeratorView<V>(v: V) {
  return is$typed(v, id, hashModeratorView)
}

export function validateModeratorView<V>(v: V) {
  return validate<ModeratorView & V>(v, id, hashModeratorView)
}

export interface OfficialView {
  $type?: 'com.para.community.defs#officialView'
  did?: string
  handle?: string
  displayName?: string
  avatar?: string
  office: string
  mandate: string
  validFrom?: string
  validUntil?: string
  ratifiedBy?: string
}

const hashOfficialView = 'officialView'

export function isOfficialView<V>(v: V) {
  return is$typed(v, id, hashOfficialView)
}

export function validateOfficialView<V>(v: V) {
  return validate<OfficialView & V>(v, id, hashOfficialView)
}

export interface Applicant {
  $type?: 'com.para.community.defs#applicant'
  did?: string
  handle?: string
  displayName?: string
  avatar?: string
  appliedAt: string
  status: 'applied' | 'approved' | 'rejected' | (string & {})
  note?: string
}

const hashApplicant = 'applicant'

export function isApplicant<V>(v: V) {
  return is$typed(v, id, hashApplicant)
}

export function validateApplicant<V>(v: V) {
  return validate<Applicant & V>(v, id, hashApplicant)
}

export interface DeputyRoleView {
  $type?: 'com.para.community.defs#deputyRoleView'
  key: string
  tier: string
  role: string
  description: string
  capabilities: string[]
  activeHolder?: Person
  activeSince?: string
  validFrom?: string
  validUntil?: string
  ratifiedBy?: string
  votes: number
  applicants: Applicant[]
}

const hashDeputyRoleView = 'deputyRoleView'

export function isDeputyRoleView<V>(v: V) {
  return is$typed(v, id, hashDeputyRoleView)
}

export function validateDeputyRoleView<V>(v: V) {
  return validate<DeputyRoleView & V>(v, id, hashDeputyRoleView)
}

export interface Metadata {
  $type?: 'com.para.community.defs#metadata'
  termLengthDays?: number
  reviewCadence?: string
  escalationPath?: string
  publicContact?: string
  lastPublishedAt?: string
  state?: string
  matterFlairIds?: string[]
  policyFlairIds?: string[]
}

const hashMetadata = 'metadata'

export function isMetadata<V>(v: V) {
  return is$typed(v, id, hashMetadata)
}

export function validateMetadata<V>(v: V) {
  return validate<Metadata & V>(v, id, hashMetadata)
}

export interface HistoryEntry {
  $type?: 'com.para.community.defs#historyEntry'
  id: string
  action: string
  actorDid?: string
  actorHandle?: string
  createdAt: string
  summary: string
  /** Reference to an approved assembly decision that authorized this change. */
  ratifiedBy?: string
}

const hashHistoryEntry = 'historyEntry'

export function isHistoryEntry<V>(v: V) {
  return is$typed(v, id, hashHistoryEntry)
}

export function validateHistoryEntry<V>(v: V) {
  return validate<HistoryEntry & V>(v, id, hashHistoryEntry)
}

export interface ProtectedAction {
  $type?: 'com.para.community.defs#protectedAction'
  action:
    | 'membership.approve'
    | 'member.remove'
    | 'member.block'
    | 'moderator.elect'
    | 'moderator.recall'
    | 'moderation.appeal'
    | 'governance.amend'
    | 'organization.change'
    | 'admission.change'
    | 'owner.recover'
    | 'budget.approve'
    | (string & {})
  subject: string
  payloadHash?: string
}

const hashProtectedAction = 'protectedAction'

export function isProtectedAction<V>(v: V) {
  return is$typed(v, id, hashProtectedAction)
}

export function validateProtectedAction<V>(v: V) {
  return validate<ProtectedAction & V>(v, id, hashProtectedAction)
}

export interface RoleDefinition {
  $type?: 'com.para.community.defs#roleDefinition'
  role:
    'visitor' | 'member' | 'moderator' | 'owner' | 'assembly' | (string & {})
  howToObtain: string
  responsibilities: string[]
  actions: string[]
  permissions: string[]
}

const hashRoleDefinition = 'roleDefinition'

export function isRoleDefinition<V>(v: V) {
  return is$typed(v, id, hashRoleDefinition)
}

export function validateRoleDefinition<V>(v: V) {
  return validate<RoleDefinition & V>(v, id, hashRoleDefinition)
}

export interface RoleHolder {
  $type?: 'com.para.community.defs#roleHolder'
  did: string
  role: 'member' | 'moderator' | 'owner' | (string & {})
  effectiveAt: string
  expiresAt?: string
  evidence: string
}

const hashRoleHolder = 'roleHolder'

export function isRoleHolder<V>(v: V) {
  return is$typed(v, id, hashRoleHolder)
}

export function validateRoleHolder<V>(v: V) {
  return validate<RoleHolder & V>(v, id, hashRoleHolder)
}

export interface AvailableAction {
  $type?: 'com.para.community.defs#availableAction'
  action: string
  status: 'allowed' | 'requires_approval' | 'denied' | (string & {})
  policy: string
  reason?: string
  evidence?: string
}

const hashAvailableAction = 'availableAction'

export function isAvailableAction<V>(v: V) {
  return is$typed(v, id, hashAvailableAction)
}

export function validateAvailableAction<V>(v: V) {
  return validate<AvailableAction & V>(v, id, hashAvailableAction)
}

export interface SharedContentView {
  $type?: 'com.para.community.defs#sharedContentView'
  uri: string
  cid: string
  subject: ComAtprotoRepoStrongRef.Main
  communityUri: string
  sourceCommunityUri?: string
  contentType:
    | 'post'
    | 'cabildeo'
    | 'collection'
    | 'mapInitiative'
    | 'external'
    | (string & {})
  sharedBy: string
  sharedByHandle?: string
  note?: string
  visibility?: 'community' | 'public' | 'stewards' | (string & {})
  sourceApp?: string
  embedContext?: { [_ in string]: unknown }
  pinned?: boolean
  sortRank?: number
  createdAt: string
  removed: boolean
  removedAt?: string
  removedBy?: string
  latestAction?: SharedContentActionView
  hydrationState?: 'ready' | 'unresolved' | 'deleted' | (string & {})
}

const hashSharedContentView = 'sharedContentView'

export function isSharedContentView<V>(v: V) {
  return is$typed(v, id, hashSharedContentView)
}

export function validateSharedContentView<V>(v: V) {
  return validate<SharedContentView & V>(v, id, hashSharedContentView)
}

export interface SharedContentActionView {
  $type?: 'com.para.community.defs#sharedContentActionView'
  uri: string
  cid: string
  sharedContent: ComAtprotoRepoStrongRef.Main
  communityUri: string
  action: 'remove' | 'restore' | 'pin' | 'unpin' | (string & {})
  note?: string
  createdAt: string
  createdBy: string
}

const hashSharedContentActionView = 'sharedContentActionView'

export function isSharedContentActionView<V>(v: V) {
  return is$typed(v, id, hashSharedContentActionView)
}

export function validateSharedContentActionView<V>(v: V) {
  return validate<SharedContentActionView & V>(
    v,
    id,
    hashSharedContentActionView,
  )
}

export interface CommunityRelationView {
  $type?: 'com.para.community.defs#communityRelationView'
  uri: string
  cid: string
  parentCommunityUri: string
  childCommunityUri: string
  relation: 'parentChild' | (string & {})
  createdAt: string
  createdBy: string
}

const hashCommunityRelationView = 'communityRelationView'

export function isCommunityRelationView<V>(v: V) {
  return is$typed(v, id, hashCommunityRelationView)
}

export function validateCommunityRelationView<V>(v: V) {
  return validate<CommunityRelationView & V>(v, id, hashCommunityRelationView)
}

export interface BriefingPackView {
  $type?: 'com.para.community.defs#briefingPackView'
  uri: string
  cid: string
  packType: 'party_lobbying'
  communityUri: string
  party: string
  title: string
  summary?: string
  cabildeoUris?: string[]
  civicTreeCardIds?: string[]
  evidenceUris?: string[]
  sembleCollectionUri?: string
  marginCollectionUri?: string
  obsidianExportUri?: string
  status: 'draft' | 'published' | 'archived'
  createdBy: string
  creator?: AppBskyActorDefs.ProfileView
  createdAt: string
  updatedAt: string
}

const hashBriefingPackView = 'briefingPackView'

export function isBriefingPackView<V>(v: V) {
  return is$typed(v, id, hashBriefingPackView)
}

export function validateBriefingPackView<V>(v: V) {
  return validate<BriefingPackView & V>(v, id, hashBriefingPackView)
}

/** Someone credited with work on a community activity. Give `did` for a person or organization on the network, `name` for one who is not; at least one of the two. Being listed is the organizer's claim only: it counts as confirmed once that DID publishes a com.para.community.activityAcknowledgement accepting the activity. */
export interface ActivityContributor {
  $type?: 'com.para.community.defs#activityContributor'
  did?: string
  /** Public name of a contributor without an account. Never a private person's name without their consent. */
  name?: string
  role:
    | 'organizer'
    | 'facilitator'
    | 'speaker'
    | 'volunteer'
    | 'logistics'
    | 'safety'
    | 'treasurer'
    | 'signature_collector'
    | 'notary'
    | 'sponsor'
    | 'partner_organization'
    | (string & {})
  /** What this contributor did, in the organizer's words. */
  roleDescription?: string
  /** Relative share of the work. Only meaningful compared with the other contributors of the same activity; weights need not add up to any total. Omit when contributions are not being weighed. */
  weight?: number
}

const hashActivityContributor = 'activityContributor'

export function isActivityContributor<V>(v: V) {
  return is$typed(v, id, hashActivityContributor)
}

export function validateActivityContributor<V>(v: V) {
  return validate<ActivityContributor & V>(v, id, hashActivityContributor)
}

export interface ObsidianFileView {
  $type?: 'com.para.community.defs#obsidianFileView'
  path: string
  content: string
}

const hashObsidianFileView = 'obsidianFileView'

export function isObsidianFileView<V>(v: V) {
  return is$typed(v, id, hashObsidianFileView)
}

export function validateObsidianFileView<V>(v: V) {
  return validate<ObsidianFileView & V>(v, id, hashObsidianFileView)
}
