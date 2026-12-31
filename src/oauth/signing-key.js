import { createPrivateKey, createPublicKey, generateKeyPairSync } from 'node:crypto'

import { calculateJwkThumbprint } from 'jose'

const ALGORITHM = 'RS256'

const RSA_MODULUS_LENGTH = 2048

/**
 * The key the stub signs with, and its public half as the keys endpoint
 * publishes it.
 *
 * @typedef {object} SigningKey
 * @property {import('node:crypto').KeyObject} privateKey - signs tokens
 * @property {import('node:crypto').KeyObject} publicKey - verifies the
 *   codes and refresh tokens the stub is given back
 * @property {import('jose').JWK & { kid: string }} publicJwk
 */

/**
 * Loads the signing key from its base64-encoded PKCS#8 PEM, or generates
 * one when there is none (local only: config refuses to start without one
 * anywhere else).
 *
 * The key ID is the public key's thumbprint, so every instance given the
 * same key publishes the same `kid` without being told it.
 *
 * @param {string | null} encodedPem - The base64-encoded PEM, or null
 * @returns {Promise<SigningKey>}
 * @throws {Error} If the PEM is not an RSA private key
 */
async function loadSigningKey (encodedPem) {
  const privateKey = encodedPem
    ? _decodePrivateKey(encodedPem)
    : generateKeyPairSync('rsa', { modulusLength: RSA_MODULUS_LENGTH }).privateKey

  if (privateKey.asymmetricKeyType !== 'rsa') {
    throw new Error(`SIGNING_KEY must be an RSA private key, not ${privateKey.asymmetricKeyType}`)
  }

  const publicKey = createPublicKey(privateKey)
  const jwk = publicKey.export({ format: 'jwk' })
  const kid = await calculateJwkThumbprint(jwk)

  return {
    privateKey,
    publicKey,
    publicJwk: { ...jwk, kid, use: 'sig', alg: ALGORITHM }
  }
}

/**
 * @private
 * @param {string} encodedPem
 * @returns {import('node:crypto').KeyObject}
 */
function _decodePrivateKey (encodedPem) {
  const pem = Buffer.from(encodedPem, 'base64').toString('utf8')

  try {
    return createPrivateKey(pem)
  } catch (error) {
    throw new Error('SIGNING_KEY is not a base64-encoded private key PEM', { cause: error })
  }
}

export { ALGORITHM, loadSigningKey }
