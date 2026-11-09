import { type Selectable, sql } from 'kysely'
import {
  DAY,
  HOUR,
  ballotWriteRefusal,
  repostWriteRefusal,
  verifyCabildeoDelegation,
  verifyPublicBallotProof,
} from '@atproto/common'
import { type IdResolver, getPds } from '@atproto/identity'
import { xrpc, xrpcSafe } from '@atproto/lex-client'
import { type Cid, isLexMap, parseCid } from '@atproto/lex-data'
import { lexStringify } from '@atproto/lex-json'
import { l } from '@atproto/lex-schema'
import {
  type VerifiedRepo,
  WriteOpAction,
  getAndParseRecord,
  readCarWithRoot,
  verifyRepo,
} from '@atproto/repo'
import { AtUri, type DidString } from '@atproto/syntax'
import type { ParaCacheService } from '../../../cache/para-cache.js'
import { com } from '../../../lexicons.js'
import { subLogger } from '../../../logger.js'
import { retryXrpc } from '../../../util/retry.js'
import type { BackgroundQueue } from '../background.js'
import { communityHostCheck, signingKeyResolver } from '../community-chain.js'
import type { Database } from '../db/index.js'
import type { Actor } from '../db/tables/actor.js'
import * as Block from './plugins/block.js'
import * as CabildeoDelegation from './plugins/cabildeo-delegation.js'
import * as CabildeoPosition from './plugins/cabildeo-position.js'
import * as CabildeoVote from './plugins/cabildeo-vote.js'
import * as Cabildeo from './plugins/cabildeo.js'
import * as ChatDeclaration from './plugins/chat-declaration.js'
import * as FeedGenerator from './plugins/feed-generator.js'
import * as Follow from './plugins/follow.js'
import * as GermDeclaration from './plugins/germ-declaration.js'
import * as Highlight from './plugins/highlight.js'
import * as Labeler from './plugins/labeler.js'
import * as Like from './plugins/like.js'
import * as ListBlock from './plugins/list-block.js'
import * as ListItem from './plugins/list-item.js'
import * as List from './plugins/list.js'
import * as NotifDeclaration from './plugins/notif-declaration.js'
import * as OpenQuestionVote from './plugins/open-question-vote.js'
import * as OpenQuestion from './plugins/open-question.js'
import * as ParaCommunityAccountProfile from './plugins/para-community-account-profile.js'
import * as ParaCommunityActivity from './plugins/para-community-activity.js'
import * as ParaCommunityAuthorityEvent from './plugins/para-community-authority-event.js'
import * as ParaCommunityBoard from './plugins/para-community-board.js'
import * as ParaCommunityBriefingPack from './plugins/para-community-briefing-pack.js'
import * as ParaCommunityChainEvent from './plugins/para-community-chain-event.js'
import * as ParaCommunityGovernance from './plugins/para-community-governance.js'
import * as ParaCommunityMembership from './plugins/para-community-membership.js'
import * as ParaCommunityRelation from './plugins/para-community-relation.js'
import * as ParaCommunityRoleAcceptance from './plugins/para-community-role-acceptance.js'
import * as ParaCommunityRoleOffer from './plugins/para-community-role-offer.js'
import * as ParaCommunitySharedContentAction from './plugins/para-community-shared-content-action.js'
import * as ParaCommunitySharedContent from './plugins/para-community-shared-content.js'
import * as ParaConclusion from './plugins/para-conclusion.js'
import * as ParaDeliberationVote from './plugins/para-deliberation-vote.js'
import * as ParaFollowThrough from './plugins/para-follow-through.js'
import * as ParaPostMeta from './plugins/para-post-meta.js'
import * as ParaPost from './plugins/para-post.js'
import * as ParaQvlCivicTreeVote from './plugins/para-qvl-civic-tree-vote.js'
import * as ParaQvlCivicTree from './plugins/para-qvl-civic-tree.js'
import * as ParaQvlDelegation from './plugins/para-qvl-delegation.js'
import * as ParaQvlIntensity from './plugins/para-qvl-intensity.js'
import * as ParaQvlVote from './plugins/para-qvl-vote.js'
import * as ParaStatus from './plugins/para-status.js'
import * as Postgate from './plugins/post-gate.js'
import * as Post from './plugins/post.js'
import * as ProfileLink from './plugins/profile-link.js'
import * as Profile from './plugins/profile.js'
import * as RaqAssessment from './plugins/raq-assessment.js'
import * as RaqAxisVote from './plugins/raq-axis-vote.js'
import * as RaqProposalAnswer from './plugins/raq-proposal-answer.js'
import * as RaqProposalVote from './plugins/raq-proposal-vote.js'
import * as RaqProposal from './plugins/raq-proposal.js'
import * as ReferenceListOptOut from './plugins/reference-list-opt-out.js'
import * as Repost from './plugins/repost.js'
import * as StarterPack from './plugins/starter-pack.js'
import * as Status from './plugins/status.js'
import * as Threadgate from './plugins/thread-gate.js'
import * as Verification from './plugins/verification.js'

