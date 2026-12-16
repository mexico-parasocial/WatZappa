import type { ServiceImpl } from '@connectrpc/connect'
import type { Service } from '../../../proto/bsky_connect.js'
import type { Database } from '../db/index.js'

/*
 * Collab posts. See ../collab.ts for how invites and acceptances are joined.
 * These routes return only invites that passed the invitee's settings; the
 * hydrator applies blocks and decides what each viewer may see.
 */

const CURSOR_SEPARATOR = '::'

export default (db: Database): Partial<ServiceImpl<typeof Service>> => ({
  async getPostCollabs(req) {
    const uris = [...new Set(req.uris)]
    if (!uris.length) {
      return { collabs: req.uris.map(() => ({ collaborators: [] })) }
    }
    const [invites, acceptances, declines] = await Promise.all([
      db.db
        .selectFrom('post_collab_invite')
        .where('postUri', 'in', uris)
        .where('eligible', '=', true)
        .selectAll()
        .orderBy('position', 'asc')
        .execute(),
      db.db
        .selectFrom('post_collab_acceptance')
        .where('postUri', 'in', uris)
        .select(['uri', 'creator', 'postUri', 'indexedAt'])
        .orderBy('indexedAt', 'asc')
        .execute(),
      req.viewerDid
        ? db.db
            .selectFrom('post_collab_decline')
            .where('actorDid', '=', req.viewerDid)
            .where('postUri', 'in', uris)
            .select('postUri')
            .execute()
        : [],
    ])
    // The earliest acceptance per (post, account) is the one that counts.
    const accepted = new Map<string, string>()
    for (const row of acceptances) {
      const key = `${row.postUri} ${row.creator}`
      if (!accepted.has(key)) accepted.set(key, row.uri)
    }
    const declined = new Set(declines.map((row) => row.postUri))
    const byPost = new Map<string, typeof invites>()
    for (const invite of invites) {
      const list = byPost.get(invite.postUri) ?? []
      list.push(invite)
      byPost.set(invite.postUri, list)
    }
    return {
      collabs: req.uris.map((uri) => ({
        viewerDeclined: declined.has(uri),
        collaborators: (byPost.get(uri) ?? []).map((invite) => {
          const acceptanceUri = accepted.get(`${uri} ${invite.subjectDid}`)
          return {
            did: invite.subjectDid,
            position: invite.position,
            accepted: !!acceptanceUri,
            acceptanceUri: acceptanceUri ?? '',
            invitedAt: invite.invitedAt,
          }
        }),
      })),
    }
  },

  async getCollabInvites(req) {
    const limit = Math.min(Math.max(req.limit || 50, 1), 100)
    let builder = db.db
      .selectFrom('post_collab_invite as invite')
      // Only invites to posts that still exist.
      .innerJoin('feed_item', (join) =>
        join
          .onRef('feed_item.uri', '=', 'invite.postUri')
          .on('feed_item.type', '=', 'post'),
      )
      .where('invite.subjectDid', '=', req.actorDid)
      .where('invite.eligible', '=', true)
      .where(({ not, exists, selectFrom }) =>
        not(
          exists(
            selectFrom('post_collab_acceptance')
              .whereRef('post_collab_acceptance.postUri', '=', 'invite.postUri')
              .where('post_collab_acceptance.creator', '=', req.actorDid)
              .select('post_collab_acceptance.uri'),
          ),
        ),
      )
      .where(({ not, exists, selectFrom }) =>
        not(
          exists(
            selectFrom('post_collab_decline')
              .whereRef('post_collab_decline.postUri', '=', 'invite.postUri')
              .where('post_collab_decline.actorDid', '=', req.actorDid)
              .select('post_collab_decline.postUri'),
          ),
        ),
      )
      .select(['invite.postUri', 'invite.invitedAt'])
      .orderBy('invite.invitedAt', 'desc')
      .orderBy('invite.postUri', 'desc')
      .limit(limit + 1)
    if (req.cursor) {
      const [invitedAt, postUri] = req.cursor.split(CURSOR_SEPARATOR)
      if (invitedAt && postUri) {
        builder = builder.where((eb) =>
          eb.or([
            eb('invite.invitedAt', '<', invitedAt),
            eb.and([
              eb('invite.invitedAt', '=', invitedAt),
              eb('invite.postUri', '<', postUri),
            ]),
          ]),
        )
      }
    }
    const rows = await builder.execute()
    const page = rows.slice(0, limit)
    const last = page.at(-1)
    return {
      invites: page.map((row) => ({
        postUri: row.postUri,
        invitedAt: row.invitedAt,
      })),
      cursor:
        rows.length > limit && last
          ? `${last.invitedAt}${CURSOR_SEPARATOR}${last.postUri}`
          : '',
    }
  },

  async setCollabInviteDeclined(req) {
    if (!req.declined) {
      await db.db
        .deleteFrom('post_collab_decline')
        .where('actorDid', '=', req.actorDid)
        .where('postUri', '=', req.postUri)
        .execute()
      return {}
    }
    // Only an existing invitation can be declined, so the table cannot be
    // filled with arbitrary rows.
    const invite = await db.db
      .selectFrom('post_collab_invite')
      .where('postUri', '=', req.postUri)
      .where('subjectDid', '=', req.actorDid)
      .select('postUri')
      .executeTakeFirst()
    if (invite) {
      await db.db
        .insertInto('post_collab_decline')
        .values({
          actorDid: req.actorDid,
          postUri: req.postUri,
          createdAt: new Date().toISOString(),
        })
        .onConflict((oc) => oc.doNothing())
        .execute()
    }
    return {}
  },
})
