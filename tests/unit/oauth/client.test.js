import { authenticateClient, CLIENT_ASSERTION_TYPE } from '../../../src/oauth/client.js'

const CLIENT = Object.freeze({
  clientId: 'test-client',
  service: 'test-service',
  secret: 'not-a-secret'
})

/**
 * What `authenticateClient` uses, with an assertion verifier that answers
 * as told and records what it was asked.
 *
 * @param {{ ok: boolean, reason?: string }} [verdict]
 */
function services (verdict = { ok: true }) {
  return {
    clients: { find: (id) => (id === CLIENT.clientId ? CLIENT : undefined) },
    assertions: { verify: vi.fn().mockResolvedValue(verdict) }
  }
}

test('authenticates the client by its secret, and gives the client', async () => {
  await expect(authenticateClient(
    { client_id: 'test-client', client_secret: 'not-a-secret' },
    services()
  )).resolves.toEqual({ ok: true, client: CLIENT })
})

test('refuses a secret of another length', async () => {
  await expect(authenticateClient(
    { client_id: 'test-client', client_secret: 'short' },
    services()
  )).resolves.toEqual({ ok: false, reason: 'Wrong client_secret' })
})

test('refuses a secret for a client that has none', async () => {
  const { secret, ...noSecret } = CLIENT
  const withoutSecret = {
    ...services(),
    clients: { find: () => noSecret }
  }

  await expect(authenticateClient(
    { client_id: 'test-client', client_secret: secret },
    withoutSecret
  )).resolves.toEqual({
    ok: false,
    reason: 'Client secrets are not accepted: test-client has none in the clients file'
  })
})

test('refuses an unknown client before looking at its credentials', async () => {
  const given = services()

  await expect(authenticateClient(
    { client_id: 'unknown', client_assertion_type: CLIENT_ASSERTION_TYPE, client_assertion: 'a.b.c' },
    given
  )).resolves.toEqual({ ok: false, reason: 'Unknown client_id' })
  expect(given.assertions.verify).not.toHaveBeenCalled()
})

test('refuses a request that sends neither a secret nor an assertion', async () => {
  await expect(authenticateClient({ client_id: 'test-client' }, services()))
    .resolves.toEqual({ ok: false, reason: 'No client_secret or client_assertion' })
})

test('has the client\'s assertion verified against the client', async () => {
  const given = services()

  await expect(authenticateClient(
    { client_id: 'test-client', client_assertion_type: CLIENT_ASSERTION_TYPE, client_assertion: 'a.b.c' },
    given
  )).resolves.toEqual({ ok: true, client: CLIENT })
  expect(given.assertions.verify).toHaveBeenCalledWith('a.b.c', CLIENT)
})

test('gives the verifier\'s reason for refusing an assertion', async () => {
  await expect(authenticateClient(
    { client_id: 'test-client', client_assertion_type: CLIENT_ASSERTION_TYPE, client_assertion: 'a.b.c' },
    services({ ok: false, reason: 'not from the client' })
  )).resolves.toEqual({ ok: false, reason: 'not from the client' })
})

test('refuses an assertion of another type without verifying it', async () => {
  const given = services()

  await expect(authenticateClient(
    { client_id: 'test-client', client_assertion_type: 'urn:other', client_assertion: 'a.b.c' },
    given
  )).resolves.toEqual({ ok: false, reason: 'Unsupported client_assertion_type' })
  expect(given.assertions.verify).not.toHaveBeenCalled()
})