export class IndexingService {
  records: {
    post: Post.PluginType
    threadGate: Threadgate.PluginType
    postGate: Postgate.PluginType
    like: Like.PluginType
    repost: Repost.PluginType
    follow: Follow.PluginType
    profile: Profile.PluginType
    list: List.PluginType
    listItem: ListItem.PluginType
    referenceListOptOut: ReferenceListOptOut.PluginType
    listBlock: ListBlock.PluginType
    block: Block.PluginType
    feedGenerator: FeedGenerator.PluginType
    starterPack: StarterPack.PluginType
    labeler: Labeler.PluginType
    notifDeclaration: NotifDeclaration.PluginType
    chatDeclaration: ChatDeclaration.PluginType
    germDeclaration: GermDeclaration.PluginType
    profileLink: ProfileLink.PluginType
    verification: Verification.PluginType
    status: Status.PluginType
    openQuestion: OpenQuestion.PluginType
    openQuestionVote: OpenQuestionVote.PluginType
    paraPost: ParaPost.PluginType
    paraCommunityBoard: ParaCommunityBoard.PluginType
    paraCommunityAuthorityEvent: ParaCommunityAuthorityEvent.PluginType
    paraCommunityRoleOffer: ParaCommunityRoleOffer.PluginType
    paraCommunityRoleAcceptance: ParaCommunityRoleAcceptance.PluginType
    paraCommunityAccountProfile: ParaCommunityAccountProfile.PluginType
    paraCommunityChainEvent: ParaCommunityChainEvent.PluginType
    paraCommunityBriefingPack: ParaCommunityBriefingPack.PluginType
    paraCommunityGovernance: ParaCommunityGovernance.PluginType
    paraCommunityMembership: ParaCommunityMembership.PluginType
    paraCommunityRelation: ParaCommunityRelation.PluginType
    paraCommunitySocialActivity: ParaCommunityActivity.ActivityPluginType
    paraCommunityEconomicActivity: ParaCommunityActivity.ActivityPluginType
    paraCommunityLedgerEntry: ParaCommunityActivity.LedgerEntryPluginType
    paraCommunityWikiPage: ParaCommunityActivity.WikiPagePluginType
    paraConclusion: ParaConclusion.ConclusionPluginType
    paraFollowThrough: ParaFollowThrough.FollowThroughPluginType
    paraFollowThroughUpdate: ParaFollowThrough.FollowThroughUpdatePluginType
    paraCommunitySharedContent: ParaCommunitySharedContent.PluginType
    paraCommunitySharedContentAction: ParaCommunitySharedContentAction.PluginType
    paraPostMeta: ParaPostMeta.PluginType
    paraQvlCivicTree: ParaQvlCivicTree.PluginType
    paraQvlCivicTreeVote: ParaQvlCivicTreeVote.PluginType
    paraQvlDelegation: ParaQvlDelegation.PluginType
    paraQvlIntensity: ParaQvlIntensity.PluginType
    paraQvlVote: ParaQvlVote.PluginType
    paraDeliberationVote: ParaDeliberationVote.PluginType
    paraStatus: ParaStatus.PluginType
    cabildeo: Cabildeo.PluginType
    cabildeoPosition: CabildeoPosition.PluginType
    cabildeoDelegation: CabildeoDelegation.PluginType
    cabildeoVote: CabildeoVote.PluginType
    highlight: Highlight.PluginType
    raqAssessment: RaqAssessment.PluginType
    raqAxisVote: RaqAxisVote.PluginType
    raqProposal: RaqProposal.PluginType
    raqProposalVote: RaqProposalVote.PluginType
    raqProposalAnswer: RaqProposalAnswer.PluginType
  }

