// Run after building WatZappa with a sibling PARA checkout. No sockets,
// production accounts or real tokens. Exercise the compiled PDS handlers,
// OAuth scope checks, SQLite migrations and storage with PARA's actual client.
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { mkdtemp, rm } = require('node:fs/promises')
const base = resolve(__dirname, '../packages/pds') + '/'
const load = (s) => import(base + 'dist/' + s + '.js')
async function run(directory, native) {
  const bundle = join(directory, 'para.cjs')
  execFileSync(resolve(__dirname, '../node_modules/.bin/esbuild'), [
    resolve(
      process.argv[2] || resolve(__dirname, '../../PARA'),
      'src/state/queries/personal-space.ts',
    ),
    '--bundle',
    '--platform=node',
    '--outfile=' + bundle,
  ])
  const para = require(bundle)
  const { ActorStore } = await load('actor-store/actor-store')
  const { SimpleSpaceManager } = await load('simplespace/manager')
  const { Secp256k1Keypair, P256Keypair } = await import(
    base + 'node_modules/@atproto/crypto/dist/index.js'
  )
  const { permissionsForSubject } = await load('oauth-space-permissions')
  const did = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa'
  const actorStore = new ActorStore(
    { directory },
    { blobstore: () => ({ [Symbol.asyncDispose]: async () => {} }) },
  )
  await actorStore.create(
    did,
    await Secp256k1Keypair.create({ exportable: true }),
    await P256Keypair.create({ exportable: true }),
  )
  const ctx = {
    actorStore,
    accountManager: { getAccount: async () => ({ did }) },
    authVerifier: { spaceAuthorization: () => {} },
  }
  const metadata = native
    ? require(
        resolve(
          process.argv[2] || resolve(__dirname, '../../PARA'),
          'assets/spaces/native-metadata.json',
        ),
      )
    : {
        client_id: 'https://para.example/client.json',
        scope: 'atproto ' + para.personalTreeScope(did),
      }
  const auth = {
    credentials: {
      did,
      permissions: permissionsForSubject(metadata.scope, did),
    },
  }
  const session = {
    did,
    server: { clientMetadata: metadata },
    getTokenInfo: async () => ({ sub: did, scope: metadata.scope }),
    async fetchHandler(path, init) {
      const url = new URL(path, 'https://pds.example')
      const name = url.pathname.split('atproto.')[1]
      if (name === 'server.describeServer')
        return Response.json({ spacesAlpha: true })
      let handler
      ;(await load('api/com/atproto/' + name.replace('.', '/'))).default(
        {
          add(_, opts) {
            handler = opts.handler
          },
        },
        ctx,
        new SimpleSpaceManager(actorStore),
      )
      const params = Object.fromEntries(url.searchParams)
      if (name === 'simplespace.listMembers') params.limit = 50
      if (name === 'space.listRecords') {
        params.limit = Number(params.limit)
        params.excludeValues = params.excludeValues === 'true'
      }
      const { body } = await handler({
        auth,
        params,
        input: { body: init?.body && JSON.parse(init.body) },
        req: { headers: {} },
        res: { getHeader() {}, appendHeader() {} },
      })

      return Response.json(body)
    },
  }
  const api = para.connectPersonalTree(session, () => did)
  await api.provision()
  const tree = {
    id: 'ideas',
    items: [{ kind: 'note', note: 'check', addedAt: new Date().toISOString() }],
    name: 'Ideas',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
  const saved = await api.backup(tree)

  await assert.rejects(
    api.backup({ ...tree, name: 'Replacement' }),
    /Record already exists/,
  )
  const result = await api.listBackups()
  assert.deepEqual(result.records, [
    { collection: 'com.para.collection.record', rkey: tree.id, cid: saved.cid },
  ])
  assert.deepEqual(await api.restore(result.records[0]), tree)
  assert.throws(
    () =>
      auth.credentials.permissions.assertSpaceRef(
        'at://' + did + '/space/com.para.space.personal/civic-tree',
        { action: 'delete', collection: 'com.para.collection.record' },
      ),
    /Missing required scope/,
  )
  console.log(
    (native ? 'Native' : 'Web') +
      ' personal Space round trip, duplicate protection and delete denial passed',
  )
}
mkdtemp(join(tmpdir(), 'para-store-')).then(async (d) => {
  try {
    await run(join(d, 'web'), false)
    await run(join(d, 'native'), true)
  } finally {
    await rm(d, { recursive: true, force: true })
  }
})
