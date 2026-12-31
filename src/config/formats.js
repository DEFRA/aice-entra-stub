import isIP from 'validator/lib/isIP.js'
import isURL from 'validator/lib/isURL.js'

/**
 * @param {boolean} assertion
 * @param {string} message
 * @throws {Error} With the message, if the assertion is false
 */
function assert (assertion, message) {
  if (!assertion) {
    throw new Error(message)
  }
}

const ipaddress = {
  name: 'ipaddress',
  coerce: (v) => v.toString(),
  validate: function (x) {
    assert(isIP(x), 'must be an IP address')
  }
}

// An origin and nothing after it, because the stub adds its own paths: the
// issuer and every endpoint start with it.
const origin = {
  name: 'origin',
  coerce: (v) => v.toString(),
  validate: function (x) {
    assert(
      isURL(x, { require_tld: false, protocols: ['http', 'https'] }),
      'must be a URL'
    )
    assert(new URL(x).origin === x, 'must be an origin, with no path or trailing slash')
  }
}

// Each one is compared with the redirect_uri a sign-in sends, as Entra
// compares them with the app registration's, so each must be a whole URL.
export { ipaddress, origin }
