import nock from 'nock'

import { AssertionVerifier } from '../../../src/oauth/assertion.js'
import {
  interceptStsKeys,
  STUB_ASSERTION_AUDIENCE,
  webIdentityToken
} from '../../fixtures/sts.js'

const CLIENT = Object.freeze({ clientId: 'test-client', service: 'test-service' })

/**
 * A verifier set up as vitest.setup.js configures the stub's.
 *
 * @param {object} [overrides]
 * @returns {AssertionVerifier}
 */
function verifier (overrides = {}) {
  return new AssertionVerifier({
    issuer: process.env.CDP_JWT_ISSUER,
    jwksUri: process.env.CDP_JWT_JWKS_URI,
    audience: STUB_ASSERTION_AUDIENCE,
    ...overrides
  })
}

afterEach(() => {
  nock.cleanAll()
})

test('accepts an assertion from a role with a path, by the role\'s name', async () => {
  await interceptStsKeys()

  const assertion = await webIdentityToken({
    claims: { sub: 'arn:aws:iam::123456789012:role/cdp/services/test-service' }
  })

  await expect(verifier().verify(assertion, CLIENT))
    .resolves.toEqual({ ok: true })
})

test('accepts an assertion for several audiences, the stub\'s among them', async () => {
  await interceptStsKeys()

  const assertion = await webIdentityToken({
    claims: { aud: ['someone-else', STUB_ASSERTION_AUDIENCE] }
  })

  await expect(verifier().verify(assertion, CLIENT))
    .resolves.toEqual({ ok: true })
})

test.each([
  ['a user, not a role', 'arn:aws:iam::123456789012:user/test-service'],
  ['a role whose name only starts with the service\'s', 'arn:aws:iam::123456789012:role/test-service-admin'],
  ['no subject', undefined]
])('refuses an assertion from %s', async (_case, sub) => {
  await interceptStsKeys()

  const assertion = await webIdentityToken({ claims: { sub } })
  const result = await verifier().verify(assertion, CLIENT)

  expect(result.ok).toBe(false)
  expect(result.reason).toContain('not the test-service service that test-client belongs to')
})

test('refuses every assertion, saying why, when CDP\'s keys are not configured', async () => {
  const assertion = await webIdentityToken()
  const result = await verifier({ jwksUri: null }).verify(assertion, CLIENT)

  expect(result).toEqual({
    ok: false,
    reason: 'Client assertions are not accepted: CDP_JWT_ISSUER and CDP_JWT_JWKS_URI are not set'
  })
})

test('names the problem when CDP\'s keys cannot be read', async () => {
  nock('https://sts.test.example').get('/.well-known/jwks.json').reply(500)

  const assertion = await webIdentityToken()
  const result = await verifier().verify(assertion, CLIENT)

  expect(result).toEqual({
    ok: false,
    reason: expect.stringMatching(/^client_assertion is not valid: the keys at CDP_JWT_JWKS_URI could not be read/)
  })
})

test('refuses an assertion for no audience as possibly a real credential', async () => {
  const assertion = await webIdentityToken({ claims: { aud: undefined } })
  const result = await verifier().verify(assertion, CLIENT)

  expect(result).toEqual({
    ok: false,
    reason: expect.stringContaining('It may be a real credential')
  })
})
