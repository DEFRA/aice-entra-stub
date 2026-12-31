import { validateClientsDocument } from '../../../src/clients/schema.js'
import { clientsDocument, OTHER_CLIENT, TEST_CLIENT } from '../../fixtures/clients.js'

test('accepts the test clients file, giving a user with no roles an empty list', () => {
  const { roles, ...noRoles } = TEST_CLIENT.users[0]
  const document = clientsDocument([
    { ...TEST_CLIENT, users: [noRoles] },
    OTHER_CLIENT
  ])

  const { clients } = validateClientsDocument(document, { allowSecrets: true })

  expect(clients[0].users[0].roles).toEqual([])
})

test.each([
  ['a username on a real domain', { users: [{ username: 'someone@defra.gov.uk', name: 'Someone' }] }, 'must be an address on .test'],
  ['two users with one username in different cases', { users: [{ username: 'a@entra-stub.test', name: 'A' }, { username: 'A@entra-stub.test', name: 'A again' }] }, 'contains a duplicate value'],
  ['a redirect URI that is not http or https', { redirectUris: ['javascript:alert(1)'] }, 'redirectUris[0]'],
  ['no redirect URIs', { redirectUris: [] }, 'must contain at least 1 items'],
  ['a service that is not a CDP service name', { service: 'arn:aws:iam::123456789012:role/x' }, '"clients[0].service" with value'],
  ['no service', { service: undefined }, '"clients[0].service" is required']
])('refuses a client with %s, saying why', (_case, change, message) => {
  const document = clientsDocument([{ ...TEST_CLIENT, ...change }])

  expect(() => validateClientsDocument(document, { allowSecrets: true }))
    .toThrow(message)
})

test('refuses two clients with one ID', () => {
  const document = clientsDocument([
    TEST_CLIENT,
    { ...OTHER_CLIENT, clientId: TEST_CLIENT.clientId }
  ])

  expect(() => validateClientsDocument(document, { allowSecrets: true }))
    .toThrow('contains a duplicate value')
})

test('refuses a client secret outside local, naming the client', () => {
  const document = clientsDocument()

  expect(() => validateClientsDocument(document, { allowSecrets: false }))
    .toThrow('The clients file is not valid: client secrets are for local runs only, and test-client has one')
})

test('accepts clients with no secrets outside local', () => {
  const { secret, ...noSecret } = TEST_CLIENT

  const document = clientsDocument([noSecret])

  expect(() => validateClientsDocument(document, { allowSecrets: false }))
    .not.toThrow()
})
