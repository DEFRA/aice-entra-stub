import { constants as statusCodes } from 'node:http2'

import Jwt from '@hapi/jwt'
import { createLocalJWKSet, decodeJwt, jwtVerify } from 'jose'

import { generateKeyPairSync } from 'node:crypto'

import { OTHER_CLIENT } from '../../../fixtures/clients.js'
import {
  REAL_ENTRA_AUDIENCE,
  roleArnFor,
  webIdentityToken
} from '../../../fixtures/sts.js'
import {
  CLIENT_ID,
  pkcePair,
  REDIRECT_URI,
  requestTokens,
  signInForCode,
  startStub,
  stopStub,
  TENANT,
  uiAuthorizeQuery
} from '../../helpers/sign-in.js'

// The issuer the UI expects: its ENTRA_AUTHORITY_HOST (the stub's PUBLIC_URL
// in vitest.setup.js) and ENTRA_TENANT_ID, then /v2.0.
const EXPECTED_ISSUER = `http://localhost:3010/${TENANT}/v2.0`

const ASSERTION_TYPE = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer'

/**
 * A token request's client authentication by assertion, in place of the
 * secret, as the UI sends on CDP.
 *
 * @param {Parameters<typeof webIdentityToken>[0]} [options]
 * @returns {Promise<Record<string, string | undefined>>}
 */
async function assertionAuth (options) {
  return {
    client_secret: undefined,
    client_assertion_type: ASSERTION_TYPE,
    client_assertion: await webIdentityToken(options)
  }
}