  constructor(
    public db: Database,
    public idResolver: IdResolver,
    public background: BackgroundQueue,
    public paraCache?: ParaCacheService,
  ) {
    this.records = {
      post: Post.makePlugin(this.db, this.background),
      threadGate: Threadgate.makePlugin(this.db, this.background),
      postGate: Postgate.makePlugin(this.db, this.background),
      like: Like.makePlugin(this.db, this.background),
      repost: Repost.makePlugin(this.db, this.background),
      follow: Follow.makePlugin(this.db, this.background),
      profile: Profile.makePlugin(this.db, this.background),
      list: List.makePlugin(this.db, this.background),
      listItem: ListItem.makePlugin(this.db, this.background),
      referenceListOptOut: ReferenceListOptOut.makePlugin(
        this.db,
        this.background,
      ),
      listBlock: ListBlock.makePlugin(this.db, this.background),
      block: Block.makePlugin(this.db, this.background),
      feedGenerator: FeedGenerator.makePlugin(this.db, this.background),
      starterPack: StarterPack.makePlugin(this.db, this.background),
      labeler: Labeler.makePlugin(this.db, this.background),
      notifDeclaration: NotifDeclaration.makePlugin(this.db, this.background),
      chatDeclaration: ChatDeclaration.makePlugin(this.db, this.background),
      germDeclaration: GermDeclaration.makePlugin(this.db, this.background),
      profileLink: ProfileLink.makePlugin(this.db, this.background),
      verification: Verification.makePlugin(this.db, this.background),
      status: Status.makePlugin(this.db, this.background),
      openQuestion: OpenQuestion.makePlugin(this.db, this.background),
      openQuestionVote: OpenQuestionVote.makePlugin(this.db, this.background),
      paraPost: ParaPost.makePlugin(this.db, this.background),
      paraCommunityBoard: ParaCommunityBoard.makePlugin(
        this.db,
        this.background,
      ),
      paraCommunityAuthorityEvent: ParaCommunityAuthorityEvent.makePlugin(
        this.db,
        this.background,
      ),
      paraCommunityRoleOffer: ParaCommunityRoleOffer.makePlugin(
        this.db,
        this.background,
      ),
      paraCommunityRoleAcceptance: ParaCommunityRoleAcceptance.makePlugin(
        this.db,
        this.background,
      ),
      paraCommunityAccountProfile: ParaCommunityAccountProfile.makePlugin(
        this.db,
        this.background,
      ),
      paraCommunityChainEvent: ParaCommunityChainEvent.makePlugin(
        this.db,
        this.background,
        {
          signingKey: signingKeyResolver(this.idResolver),
          isCommunityHost: communityHostCheck(this.idResolver),
        },
      ),
      paraCommunityBriefingPack: ParaCommunityBriefingPack.makePlugin(
        this.db,
        this.background,
      ),
      paraCommunityGovernance: ParaCommunityGovernance.makePlugin(
        this.db,
        this.background,
      ),
      paraCommunityMembership: ParaCommunityMembership.makePlugin(
        this.db,
        this.background,
        this.paraCache,
      ),
      paraCommunityRelation: ParaCommunityRelation.makePlugin(
        this.db,
        this.background,
      ),
      paraCommunitySocialActivity:
        ParaCommunityActivity.makeSocialActivityPlugin(
          this.db,
          this.background,
        ),
      paraCommunityEconomicActivity:
        ParaCommunityActivity.makeEconomicActivityPlugin(
          this.db,
          this.background,
        ),
      paraCommunityLedgerEntry: ParaCommunityActivity.makeLedgerEntryPlugin(
        this.db,
        this.background,
      ),
      paraCommunityWikiPage: ParaCommunityActivity.makeWikiPagePlugin(
        this.db,
        this.background,
      ),
      paraConclusion: ParaConclusion.makePlugin(this.db, this.background),
      paraFollowThrough: ParaFollowThrough.makeItemPlugin(
        this.db,
        this.background,
      ),
      paraFollowThroughUpdate: ParaFollowThrough.makeUpdatePlugin(
        this.db,
        this.background,
      ),
      paraCommunitySharedContent: ParaCommunitySharedContent.makePlugin(
        this.db,
        this.background,
      ),
      paraCommunitySharedContentAction:
        ParaCommunitySharedContentAction.makePlugin(this.db, this.background),
      paraPostMeta: ParaPostMeta.makePlugin(
        this.db,
        this.background,
        this.paraCache,
      ),
      paraQvlCivicTree: ParaQvlCivicTree.makePlugin(this.db, this.background),
      paraQvlCivicTreeVote: ParaQvlCivicTreeVote.makePlugin(
        this.db,
        this.background,
      ),
      paraQvlDelegation: ParaQvlDelegation.makePlugin(this.db, this.background),
      paraQvlIntensity: ParaQvlIntensity.makePlugin(this.db, this.background),
      paraQvlVote: ParaQvlVote.makePlugin(this.db, this.background),
      paraDeliberationVote: ParaDeliberationVote.makePlugin(
        this.db,
        this.background,
      ),
      paraStatus: ParaStatus.makePlugin(this.db, this.background),
      cabildeo: Cabildeo.makePlugin(this.db, this.background),
      cabildeoPosition: CabildeoPosition.makePlugin(this.db, this.background),
      cabildeoDelegation: CabildeoDelegation.makePlugin(
        this.db,
        this.background,
      ),
      cabildeoVote: CabildeoVote.makePlugin(
        this.db,
        this.background,
        this.paraCache,
      ),
      highlight: Highlight.makePlugin(this.db, this.background),
      raqAssessment: RaqAssessment.makePlugin(this.db, this.background),
      raqAxisVote: RaqAxisVote.makePlugin(this.db, this.background),
      raqProposal: RaqProposal.makePlugin(this.db, this.background),
      raqProposalVote: RaqProposalVote.makePlugin(this.db, this.background),
      raqProposalAnswer: RaqProposalAnswer.makePlugin(this.db, this.background),
    }
  }

