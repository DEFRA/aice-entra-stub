import { generateKeyPairSync } from 'node:crypto'

import { exportJWK, SignJWT } from 'jose'
import nock from 'nock'

// As vitest.setup.js sets CDP_JWT_ISSUER and CDP_JWT_JWKS_URI.
const STS_ISSUER = 'https://sts.test.example'
const STS_KEYS_PATH = '/.well-known/jwks.json'

// The audience vitest.setup.js leaves the stub expecting: its default.
const STUB_ASSERTION_AUDIENCE = 'aice-entra-stub'

// The UI's default ENTRA_FEDERATED_AUDIENCE: the one the real app
// registration's federated credential trusts.
const REAL_ENTRA_AUDIENCE = 'rpa_ai_guidance_hub_ui'

const KEY_ID = 'test-sts-key'

const stsKey = generateKeyPairSync('rsa', { modulusLength: 2048 })

/**
 * The role a CDP service's ECS task runs as, as STS names it in `sub`.
 *
 * @param {string} service
 * @returns {string}
 */
function roleArnFor (service) {
  return `arn:aws:iam::123456789012:role/${service}`
}

/**
 * An AWS STS web identity token as a client sends it as its assertion,
 * signed by the test STS key, for the stub's audience, from a service's
 * role.
 *
 * @param {object} [options]
 * @param {string} [options.service] - the service whose role asked for it
 * @param {object} [options.claims] - claims to replace
 * @param {import('node:crypto').KeyObject} [options.privateKey] - another
 *   key to sign with
 * @returns {Promise<string>}
 */
async function webIdentityToken ({
  service = 'test-service',
  claims = {},
  privateKey = stsKey.privateKey
} = {}) {
  const now = Math.floor(Date.now() / 1000)

  return new SignJWT({
    iss: STS_ISSUER,
    sub: roleArnFor(service),
    aud: STUB_ASSERTION_AUDIENCE,
    iat: now,
    exp: now + 300,
    ...claims
  })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT', kid: KEY_ID })
    .sign(privateKey)
}

/**
 * Serves the test STS key at CDP_JWT_JWKS_URI, to every fetch until
 * `nock.cleanAll()`.
 *
 * @returns {Promise<nock.Scope>}
 */
async function interceptStsKeys () {
  const jwk = await exportJWK(stsKey.publicKey)

  return nock(STS_ISSUER)
    .persist()
    .get(STS_KEYS_PATH)
    .reply(200, { keys: [{ ...jwk, kid: KEY_ID, alg: 'RS256', use: 'sig' }] })
}

export {
  interceptStsKeys,
  REAL_ENTRA_AUDIENCE,
  roleArnFor,
  STUB_ASSERTION_AUDIENCE,
  webIdentityToken
}
