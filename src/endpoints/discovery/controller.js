import { config } from '../../config/config.js'
import { PATHS, pathFor } from '../../constants/paths.js'
import { issuerFor } from '../../oauth/tokens.js'

/**
 * GET {tenant}/v2.0/.well-known/openid-configuration. The stub's OpenID
 * Connect discovery document. The UI does not read it, but other OIDC
 * clients, and anyone finding out what the stub supports, can.
 *
 * @param {import('@hapi/hapi').Request} request
 * @returns {object}
 */
function discovery (request) {
  const { tenant } = request.params
  const endpoint = (path) => `${config.get('publicUrl')}${pathFor(path, tenant)}`

  return {
    issuer: issuerFor(tenant),
    authorization_endpoint: endpoint(PATHS.authorize),
    token_endpoint: endpoint(PATHS.token),
    end_session_endpoint: endpoint(PATHS.logout),
    jwks_uri: endpoint(PATHS.keys),
    response_types_supported: ['code'],
    response_modes_supported: ['query', 'form_post'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    subject_types_supported: ['pairwise'],
    id_token_signing_alg_values_supported: ['RS256'],
    scopes_supported: ['openid', 'profile', 'email', 'offline_access'],
    token_endpoint_auth_methods_supported: ['client_secret_post', 'private_key_jwt'],
    code_challenge_methods_supported: ['S256'],
    claims_supported: [
      'sub', 'iss', 'aud', 'exp', 'iat', 'nbf', 'nonce',
      'oid', 'tid', 'name', 'preferred_username', 'email', 'roles', 'ver'
    ]
  }
}

export { discovery }
