import { timingSafeEqual } from 'node:crypto'

const CLIENT_ASSERTION_TYPE = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer'

/**
 * Whether a token request authenticates as a client: by a client assertion,
 * which must come from the client's own CDP service (`AssertionVerifier`),
 * or locally by the client's secret. Gives the client when it does, and the
 * reason when it does not, for the log.
 *
 * @param {{ client_id?: string, client_secret?: string,
 *   client_assertion_type?: string, client_assertion?: string }} payload
 * @param {object} services
 * @param {import('../clients/store.js').ClientStore} services.clients
 * @param {import('./assertion.js').AssertionVerifier} services.assertions
 * @returns {Promise<
 *   { ok: true, client: import('../clients/store.js').StubClient } |
 *   { ok: false, reason: string }>}
 */
async function authenticateClient (payload, { clients, assertions }) {
  const client = clients.find(payload.client_id)

  if (!client) {
    return { ok: false, reason: 'Unknown client_id' }
  }

  const result = await _authenticate(payload, client, assertions)

  return result.ok ? { ok: true, client } : result
}

/**
 * @private
 * @param {object} payload
 * @param {import('../clients/store.js').StubClient} client
 * @param {import('./assertion.js').AssertionVerifier} assertions
 * @returns {Promise<{ ok: true } | { ok: false, reason: string }>}
 */
async function _authenticate (payload, client, assertions) {
  if (payload.client_assertion) {
    if (payload.client_assertion_type !== CLIENT_ASSERTION_TYPE) {
      return { ok: false, reason: 'Unsupported client_assertion_type' }
    }

    return assertions.verify(payload.client_assertion, client)
  }

  if (payload.client_secret) {
    return _checkSecret(payload.client_secret, client)
  }

  return { ok: false, reason: 'No client_secret or client_assertion' }
}

/**
 * @private
 * @param {string} sent
 * @param {import('../clients/store.js').StubClient} client
 * @returns {{ ok: true } | { ok: false, reason: string }}
 */
function _checkSecret (sent, client) {
  if (!client.secret) {
    return { ok: false, reason: `Client secrets are not accepted: ${client.clientId} has none in the clients file` }
  }

  const expected = Buffer.from(client.secret)
  const actual = Buffer.from(sent)

  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return { ok: false, reason: 'Wrong client_secret' }
  }

  return { ok: true }
}

export { authenticateClient, CLIENT_ASSERTION_TYPE }