  transact(txn: Database) {
    txn.assertTransaction()
    return new IndexingService(
      txn,
      this.idResolver,
      this.background,
      this.paraCache,
    )
  }

  async indexRecord(
    uri: AtUri,
    cid: Cid,
    obj: unknown,
    action: WriteOpAction.Create | WriteOpAction.Update,
    timestamp: string,
    opts?: { disableNotifs?: boolean; disableLabels?: boolean },
  ) {
    // @NOTE the PARA ballot policy applies to any origin, not just repos this
    // network hosts: a ballot written by some other PDS must not be aggregated
    // into a queryable who-voted-what table here either. Deletes still index, so
    // an author removing an old ballot removes it from us too.
    const ballotRefusal = ballotWriteRefusal(uri.collection, obj)
    if (ballotRefusal) {
      subLogger.debug(
        { uri: uri.toString(), reason: ballotRefusal },
        'skipping indexing of refused ballot record',
      )
      return
    }
    const repostRefusal = repostWriteRefusal(uri.collection)
    if (repostRefusal) {
      subLogger.debug(
        { uri: uri.toString(), reason: repostRefusal },
        'skipping indexing of refused repost record',
      )
      return
    }
    this.db.assertNotTransaction()
    if (
      uri.collection === 'com.para.civic.vote' &&
      !(await verifyPublicBallotProof(uri.host, obj))
    ) {
      return
    }
    if (
      uri.collection === 'com.para.civic.delegation' &&
      !(await verifyCabildeoDelegation(uri.host, obj))
    ) {
      return
    }
    return this.db.transaction(async (txn) => {
      const indexingTx = this.transact(txn)
      const indexer = indexingTx.findIndexerForCollection(uri.collection)
      if (!indexer) {
        if (!isLexMap(obj) || obj.$type !== uri.collection) {
          throw new TypeError('Record type must match its collection')
        }
        // @NOTE Keep third-party records without applying collection-specific validation.
        // External view builders validate them before interpreting their fields.
        const record = {
          cid: cid.toString(),
          json: lexStringify(obj),
          indexedAt: timestamp,
        }
        await txn.db
          .insertInto('record')
          .values({ uri: uri.toString(), did: uri.host, ...record })
          .onConflict((oc) => oc.column('uri').doUpdateSet(record))
          .execute()
        return
      }
      if (action === WriteOpAction.Create) {
        await indexer.insertRecord(uri, cid, obj, timestamp, opts)
      } else {
        await indexer.updateRecord(uri, cid, obj, timestamp)
      }
    })
  }

