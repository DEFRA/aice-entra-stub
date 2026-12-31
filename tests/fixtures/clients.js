import nock from 'nock'

const CLIENTS_FILE_URL = 'http://floci.test:4566'
const CLIENTS_FILE_PATH = '/aice-entra-stub-clients/clients.json'

// The client the tests sign in to, as the hub's UI is set up: a secret, as
// locally, and assertions from its CDP service.
const TEST_CLIENT = Object.freeze({
  clientId: 'test-client',
  name: 'Test Service',
  service: 'test-service',
  redirectUris: ['http://localhost:3000/login/callback'],
  secret: 'not-a-secret',
  users: [
    { username: 'viewer@entra-stub.test', name: 'Test Viewer', roles: ['Hub.Viewer'] },
    { username: 'editor@entra-stub.test', name: 'Test Editor', roles: ['Hub.Viewer', 'Hub.Editor'] },
    { username: 'admin@entra-stub.test', name: 'Test Admin', roles: ['Hub.Viewer', 'Hub.Editor', 'Hub.Admin'] },
    { username: 'no-roles@entra-stub.test', name: 'Test No Roles', roles: [] }
  ]
})

// A second service, which must not be able to pass for the first.
const OTHER_CLIENT = Object.freeze({
  clientId: 'other-client',
  name: 'Other Service',
  service: 'other-service',
  redirectUris: ['http://localhost:4000/login/callback'],
  users: [
    { username: 'other@entra-stub.test', name: 'Other User', roles: ['Other.Role'] }
  ]
})

/**
 * A clients file.
 *
 * @param {object[]} [clients]
 * @returns {{ clients: object[] }}
 */
function clientsDocument (clients = [TEST_CLIENT, OTHER_CLIENT]) {
  return { clients }
}

/**
 * Serves the clients file from S3 (floci, by FLOCI_ENDPOINT_URL in
 * vitest.setup.js), to every read until `nock.cleanAll()`.
 *
 * @param {object | string} [body] - the file; a string is sent as it is
 * @param {number} [status]
 * @returns {nock.Scope}
 */
function interceptClientsFile (body = clientsDocument(), status = 200) {
  return nock(CLIENTS_FILE_URL)
    .persist()
    .get(CLIENTS_FILE_PATH)
    .query(true)
    .reply(
      status,
      typeof body === 'string' ? body : JSON.stringify(body),
      // S3's errors are XML, which the SDK reads only as such.
      { 'content-type': status < 300 ? 'application/json' : 'application/xml' }
    )
}

export {
  clientsDocument,
  interceptClientsFile,
  OTHER_CLIENT,
  TEST_CLIENT
}
