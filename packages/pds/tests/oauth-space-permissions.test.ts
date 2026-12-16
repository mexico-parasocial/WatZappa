import { permissionsForSubject } from '../src/oauth-space-permissions.js'

const owner = 'did:plc:alice'
const space = 'at://did:plc:alice/space/com.para.space.personal/civic-tree'
const scope =
  'atproto space:com.para.space.personal?authority=self&skey=civic-tree&collection=com.para.collection.record&action=read_self&action=create&manage=create'
const write = {
  action: 'create',
  collection: 'com.para.collection.record',
} as const

it('binds the native Space grant only to the authenticated subject', () => {
  const permissions = permissionsForSubject(scope, owner)
  permissions.assertSpaceRef(space, write)
  permissions.assertSpaceRef(space, { manage: 'create' })
  permissions.assertSpaceRef(space, { action: 'read_self' })
  expect(() =>
    permissionsForSubject(scope, 'did:plc:bob').assertSpaceRef(space, write),
  ).toThrow()
  expect(() =>
    permissions.assertSpaceRef(space, { ...write, action: 'delete' }),
  ).toThrow()
  expect(() =>
    permissions.assertSpaceRef(space, {
      ...write,
      collection: 'com.example.note',
    }),
  ).toThrow()
  expect(() =>
    permissions.assertSpaceRef(
      'at://did:plc:alice/space/com.para.space.personal/other',
      write,
    ),
  ).toThrow()
})
it('preserves explicit authority and does not elevate legacy tokens', () => {
  expect(() =>
    permissionsForSubject(
      scope.replace('=self', '=did:plc:bob'),
      owner,
    ).assertSpaceRef(space, write),
  ).toThrow()
  expect(() =>
    permissionsForSubject('atproto transition:generic', owner).assertSpaceRef(
      space,
      write,
    ),
  ).toThrow()
})