  async deleteRecord(uri: AtUri, cascading = false) {
    this.db.assertNotTransaction()
    await this.db.transaction(async (txn) => {
      const indexingTx = this.transact(txn)
      const indexer = indexingTx.findIndexerForCollection(uri.collection)
      if (!indexer) {
        await txn.db
          .deleteFrom('record')
          .where('uri', '=', uri.toString())
          .execute()
        return
      }
      await indexer.deleteRecord(uri, cascading)
    })
  }

  async indexHandle(did: string, timestamp: string, force = false) {
    this.db.assertNotTransaction()
    const actor = await this.db.db
      .selectFrom('actor')
      .where('did', '=', did)
      .selectAll()
      .executeTakeFirst()
    if (!force && !needsHandleReindex(actor, timestamp)) {
      return
    }
    const atpData = await this.idResolver.did.resolveAtprotoData(did, true)
    const handleToDid = await this.idResolver.handle.resolve(atpData.handle)

    const handle: string | null =
      did === handleToDid ? atpData.handle.toLowerCase() : null

    const actorWithHandle =
      handle !== null
        ? await this.db.db
            .selectFrom('actor')
            .where('handle', '=', handle)
            .selectAll()
            .executeTakeFirst()
        : null

    // handle contention
    if (handle && actorWithHandle && did !== actorWithHandle.did) {
      await this.db.db
        .updateTable('actor')
        .where('actor.did', '=', actorWithHandle.did)
        .set({ handle: null })
        .execute()
    }

    const actorInfo = { handle, indexedAt: timestamp }
    await this.db.db
      .insertInto('actor')
      .values({ did, ...actorInfo })
      .onConflict((oc) => oc.column('did').doUpdateSet(actorInfo))
      .returning('did')
      .executeTakeFirst()
  }

  async indexRepo(did: DidString, commit?: string) {
    this.db.assertNotTransaction()
    const now = new Date().toISOString()
    const { pds, signingKey } = await this.idResolver.did.resolveAtprotoData(
      did,
      true,
    )

    const { body: car } = await retryXrpc(() => {
      return xrpc(pds, com.atproto.sync.getRepo, { params: { did } })
    })
    const { root, blocks } = await readCarWithRoot(car)
    const verifiedRepo = await verifyRepo(blocks, root, did, signingKey)

    const currRecords = await this.getCurrentRecords(did)
    const repoRecords = formatCheckout(did, verifiedRepo)
    const diff = findDiffFromCheckout(currRecords, repoRecords)

    await Promise.all(
      diff.map(async (op) => {
        const { uri, cid } = op
        try {
          if (op.op === 'delete') {
            await this.deleteRecord(uri)
          } else {
            const parsed = await getAndParseRecord(blocks, cid)
            await this.indexRecord(
              uri,
              cid,
              parsed.record,
              op.op === 'create' ? WriteOpAction.Create : WriteOpAction.Update,
              now,
            )
          }
        } catch (err) {
          if (err instanceof l.LexValidationError) {
            subLogger.warn(
              { did, commit, uri: uri.toString(), cid: cid.toString() },
              'skipping indexing of invalid record',
            )
          } else {
            subLogger.error(
              { err, did, commit, uri: uri.toString(), cid: cid.toString() },
              'skipping indexing due to error processing record',
            )
          }
        }
      }),
    )
  }

  async getCurrentRecords(did: string) {
    const res = await this.db.db
      .selectFrom('record')
      .where('did', '=', did)
      .select(['uri', 'cid'])
      .execute()
    return res.reduce(
      (acc, cur) => {
        acc[cur.uri] = {
          uri: new AtUri(cur.uri),
          cid: parseCid(cur.cid),
        }
        return acc
      },
      {} as Record<string, { uri: AtUri; cid: Cid }>,
    )
  }

  async setCommitLastSeen(did: string, commit: Cid, rev: string) {
    const { ref } = this.db.db.dynamic
    await this.db.db
      .insertInto('actor_sync')
      .values({
        did,
        commitCid: commit.toString(),
        repoRev: rev ?? null,
      })
      .onConflict((oc) => {
        const excluded = (col: string) => ref(`excluded.${col}`)
        return oc.column('did').doUpdateSet({
          commitCid: sql`${excluded('commitCid')}`,
          repoRev: sql`${excluded('repoRev')}`,
        })
      })
      .execute()
  }

  findIndexerForCollection(collection: string) {
    for (const indexer of Object.values(this.records)) {
      if (indexer.collection === collection) {
        return indexer
      }
    }
  }

