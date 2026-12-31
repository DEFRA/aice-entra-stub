import { createHash, randomBytes } from 'node:crypto'

import nock from 'nock'

import { createServer } from '../../../src/server/server.js'
import { interceptClientsFile, TEST_CLIENT } from '../../fixtures/clients.js'
import { interceptStsKeys } from '../../fixtures/sts.js'
import { pageOf } from './page.js'

// The client the tests sign in to, from tests/fixtures/clients.js.
const CLIENT_ID = TEST_CLIENT.clientId
const REDIRECT_URI = TEST_CLIENT.redirectUris[0]
const CLIENT_SECRET = TEST_CLIENT.secret

const TENANT = 'test-tenant'

const AUTHORIZE_PATH = `/${TENANT}/oauth2/v2.0/authorize`
const TOKEN_PATH = `/${TENANT}/oauth2/v2.0/token`

/**
 * A stub server, initialised, with the test clients file in S3 and the test
 * STS key at CDP's keys URL.
 *
 * @param {object | string} [clientsFile] - another clients file
 * @returns {Promise<import('@hapi/hapi').Server>}
 */
async function startStub (clientsFile) {
  interceptClientsFile(clientsFile)
  await interceptStsKeys()

  const server = await createServer()

  await server.initialize()

  return server
}

/**
 * Stops a stub server from `startStub` and its interceptors.
 *
 * @param {import('@hapi/hapi').Server} [server]
 * @returns {Promise<void>}
 */
async function stopStub (server) {
  await server?.stop({ timeout: 0 })
  nock.cleanAll()
}

/**
 * A PKCE verifier and its S256 challenge.
 *
 * @returns {{ codeVerifier: string, codeChallenge: string }}
 */
function pkcePair () {
  const codeVerifier = randomBytes(32).toString('base64url')
  const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url')

  return { codeVerifier, codeChallenge }
}

/**
 * The query the UI sends to the authorize endpoint (its oidc.js), with any
 * of it replaced or, given `undefined`, left out.
 *
 * @param {Record<string, string | undefined>} [overrides]
 * @returns {Record<string, string>}
 */
function uiAuthorizeQuery (overrides = {}) {
  const query = {
    client_id: CLIENT_ID,
    response_type: 'code',
    response_mode: 'form_post',
    redirect_uri: REDIRECT_URI,
    scope: 'User.Read openid profile email offline_access',
    state: 'test-state',
    nonce: 'test-nonce',
    ...overrides
  }

  return _withoutUndefined(query)
}

/**
 * The authorize endpoint's URL for a query.
 *
 * @param {Record<string, string>} query
 * @param {string} [path]
 * @returns {string}
 */
function authorizeUrl (query, path = AUTHORIZE_PATH) {
  return `${path}?${new URLSearchParams(query)}`
}

/**
 * Signs in as a user from the list and reads the code and state from the
 * form the stub returns, as k6 would.
 *
 * @param {import('@hapi/hapi').Server} server
 * @param {string} username
 * @param {Record<string, string>} query - from `uiAuthorizeQuery`
 * @param {string} [path]
 * @returns {Promise<{ code: string, state: string | null }>}
 */
async function signInForCode (server, username, query, path) {
  const { payload } = await server.inject({
    method: 'POST',
    url: authorizeUrl(query, path),
    payload: { username }
  })

  const form = pageOf(payload).document.querySelector('form[data-auto-submit]')

  return {
    code: form.elements.namedItem('code').value,
    state: form.elements.namedItem('state')?.value ?? null
  }
}

/**
 * Posts a token request as the UI does, authenticated with the client secret
 * unless the form says otherwise. A field given as `undefined` is left out.
 *
 * @param {import('@hapi/hapi').Server} server
 * @param {Record<string, string>} form
 * @param {string} [path]
 * @returns {Promise<import('@hapi/hapi').ServerInjectResponse>}
 */
async function requestTokens (server, form, path = TOKEN_PATH) {
  return server.inject({
    method: 'POST',
    url: path,
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    payload: new URLSearchParams(_withoutUndefined({
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      ...form
    })).toString()
  })
}

/**
 * @private
 * @param {Record<string, string | undefined>} fields
 * @returns {Record<string, string>} the fields that are not `undefined`
 */
function _withoutUndefined (fields) {
  return Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined)
  )
}

export {
  authorizeUrl,
  CLIENT_ID,
  CLIENT_SECRET,
  pkcePair,
  REDIRECT_URI,
  requestTokens,
  signInForCode,
  startStub,
  stopStub,
  TENANT,
  uiAuthorizeQuery
}
