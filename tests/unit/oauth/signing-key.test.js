import { generateKeyPairSync } from 'node:crypto'

import { loadSigningKey } from '../../../src/oauth/signing-key.js'

function encodePem (privateKey) {
  return Buffer.from(privateKey.export({ type: 'pkcs8', format: 'pem' })).toString('base64')
}

test('gives two loads of the same key the same key ID, so instances publish one key', async () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const encoded = encodePem(privateKey)

  const first = await loadSigningKey(encoded)
  const second = await loadSigningKey(encoded)

  expect(first.publicJwk.kid).toBe(second.publicJwk.kid)
  expect(first.publicJwk).toMatchObject({ kty: 'RSA', use: 'sig', alg: 'RS256' })
  expect(first.publicJwk).not.toHaveProperty('d')
})

test('generates a different key each time when there is none', async () => {
  const first = await loadSigningKey(null)
  const second = await loadSigningKey(null)

  expect(first.publicJwk.kid).not.toBe(second.publicJwk.kid)
})

test('refuses a key that is not RSA', async () => {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })

  await expect(loadSigningKey(encodePem(privateKey)))
    .rejects.toThrow('SIGNING_KEY must be an RSA private key, not ec')
})

test('refuses a value that is not a base64-encoded PEM', async () => {
  await expect(loadSigningKey(Buffer.from('not a key').toString('base64')))
    .rejects.toThrow('SIGNING_KEY is not a base64-encoded private key PEM')
})