  async updateActorStatus(
    did: DidString,
    active: boolean,
    status: string = '',
  ) {
    let upstreamStatus: string | null
    if (active) {
      upstreamStatus = null
    } else if (['deactivated', 'suspended', 'takendown'].includes(status)) {
      upstreamStatus = status
    } else {
      throw new Error(`Unrecognized account status: ${status}`)
    }
    await this.db.db
      .updateTable('actor')
      .set({ upstreamStatus })
      .where('did', '=', did)
      .execute()
  }

  async deleteActor(did: DidString) {
    this.db.assertNotTransaction()
    const actorIsHosted = await this.getActorIsHosted(did)
    if (actorIsHosted === false) {
      await this.db.db.deleteFrom('actor').where('did', '=', did).execute()
      await this.unindexActor(did)
      await this.db.db
        .deleteFrom('notification')
        .where('did', '=', did)
        .execute()
    }
  }

  private async getActorIsHosted(did: DidString): Promise<boolean> {
    const doc = await this.idResolver.did.resolve(did, true)
    const pds = doc && getPds(doc)
    if (!pds) return false

    return retryXrpc(async () => {
      const res = await xrpcSafe(pds, com.atproto.sync.getLatestCommit, {
        params: { did },
      })
      if (res.success) return true
      if (res.error === 'RepoNotFound') return false
      throw res.reason // let retryXrpc() handle retries for transient errors
    })
  }

  async unindexActor(did: DidString) {
    this.db.assertNotTransaction()
    // per-record-type indexes
    await this.db.db.deleteFrom('profile').where('creator', '=', did).execute()
    await this.db.db.deleteFrom('follow').where('creator', '=', did).execute()
    await this.db.db.deleteFrom('repost').where('creator', '=', did).execute()
    await this.db.db.deleteFrom('like').where('creator', '=', did).execute()
    await this.db.db
      .deleteFrom('feed_generator')
      .where('creator', '=', did)
      .execute()
    await this.db.db.deleteFrom('labeler').where('creator', '=', did).execute()
    // lists
    await this.db.db
      .deleteFrom('list_item')
      .where('creator', '=', did)
      .execute()
    await this.db.db
      .deleteFrom('reference_list_opt_out')
      .where('creator', '=', did)
      .execute()
    await this.db.db.deleteFrom('list').where('creator', '=', did).execute()
    // blocks
    await this.db.db
      .deleteFrom('actor_block')
      .where('creator', '=', did)
      .execute()
    await this.db.db
      .deleteFrom('list_block')
      .where('creator', '=', did)
      .execute()
    // posts
    const postByUser = (qb) =>
      qb
        .selectFrom('post')
        .where('post.creator', '=', did)
        .select('post.uri as uri')
    await this.db.db
      .deleteFrom('post_embed_image')
      .where('post_embed_image.postUri', 'in', postByUser)
      .execute()
    await this.db.db
      .deleteFrom('post_embed_external')
      .where('post_embed_external.postUri', 'in', postByUser)
      .execute()
    await this.db.db
      .deleteFrom('post_embed_record')
      .where('post_embed_record.postUri', 'in', postByUser)
      .execute()
    await this.db.db.deleteFrom('post').where('creator', '=', did).execute()
    await this.db.db
      .deleteFrom('thread_gate')
      .where('creator', '=', did)
      .execute()
    await this.db.db
      .deleteFrom('post_gate')
      .where('creator', '=', did)
      .execute()
    // notifications
    await this.db.db
      .deleteFrom('notification')
      .where('notification.author', '=', did)
      .execute()
    // generic record indexes
    await this.db.db
      .deleteFrom('duplicate_record')
      .where('duplicate_record.duplicateOf', 'in', (qb) =>
        qb
          .selectFrom('record')
          .where('record.did', '=', did)
          .select('record.uri as uri'),
      )
      .execute()
    await this.db.db
      .deleteFrom('para_community_membership')
      .where('creator', '=', did)
      .execute()
    await this.db.db
      .deleteFrom('para_community_relation')
      .where('creator', '=', did)
      .execute()
    await this.db.db
      .deleteFrom('para_community_shared_content_action')
      .where('creator', '=', did)
      .execute()
    await this.db.db
      .deleteFrom('para_community_shared_content')
      .where('creator', '=', did)
      .execute()
    await this.db.db
      .deleteFrom('para_community_board')
      .where('creator', '=', did)
      .execute()
    await this.db.db
      .deleteFrom('para_post')
      .where('creator', '=', did)
      .execute()
    await this.db.db
      .deleteFrom('para_post_meta')
      .where('creator', '=', did)
      .execute()
    await this.db.db.deleteFrom('para_status').where('did', '=', did).execute()
    await this.db.db
      .deleteFrom('para_profile_stats')
      .where('did', '=', did)
      .execute()
    await this.db.db
      .deleteFrom('cabildeo_cabildeo')
      .where('creator', '=', did)
      .execute()
    await this.db.db
      .deleteFrom('cabildeo_position')
      .where('creator', '=', did)
      .execute()
    await this.db.db
      .deleteFrom('cabildeo_delegation')
      .where('creator', '=', did)
      .execute()
    await this.db.db
      .deleteFrom('cabildeo_vote')
      .where('creator', '=', did)
      .execute()
    await this.db.db
      .deleteFrom('highlight_annotation')
      .where('creator', '=', did)
      .execute()
    await this.db.db
      .deleteFrom('para_qvld_civicTree_vote')
      .where('creator', '=', did)
      .execute()
    await this.db.db
      .deleteFrom('para_qvld_civicTree_statement')
      .where('creator', '=', did)
      .execute()
    await this.db.db
      .deleteFrom('para_deliberation_vote')
      .where('creator', '=', did)
      .execute()
    await this.db.db
      .deleteFrom('para_deliberation_statement')
      .where('creator', '=', did)
      .execute()
    await this.db.db
      .deleteFrom('para_qvld_vote')
      .where('creator', '=', did)
      .execute()
    await this.db.db
      .deleteFrom('para_qvld_intensity')
      .where('creator', '=', did)
      .execute()
    await this.db.db
      .deleteFrom('para_qvld_delegation')
      .where('creator', '=', did)
      .execute()
    await this.db.db
      .deleteFrom('raq_assessment')
      .where('creator', '=', did)
      .execute()
    await this.db.db
      .deleteFrom('raq_axis_vote')
      .where('creator', '=', did)
      .execute()
    await this.db.db
      .deleteFrom('raq_proposal')
      .where('creator', '=', did)
      .execute()
    await this.db.db
      .deleteFrom('raq_proposal_vote')
      .where('creator', '=', did)
      .execute()
    await this.db.db
      .deleteFrom('raq_proposal_answer')
      .where('creator', '=', did)
      .execute()
    await this.db.db.deleteFrom('record').where('did', '=', did).execute()
  }
}