describe('token', () => {
  let server
  let keySet

  beforeAll(async () => {
    server = await startStub()

    // The UI checks ID tokens against the keys endpoint, so these tests do too.
    const { result } = await server.inject({ method: 'GET', url: `/${TENANT}/discovery/v2.0/keys` })

    keySet = createLocalJWKSet(result)
  })

  afterAll(async () => {
    await stopStub(server)
  })

  /**
   * Verifies an ID token as the UI's verifyIdToken does.
   *
   * @param {string} idToken
   * @returns {Promise<import('jose').JWTPayload>}
   */
  async function verifyAsTheUi (idToken) {
    const { payload } = await jwtVerify(idToken, keySet, {
      issuer: EXPECTED_ISSUER,
      audience: CLIENT_ID
    })

    return payload
  }

  describe('for a code from a sign-in with PKCE, as the UI makes', () => {
    let codeVerifier
    let code

    beforeEach(async () => {
      const pkce = pkcePair()

      codeVerifier = pkce.codeVerifier
      ;({ code } = await signInForCode(server, 'editor@entra-stub.test', uiAuthorizeQuery({
        code_challenge: pkce.codeChallenge,
        code_challenge_method: 'S256'
      })))
    })

    test('issues an ID token the UI accepts, for the user, with the sign-in\'s nonce', async () => {
      const { result, statusCode, headers } = await requestTokens(server, {
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT_URI,
        code_verifier: codeVerifier
      })
      const claims = await verifyAsTheUi(result.id_token)

      expect(statusCode).toBe(statusCodes.HTTP_STATUS_OK)
      expect(headers['cache-control']).toBe('no-store')
      expect(claims).toMatchObject({
        oid: claims.sub,
        tid: 'entra-stub',
        name: 'Test Editor',
        preferred_username: 'editor@entra-stub.test',
        roles: ['Hub.Viewer', 'Hub.Editor'],
        nonce: 'test-nonce'
      })
    })

    test('issues an access token that expires when expires_in says', async () => {
      const { result } = await requestTokens(server, {
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT_URI,
        code_verifier: codeVerifier
      })
      const accessToken = decodeJwt(result.access_token)

      expect(result.token_type).toBe('Bearer')
      expect(accessToken.exp - accessToken.iat).toBe(result.expires_in)
    })

    test('issues an ID token the UI\'s JWT library accepts on a clock behind the stub\'s', async () => {
      const { result } = await requestTokens(server, {
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT_URI,
        code_verifier: codeVerifier
      })
      const artifacts = Jwt.token.decode(result.id_token)
      const tenSecondsAgo = Date.now() - 10000

      // As the UI's verifyIdToken checks the payload: no time skew allowed
      expect(() => Jwt.token.verifyPayload(artifacts, {
        aud: CLIENT_ID,
        iss: EXPECTED_ISSUER,
        now: tenSecondsAgo
      })).not.toThrow()
    })

    test('refuses the code without the verifier that answers its challenge', async () => {
      const { result, statusCode } = await requestTokens(server, {
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT_URI,
        code_verifier: pkcePair().codeVerifier
      })

      expect(statusCode).toBe(statusCodes.HTTP_STATUS_BAD_REQUEST)
      expect(result).toEqual({
        error: 'invalid_grant',
        error_description: 'code_verifier does not match the code_challenge'
      })
    })

    test('refuses the code for another redirect URI', async () => {
      const { result } = await requestTokens(server, {
        grant_type: 'authorization_code',
        code,
        redirect_uri: 'http://localhost:3000/elsewhere',
        code_verifier: codeVerifier
      })

      expect(result).toEqual({
        error: 'invalid_grant',
        error_description: 'redirect_uri is not the one the code was issued for'
      })
    })

    test('refuses the code at another tenant\'s token endpoint', async () => {
      const { result } = await requestTokens(server, {
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT_URI,
        code_verifier: codeVerifier
      }, '/another-tenant/oauth2/v2.0/token')

      expect(result.error).toBe('invalid_grant')
    })
  })

  describe('for a code from a sign-in as a user with no roles', () => {
    test('issues an ID token with no roles claim, as Entra does', async () => {
      const { code } = await signInForCode(server, 'no-roles@entra-stub.test', uiAuthorizeQuery())

      const { result } = await requestTokens(server, {
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT_URI
      })
      const claims = await verifyAsTheUi(result.id_token)

      expect(claims.preferred_username).toBe('no-roles@entra-stub.test')
      expect(claims).not.toHaveProperty('roles')
    })
  })

  describe('client authentication', () => {
    let code

    beforeEach(async () => {
      ;({ code } = await signInForCode(server, 'viewer@entra-stub.test', uiAuthorizeQuery()))
    })

    test('accepts an assertion from the client\'s own service, as the UI sends on CDP', async () => {
      const { statusCode, result } = await requestTokens(server, {
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT_URI,
        ...await assertionAuth()
      })

      expect(statusCode).toBe(statusCodes.HTTP_STATUS_OK)
      expect(decodeJwt(result.id_token).preferred_username).toBe('viewer@entra-stub.test')
    })

    test.each([
      ['a wrong secret', async () => ({ client_secret: 'wrong' }), 'Wrong client_secret'],
      ['an unknown client ID', async () => ({ client_id: 'unknown-client' }), 'Unknown client_id'],
      ['a secret for a client with none', async () => ({ client_id: OTHER_CLIENT.clientId }), 'Client secrets are not accepted: other-client has none in the clients file'],
      ['an assertion that is not a JWT', async () => ({
        client_secret: undefined,
        client_assertion_type: ASSERTION_TYPE,
        client_assertion: 'not-a-jwt'
      }), 'client_assertion is not a JWT'],
      ['an assertion for the real app registration', () => assertionAuth({
        claims: { aud: REAL_ENTRA_AUDIENCE }
      }), `client_assertion is for audience ["${REAL_ENTRA_AUDIENCE}"], not "aice-entra-stub". It may be a real credential: set the client's ENTRA_FEDERATED_AUDIENCE to "aice-entra-stub" wherever it uses the stub`],
      ['an assertion from another service, claiming this client', () => assertionAuth({
        service: OTHER_CLIENT.service
      }), `client_assertion is from ${roleArnFor('other-service')}, not the test-service service that test-client belongs to`],
      ['an assertion not signed by STS', () => assertionAuth({
        privateKey: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey
      }), 'client_assertion is not valid: its signature is wrong'],
      ['an assertion from another issuer', () => assertionAuth({
        claims: { iss: 'https://sts.elsewhere.example' }
      }), 'client_assertion is not valid: unexpected "iss" claim value'],
      ['an expired assertion', () => assertionAuth({
        claims: { exp: Math.floor(Date.now() / 1000) - 120 }
      }), 'client_assertion is not valid: "exp" claim timestamp check failed']
    ])('refuses %s as invalid_client', async (_case, authFor, reason) => {
      const { statusCode, result } = await requestTokens(server, {
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT_URI,
        ...await authFor()
      })

      expect(statusCode).toBe(statusCodes.HTTP_STATUS_UNAUTHORIZED)
      expect(result).toEqual({ error: 'invalid_client', error_description: reason })
    })

    test('refuses another client\'s code, even when that client authenticates', async () => {
      const { statusCode, result } = await requestTokens(server, {
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT_URI,
        client_id: OTHER_CLIENT.clientId,
        ...await assertionAuth({ service: OTHER_CLIENT.service })
      })

      expect(statusCode).toBe(statusCodes.HTTP_STATUS_BAD_REQUEST)
      expect(result).toEqual({
        error: 'invalid_grant',
        error_description: 'The code was issued to another client'
      })
    })
  })

  describe('for a refresh token', () => {
    let refreshToken

    beforeEach(async () => {
      const { code } = await signInForCode(server, 'admin@entra-stub.test', uiAuthorizeQuery())
      const { result } = await requestTokens(server, {
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT_URI
      })

      refreshToken = result.refresh_token
    })

    test('issues new tokens for the same user, with an ID token the UI accepts and no nonce', async () => {
      const { statusCode, result } = await requestTokens(server, {
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        scope: 'User.Read openid profile email offline_access'
      })
      const claims = await verifyAsTheUi(result.id_token)

      expect(statusCode).toBe(statusCodes.HTTP_STATUS_OK)
      expect(claims.preferred_username).toBe('admin@entra-stub.test')
      expect(claims).not.toHaveProperty('nonce')
    })

    test('refuses another client\'s refresh token, even when that client authenticates', async () => {
      const { result } = await requestTokens(server, {
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: OTHER_CLIENT.clientId,
        ...await assertionAuth({ service: OTHER_CLIENT.service })
      })

      expect(result).toEqual({
        error: 'invalid_grant',
        error_description: 'The refresh token was issued to another client'
      })
    })

    test('refuses a refresh token offered as a code', async () => {
      const { result } = await requestTokens(server, {
        grant_type: 'authorization_code',
        code: refreshToken,
        redirect_uri: REDIRECT_URI
      })

      expect(result.error).toBe('invalid_grant')
    })
  })

  test('issues no refresh token when the sign-in did not ask for offline_access', async () => {
    const { code } = await signInForCode(server, 'viewer@entra-stub.test', uiAuthorizeQuery({ scope: 'openid profile' }))

    const { result } = await requestTokens(server, {
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT_URI
    })

    expect(result.id_token).toEqual(expect.any(String))
    expect(result).not.toHaveProperty('refresh_token')
  })

  test.each([
    ['an unsupported grant type', { grant_type: 'client_credentials' }, 'unsupported_grant_type'],
    ['a code grant with no code', { grant_type: 'authorization_code' }, 'invalid_request'],
    ['no grant type', { grant_type: '' }, 'invalid_request']
  ])('refuses %s', async (_case, form, error) => {
    const { statusCode, result } = await requestTokens(server, form)

    expect(statusCode).toBe(statusCodes.HTTP_STATUS_BAD_REQUEST)
    expect(result.error).toBe(error)
  })
})
