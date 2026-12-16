import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type SeedClient, TestNetwork, usersSeed } from '@atproto/dev-env'
import type { DidString } from '@atproto/syntax'

const maybeDescribe = process.env.DB_POSTGRES_URL ? describe : describe.skip

type Profile = { did: string }
type CollabView = {
  collaborators: Profile[]
  pendingCount?: number
  viewer?: { state: string; acceptance?: string }
}
type PostView = { uri: string; cid: string; collab?: CollabView }

// Collab posts (PARA docs/collab-posts-spec.md): the author invites, the
// invitee accepts in their own repo, and only the pair together makes a
// collaborator, checked again for blocks whenever the post is read.
maybeDescribe('collab posts (AppView)', () => {
  let network: TestNetwork
  let sc: SeedClient
  let alice: DidString // author
  let bob: DidString // follows alice, so invitable by default
  let carol: DidString // follows only bob
  let dan: DidString // follows nobody, accepts invites from all
  let post: { uri: string; cid: string }
  let bobAcceptance: string

  const rkeyOf = (uri: string) => uri.split('/').pop() as string

  const put = async (
    by: DidString,
    collection: string,
    rkey: string,
    record: Record<string, unknown>,
  ) => {
    const { data } = await sc.agent.com.atproto.repo.putRecord(
      { repo: by, collection, rkey, record: { $type: collection, ...record } },
      { encoding: 'application/json', headers: sc.getHeaders(by) },
    )
    return data
  }

  const create = async (
    by: DidString,
    collection: string,
    record: Record<string, unknown>,
  ) => {
    const { data } = await sc.agent.com.atproto.repo.createRecord(
      { repo: by, collection, record: { $type: collection, ...record } },
      { encoding: 'application/json', headers: sc.getHeaders(by) },
    )
    return data
  }

  const remove = async (by: DidString, uri: string) => {
    const [, , , collection, rkey] = uri.split('/')
    await sc.agent.com.atproto.repo.deleteRecord(
      { repo: by, collection, rkey },
      { encoding: 'application/json', headers: sc.getHeaders(by) },
    )
  }

  const invite = (dids: DidString[]) =>
    put(alice, 'com.para.feed.collab', rkeyOf(post.uri), {
      post: post.uri,
      invitees: dids.map((did) => ({
        did,
        invitedAt: new Date().toISOString(),
      })),
      createdAt: new Date().toISOString(),
    })

  const query = async <T>(
    viewer: DidString,
    nsid: string,
    params: Record<string, string | string[]> = {},
  ): Promise<T> => {
    const url = new URL(`/xrpc/${nsid}`, network.bsky.url)
    for (const [key, value] of Object.entries(params)) {
      for (const v of [value].flat()) url.searchParams.append(key, v)
    }
    const res = await fetch(url, {
      headers: await network.serviceHeaders(viewer, nsid),
    })
    const body = await res.json()
    if (!res.ok) throw new Error(`${nsid}: ${JSON.stringify(body)}`)
    return body as T
  }

  const procedure = async (
    viewer: DidString,
    nsid: string,
    input: Record<string, unknown>,
  ) => {
    const url = new URL(`/xrpc/${nsid}`, network.bsky.url)
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        ...(await network.serviceHeaders(viewer, nsid)),
        'content-type': 'application/json',
      },
      body: JSON.stringify(input),
    })
    if (!res.ok) throw new Error(`${nsid}: ${await res.text()}`)
  }

  const postAs = async (viewer: DidString, uri = post.uri) => {
    const { posts } = await query<{ posts: PostView[] }>(
      viewer,
      'app.bsky.feed.getPosts',
      { uris: [uri] },
    )
    return posts[0]
  }

  const timelineUris = async (viewer: DidString) => {
    const { feed } = await query<{ feed: { post: PostView }[] }>(
      viewer,
      'app.bsky.feed.getTimeline',
    )
    return feed.map((item) => item.post.uri)
  }

  const authorFeedUris = async (viewer: DidString, actor: DidString) => {
    const { feed } = await query<{
      feed: { post: PostView; reason?: unknown }[]
    }>(viewer, 'app.bsky.feed.getAuthorFeed', { actor })
    return feed.map((item) => item.post.uri)
  }

  const notifs = async (viewer: DidString) => {
    const { notifications } = await query<{
      notifications: {
        reason: string
        reasonSubject?: string
        author: Profile
      }[]
    }>(viewer, 'app.bsky.notification.listNotifications')
    return notifications
  }

  const invitesOf = async (viewer: DidString) => {
    const { invites } = await query<{ invites: { post: PostView }[] }>(
      viewer,
      'com.para.feed.getCollabInvites',
    )
    return invites.map((i) => i.post.uri)
  }

  beforeAll(async () => {
    network = await TestNetwork.create({
      dbPostgresSchema: 'para_collab_test',
    })
    sc = network.getSeedClient()
    await usersSeed(sc)
    ;({ alice, bob, carol, dan } = sc.dids)
    await sc.follow(bob, alice)
    await sc.follow(carol, bob)
    await put(dan, 'com.para.feed.collabDeclaration', 'self', {
      allowInvites: 'all',
    })
    const ref = (await sc.post(alice, 'Escrito entre varios')).ref
    post = { uri: ref.uriStr, cid: ref.cidStr }
    await network.processAll()
    // carol neither follows alice nor declared anything: not invitable.
    await invite([bob, carol, dan])
    await network.processAll()
  })

  afterAll(async () => {
    await network.close()
  })

  it('invites only accounts whose settings allow it', async () => {
    const asAlice = await postAs(alice)
    expect(asAlice.collab).toEqual({ collaborators: [], pendingCount: 2 })

    const asBob = await postAs(bob)
    expect(asBob.collab?.viewer).toEqual({ state: 'invited' })
    expect(asBob.collab?.pendingCount).toBeUndefined()

    // carol's invite never became valid, so she sees nothing.
    expect((await postAs(carol)).collab).toBeUndefined()
    expect(await invitesOf(carol)).toEqual([])
    expect(await invitesOf(bob)).toEqual([post.uri])
    expect(await invitesOf(dan)).toEqual([post.uri])

    const bobNotifs = await notifs(bob)
    expect(bobNotifs.filter((n) => n.reason === 'collab-invite')).toMatchObject(
      [{ reasonSubject: post.uri, author: { did: alice } }],
    )
    expect(
      (await notifs(carol)).some((n) => n.reason === 'collab-invite'),
    ).toBe(false)
  })

  it('lists pending invitees only to the author', async () => {
    const forAlice = await query<{
      collaborators: { actor: Profile; state: string }[]
    }>(alice, 'com.para.feed.getPostCollaborators', { post: post.uri })
    expect(forAlice.collaborators.map((c) => [c.actor.did, c.state])).toEqual([
      [bob, 'pending'],
      [dan, 'pending'],
    ])
    const forCarol = await query<{ collaborators: unknown[] }>(
      carol,
      'com.para.feed.getPostCollaborators',
      { post: post.uri },
    )
    expect(forCarol.collaborators).toEqual([])
  })

  it('makes an accepted invitee a collaborator on their feeds', async () => {
    expect(await timelineUris(carol)).not.toContain(post.uri)
    bobAcceptance = (
      await create(bob, 'com.para.feed.collabAcceptance', {
        subject: post,
        createdAt: new Date().toISOString(),
      })
    ).uri
    await network.processAll()

    const asCarol = await postAs(carol)
    expect(asCarol.collab?.collaborators.map((p) => p.did)).toEqual([bob])
    expect(asCarol.collab?.pendingCount).toBeUndefined()
    expect((await postAs(bob)).collab?.viewer).toEqual({
      state: 'accepted',
      acceptance: bobAcceptance,
    })
    expect((await postAs(alice)).collab?.pendingCount).toBe(1)

    // carol follows only bob, and now sees the post, once, with no repost.
    expect(await timelineUris(carol)).toEqual([post.uri])
    const { feed } = await query<{ feed: { reason?: unknown }[] }>(
      carol,
      'app.bsky.feed.getTimeline',
    )
    expect(feed[0].reason).toBeUndefined()
    expect(await authorFeedUris(carol, bob)).toContain(post.uri)
    expect(await invitesOf(bob)).toEqual([])

    expect(
      (await notifs(alice)).filter((n) => n.reason === 'collab-accept'),
    ).toMatchObject([{ reasonSubject: post.uri, author: { did: bob } }])
  })

  it('shows the post once to someone following author and collaborator', async () => {
    await sc.follow(carol, alice)
    await network.processAll()
    expect(
      (await timelineUris(carol)).filter((uri) => uri === post.uri),
    ).toHaveLength(1)
    await sc.unfollow(carol, alice)
    await network.processAll()
  })

  it('keeps a decline private and reversible', async () => {
    await procedure(dan, 'com.para.feed.declineCollabInvite', {
      post: post.uri,
    })
    expect(await invitesOf(dan)).toEqual([])
    expect((await postAs(dan)).collab?.viewer).toEqual({ state: 'declined' })
    // The author still sees an unanswered invitation.
    expect((await postAs(alice)).collab?.pendingCount).toBe(1)

    await procedure(dan, 'com.para.feed.declineCollabInvite', {
      post: post.uri,
      undo: true,
    })
    expect(await invitesOf(dan)).toEqual([post.uri])
  })

  it('ends the collaboration while author and collaborator block each other', async () => {
    await sc.block(alice, bob)
    await network.processAll()
    expect((await postAs(carol)).collab).toBeUndefined()
    expect(await timelineUris(carol)).not.toContain(post.uri)
    expect(await authorFeedUris(carol, bob)).not.toContain(post.uri)
    // The post stays the author's.
    expect(await authorFeedUris(carol, alice)).toContain(post.uri)

    await sc.unblock(alice, bob)
    await network.processAll()
    expect(
      (await postAs(carol)).collab?.collaborators.map((p) => p.did),
    ).toEqual([bob])
    expect(await timelineUris(carol)).toContain(post.uri)
  })

  it('lets the author remove and re-add a collaborator', async () => {
    await invite([dan])
    await network.processAll()
    expect((await postAs(carol)).collab).toBeUndefined()
    expect(await authorFeedUris(carol, bob)).not.toContain(post.uri)
    expect((await postAs(bob)).collab).toBeUndefined()

    // bob's acceptance still names the post, so re-adding restores him.
    await invite([bob, dan])
    await network.processAll()
    expect(
      (await postAs(carol)).collab?.collaborators.map((p) => p.did),
    ).toEqual([bob])
    expect(await authorFeedUris(carol, bob)).toContain(post.uri)
  })

  it('survives an edit of the post itself', async () => {
    await put(alice, 'app.bsky.feed.post', rkeyOf(post.uri), {
      text: 'Escrito entre varios (editado)',
      createdAt: new Date().toISOString(),
    })
    await network.processAll()
    expect(
      (await postAs(carol)).collab?.collaborators.map((p) => p.did),
    ).toEqual([bob])
    expect(await authorFeedUris(carol, bob)).toContain(post.uri)
  })

  it('lets a collaborator leave', async () => {
    await remove(bob, bobAcceptance)
    await network.processAll()
    expect((await postAs(carol)).collab).toBeUndefined()
    expect(await authorFeedUris(carol, bob)).not.toContain(post.uri)
    expect((await postAs(bob)).collab?.viewer).toEqual({ state: 'invited' })
  })

  it('ignores invites on replies and from anyone but the author', async () => {
    const root = (await sc.post(alice, 'raíz')).ref
    const reply = await sc.reply(alice, root, root, 'respuesta')
    await network.processAll()
    await put(alice, 'com.para.feed.collab', reply.ref.uri.rkey, {
      post: reply.ref.uriStr,
      invitees: [{ did: dan, invitedAt: new Date().toISOString() }],
      createdAt: new Date().toISOString(),
    })
    // dan writes an "invite" for alice's root post in his own repo.
    await put(dan, 'com.para.feed.collab', root.uri.rkey, {
      post: root.uriStr,
      invitees: [{ did: dan, invitedAt: new Date().toISOString() }],
      createdAt: new Date().toISOString(),
    })
    await network.processAll()
    expect((await postAs(dan, reply.ref.uriStr)).collab).toBeUndefined()
    expect((await postAs(dan, root.uriStr)).collab).toBeUndefined()
    expect(await invitesOf(dan)).toEqual([post.uri])
  })

  it('drops the collaborators when the post is deleted', async () => {
    await create(dan, 'com.para.feed.collabAcceptance', {
      subject: post,
      createdAt: new Date().toISOString(),
    })
    await network.processAll()
    expect(await authorFeedUris(alice, dan)).toContain(post.uri)
    await remove(alice, post.uri)
    await network.processAll()
    expect(await authorFeedUris(alice, dan)).toEqual([])
    expect(await invitesOf(dan)).toEqual([])
  })
})