type UriAndCid = {
  uri: AtUri
  cid: Cid
}

type IndexOp =
  | ({
      op: 'create' | 'update'
    } & UriAndCid)
  | ({ op: 'delete' } & UriAndCid)

const findDiffFromCheckout = (
  curr: Record<string, UriAndCid>,
  checkout: Record<string, UriAndCid>,
): IndexOp[] => {
  const ops: IndexOp[] = []
  for (const uri of Object.keys(checkout)) {
    const record = checkout[uri]
    if (!curr[uri]) {
      ops.push({ op: 'create', ...record })
    } else {
      if (curr[uri].cid.equals(record.cid)) {
        // no-op
        continue
      }
      ops.push({ op: 'update', ...record })
    }
  }
  for (const uri of Object.keys(curr)) {
    const record = curr[uri]
    if (!checkout[uri]) {
      ops.push({ op: 'delete', ...record })
    }
  }
  return ops
}

const formatCheckout = (
  did: string,
  verifiedRepo: VerifiedRepo,
): Record<string, UriAndCid> => {
  const records: Record<string, UriAndCid> = {}
  for (const create of verifiedRepo.creates) {
    const uri = AtUri.make(did, create.collection, create.rkey)
    records[uri.toString()] = {
      uri,
      cid: create.cid,
    }
  }
  return records
}

const needsHandleReindex = (
  actor: Selectable<Actor> | undefined,
  timestamp: string,
) => {
  if (!actor) return true
  const timeDiff =
    new Date(timestamp).getTime() - new Date(actor.indexedAt).getTime()
  // revalidate daily
  if (timeDiff > DAY) return true
  // revalidate more aggressively for invalidated handles
  if (actor.handle === null && timeDiff > HOUR) return true
  return false
}
