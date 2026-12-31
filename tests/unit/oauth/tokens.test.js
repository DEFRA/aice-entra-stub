import { decodeJwt } from 'jose'

import { loadSigningKey } from '../../../src/oauth/signing-key.js'
import {
  createAuthorizationCode,
  GRAPH_AUDIENCE,
  issueTokens,
  readAuthorizationCode,
  readRefreshToken
} from '../../../src/oauth/tokens.js'

const TENANT = 'test-tenant'

// Users as the clients store gives them.
const USERS = Object.freeze({
  'viewer@entra-stub.test': { id: '00000000-0000-8000-8000-000000000001', username: 'viewer@entra-stub.test', name: 'Test Viewer', roles: ['Hub.Viewer'] },
  'editor@entra-stub.test': { id: '00000000-0000-8000-8000-000000000002', username: 'editor@entra-stub.test', name: 'Test Editor', roles: ['Hub.Viewer', 'Hub.Editor'] },
  'admin@entra-stub.test': { id: '00000000-0000-8000-8000-000000000003', username: 'admin@entra-stub.test', name: 'Test Admin', roles: ['Hub.Viewer', 'Hub.Editor', 'Hub.Admin'] },
  'no-roles@entra-stub.test': { id: '00000000-0000-8000-8000-000000000004', username: 'no-roles@entra-stub.test', name: 'Test No Roles', roles: [] }
})

/**
 * @param {string} username
 * @returns {import('../../../src/clients/store.js').StubUser}
 */
function findUserByUsername (username) {
  return USERS[username]
}

let signingKey

beforeAll(async () => {
  signingKey = await loadSigningKey(null)
})

function codeFor (overrides = {}) {
  return createAuthorizationCode(signingKey, {
    tenant: TENANT,
    user: findUserByUsername('viewer@entra-stub.test'),
    clientId: 'test-client',
    redirectUri: 'http://localhost:3000/login/callback',
    scope: 'openid offline_access',
    nonce: 'test-nonce',
    ...overrides
  })
}

test('reads back a code with what the token request must match', async () => {
  const claims = await readAuthorizationCode(signingKey, await codeFor({ codeChallenge: 'challenge' }), TENANT)

  expect(claims).toMatchObject({
    sub: findUserByUsername('viewer@entra-stub.test').id,
    client_id: 'test-client',
    redirect_uri: 'http://localhost:3000/login/callback',
    scope: 'openid offline_access',
    nonce: 'test-nonce',
    code_challenge: 'challenge'
  })
})

test('refuses a code for another tenant', async () => {
  await expect(readAuthorizationCode(signingKey, await codeFor(), 'another-tenant'))
    .rejects.toMatchObject({ code: 'ERR_JWT_CLAIM_VALIDATION_FAILED' })
})

test('refuses a code signed with another key', async () => {
  const otherKey = await loadSigningKey(null)

  await expect(readAuthorizationCode(otherKey, await codeFor(), TENANT))
    .rejects.toMatchObject({ code: 'ERR_JWS_SIGNATURE_VERIFICATION_FAILED' })
})

test('refuses a code offered as a refresh token', async () => {
  await expect(readRefreshToken(signingKey, await codeFor(), TENANT))
    .rejects.toMatchObject({ code: 'ERR_JWT_CLAIM_VALIDATION_FAILED' })
})

test('issues an access token for Graph with the scopes that are not OpenID\'s', async () => {
  const tokens = await issueTokens(signingKey, {
    tenant: TENANT,
    user: findUserByUsername('editor@entra-stub.test'),
    clientId: 'test-client',
    scope: 'User.Read openid profile email offline_access'
  })
  const accessToken = decodeJwt(tokens.access_token)

  expect(accessToken.aud).toBe(GRAPH_AUDIENCE)
  expect(accessToken.scp).toBe('User.Read')
  expect(accessToken.roles).toEqual(['Hub.Viewer', 'Hub.Editor'])
})

test('issues a refresh token that reads back as the user and client', async () => {
  const user = findUserByUsername('admin@entra-stub.test')
  const tokens = await issueTokens(signingKey, {
    tenant: TENANT,
    user,
    clientId: 'test-client',
    scope: 'openid offline_access'
  })

  const claims = await readRefreshToken(
    signingKey,
    tokens.refresh_token,
    TENANT
  )

  expect(claims).toMatchObject({ sub: user.id, client_id: 'test-client', scope: 'openid offline_access' })
})
