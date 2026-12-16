import { ConnectError, type ConnectRouter } from '@connectrpc/connect'
import type { IdResolver } from '@atproto/identity'
import { dataplaneLogger } from '../../../logger.js'
import { Service } from '../../../proto/bsky_connect.js'
import type { Database } from '../db/index.js'
import activitySubscription from './activity-subscription.js'
import { atmosphere } from './atmosphere.js'
import blocks from './blocks.js'
import bookmarks from './bookmarks.js'
import briefingPack from './briefing-pack.js'
import cabildeo from './cabildeo.js'
import civicTree from './civic-tree.js'
import collabs from './collabs.js'
import collections from './collections.js'
import communityActivities from './community-activities.js'
import communityCivicTree from './community-civic-tree.js'
import community from './community.js'
import conclusion from './conclusion.js'
import discourse from './discourse.js'
import drafts from './drafts.js'
import feedGens from './feed-gens.js'
import feeds from './feeds.js'
import followThrough from './follow-through.js'
import follows from './follows.js'
import highlight from './highlight.js'
import identity from './identity.js'
import interactions from './interactions.js'
import labels from './labels.js'
import likes from './likes.js'
import lists from './lists.js'
import moderation from './moderation.js'
import mutes from './mutes.js'
import notifs from './notifs.js'
import paraSuggestions from './para-suggestions.js'
import personalCivicTree from './personal-civic-tree.js'
import postSubscription from './post-subscription.js'
import profile from './profile.js'
import quotes from './quotes.js'
import qvlAudit from './qvl-audit.js'
import qvlSimulation from './qvl-simulation.js'
import qvlVoting from './qvl-voting.js'
import raq from './raq.js'
import records from './records.js'
import relationships from './relationships.js'
import reposts from './reposts.js'
import search from './search.js'
import sitemap from './sitemap.js'
import starterPacks from './starter-packs.js'
import suggestions from './suggestions.js'
import sync from './sync.js'
import threads from './threads.js'

/**
 * Connect turns any non-ConnectError thrown by a handler into a bare
 * "internal error" and logs nothing, so a failing query leaves no trace.
 * Log those before they are rethrown. ConnectErrors are deliberate responses
 * (not found, permission denied) and pass through silently.
 */
const logUnexpectedErrors = <T extends Record<string, unknown>>(impl: T): T =>
  Object.fromEntries(
    Object.entries(impl).map(([method, handler]) => [
      method,
      typeof handler === 'function'
        ? async (...args: unknown[]) => {
            try {
              return await handler(...args)
            } catch (err) {
              if (!(err instanceof ConnectError)) {
                dataplaneLogger.error(
                  { err, method },
                  'dataplane handler failed',
                )
              }
              throw err
            }
          }
        : handler,
    ]),
  ) as T

export default (db: Database, idResolver: IdResolver) =>
  (router: ConnectRouter) => {
    router.service(
      Service,
      logUnexpectedErrors({
        ...activitySubscription(db),
        ...atmosphere(db),
        ...blocks(db),
        ...bookmarks(db),
        ...briefingPack(db),
        ...cabildeo(db),
        ...collections(db),
        ...community(db),
        ...communityActivities(db),
        ...conclusion(db),
        ...collabs(db),
        ...followThrough(db),
        ...civicTree(db),
        ...communityCivicTree(db),
        ...discourse(db),
        ...qvlAudit(db),
        ...qvlSimulation(db),
        ...qvlVoting(db),
        ...raq(db),
        ...drafts(db),
        ...feedGens(db),
        ...feeds(db),
        ...follows(db),
        ...identity(db, idResolver),
        ...interactions(db),
        ...labels(db),
        ...highlight(db),
        ...likes(db),
        ...lists(db),
        ...moderation(db),
        ...mutes(db),
        ...notifs(db),
        ...paraSuggestions(db),
        ...personalCivicTree(db),
        ...postSubscription(db),
        ...profile(db),
        ...quotes(db),
        ...records(db),
        ...relationships(db),
        ...reposts(db),
        ...search(db),
        ...sitemap(),
        ...suggestions(db),
        ...sync(db),
        ...threads(db),
        ...starterPacks(db),

        async ping() {
          return {}
        },
      }),
    )
  }
