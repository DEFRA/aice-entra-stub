import { createHash, timingSafeEqual } from 'node:crypto'

const S256 = 'S256'

/**
 * Whether a PKCE code verifier answers the S256 challenge the sign-in sent.
 *
 * @param {string} codeChallenge
 * @param {string} [codeVerifier]
 * @returns {boolean}
 */
function verifiesChallenge (codeChallenge, codeVerifier) {
  if (!codeVerifier) {
    return false
  }

  const expected = Buffer.from(codeChallenge)
  const actual = Buffer.from(createHash('sha256').update(codeVerifier).digest('base64url'))

  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

export { S256, verifiesChallenge }
