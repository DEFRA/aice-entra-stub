import { verifiesChallenge } from '../../../src/oauth/pkce.js'

// The challenge was worked out apart from the code under test, with
// `printf '%s' "$VERIFIER" | openssl dgst -sha256 -binary | openssl base64 -A`
// and its base64 made URL-safe without padding.
const VERIFIER = 'fixed-test-verifier-0123456789-abcdefghijklmnop'
const CHALLENGE = 'Zctgb_WsFRTMehVYC432wtHzB1AqA1ziKPhaJqfqd3k'

test('accepts the verifier that answers the challenge', () => {
  expect(verifiesChallenge(CHALLENGE, VERIFIER)).toBe(true)
})

test.each([
  ['another verifier', 'another-verifier-that-is-long-enough-to-be-a-real-one'],
  ['the challenge itself', CHALLENGE],
  ['no verifier', undefined]
])('refuses %s', (_case, verifier) => {
  expect(verifiesChallenge(CHALLENGE, verifier)).toBe(false)
})
