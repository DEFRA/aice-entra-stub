import { jwtVerify, SignJWT } from 'jose'

import { config } from '../config/config.js'
import { STUB_TENANT_ID } from '../constants/tenant.js'
import { ALGORITHM } from './signing-key.js'

// Codes and refresh tokens carry everything the token endpoint needs, signed,
// so any instance can redeem one and a restart loses nothing. Each has its
// own `typ`, and its audience is the token endpoint, so neither can pass for
// an ID token, nor one for the other.
const CODE_JWT_TYPE = 'stub-code+jwt'
const REFRESH_JWT_TYPE = 'stub-refresh+jwt'

// Entra's codes last about 10 minutes.
const CODE_LIFETIME_SECONDS = 600

// Tokens are valid from a few minutes before they are issued, and the stub
// allows a minute's difference when it reads its own codes back. The UI
// allows no clock skew (@hapi/jwt's default) and compares whole seconds, so
// a token valid only from this second would fail now and then on a UI whose
// clock is a moment behind the stub's.
const NOT_BEFORE_ALLOWANCE_SECONDS = 300
const CLOCK_TOLERANCE_SECONDS = 60

// Microsoft Graph's application ID: the audience of the access token Entra
// issues for the UI's `User.Read` scope.
const GRAPH_AUDIENCE = '00000003-0000-0000-c000-000000000000'

const OIDC_SCOPES = new Set(['openid', 'profile', 'email', 'offline_access'])

/**
 * The issuer of the stub's tokens for a tenant, as Entra's v2.0 endpoint
 * names it. The UI checks the ID token's `iss` against
 * `{ENTRA_AUTHORITY_HOST}/{ENTRA_TENANT_ID}/v2.0`.
 *
 * @param {string} tenant
 * @returns {string}
 */
function issuerFor (tenant) {
  return `${config.get('publicUrl')}/${tenant}/v2.0`
}

/**
 * @param {string} tenant
 * @returns {string}
 */
function tokenEndpointFor (tenant) {
  return `${config.get('publicUrl')}/${tenant}/oauth2/v2.0/token`
}

/**
 * An authorization code for a user's sign-in, holding what the token
 * request must match.
 *
 * @param {import('./signing-key.js').SigningKey} signingKey
 * @param {object} params
 * @param {string} params.tenant
 * @param {{ id: string }} params.user
 * @param {string} params.clientId
 * @param {string} params.redirectUri
 * @param {string} params.scope
 * @param {string} [params.nonce]
 * @param {string} [params.codeChallenge] - the PKCE S256 challenge
 * @returns {Promise<string>}
 */
async function createAuthorizationCode (signingKey, params) {
  const {
    tenant, user, clientId, redirectUri, scope, nonce, codeChallenge
  } = params

  return _sign(signingKey, {
    claims: {
      client_id: clientId,
      redirect_uri: redirectUri,
      scope,
      ...(nonce && { nonce }),
      ...(codeChallenge && { code_challenge: codeChallenge })
    },
    type: CODE_JWT_TYPE,
    tenant,
    subject: user.id,
    audience: tokenEndpointFor(tenant),
    lifetimeSeconds: CODE_LIFETIME_SECONDS
  })
}

/**
 * The claims of a code the stub issued for this tenant.
 *
 * @param {import('./signing-key.js').SigningKey} signingKey
 * @param {string} code
 * @param {string} tenant
 * @returns {Promise<import('jose').JWTPayload>}
 * @throws {Error} If the code is not one, has expired, or is for another tenant
 */
async function readAuthorizationCode (signingKey, code, tenant) {
  return _verify(signingKey, code, { type: CODE_JWT_TYPE, tenant })
}

/**
 * The claims of a refresh token the stub issued for this tenant.
 *
 * @param {import('./signing-key.js').SigningKey} signingKey
 * @param {string} refreshToken
 * @param {string} tenant
 * @returns {Promise<import('jose').JWTPayload>}
 * @throws {Error} If the token is not one, has expired, or is for another
 *   tenant
 */
async function readRefreshToken (signingKey, refreshToken, tenant) {
  return _verify(signingKey, refreshToken, { type: REFRESH_JWT_TYPE, tenant })
}

/**
 * The token endpoint's response for a user, in the shape Entra's has: an
 * access token, an ID token, and a refresh token when `offline_access` was
 * asked for.
 *
 * @param {import('./signing-key.js').SigningKey} signingKey
 * @param {object} params
 * @param {string} params.tenant
 * @param {import('../clients/store.js').StubUser} params.user
 * @param {string} params.clientId
 * @param {string} params.scope - the scopes the sign-in asked for
 * @param {string} [params.nonce] - the sign-in's nonce; none on a refresh
 * @returns {Promise<object>}
 */
async function issueTokens (signingKey, params) {
  const { tenant, user, clientId, scope, nonce } = params
  const lifetimeSeconds = config.get('tokens.lifetimeSeconds')
  const scopes = scope.split(' ')
  const userClaims = _userClaims(user)

  const [accessToken, idToken, refreshToken] = await Promise.all([
    _sign(signingKey, {
      claims: {
        ...userClaims,
        scp: scopes.filter((s) => !OIDC_SCOPES.has(s)).join(' '),
        azp: clientId
      },
      tenant,
      subject: user.id,
      audience: GRAPH_AUDIENCE,
      lifetimeSeconds
    }),
    _sign(signingKey, {
      claims: {
        ...userClaims,
        email: user.username,
        ...(nonce && { nonce })
      },
      tenant,
      subject: user.id,
      audience: clientId,
      lifetimeSeconds
    }),
    _refreshTokenFor(signingKey, { tenant, user, clientId, scope, scopes })
  ])

  return {
    token_type: 'Bearer',
    scope,
    expires_in: lifetimeSeconds,
    ext_expires_in: lifetimeSeconds,
    access_token: accessToken,
    id_token: idToken,
    ...(refreshToken && { refresh_token: refreshToken })
  }
}

/**
 * @private
 * A refresh token, only when the sign-in asked for `offline_access`.
 *
 * @param {import('./signing-key.js').SigningKey} signingKey
 * @param {object} params - as `issueTokens` takes them, with `scopes` split
 * @returns {Promise<string | null>}
 */
async function _refreshTokenFor (signingKey, params) {
  const { tenant, user, clientId, scope, scopes } = params

  if (!scopes.includes('offline_access')) {
    return null
  }

  return _sign(signingKey, {
    claims: { client_id: clientId, scope },
    type: REFRESH_JWT_TYPE,
    tenant,
    subject: user.id,
    audience: tokenEndpointFor(tenant),
    lifetimeSeconds: config.get('tokens.refreshLifetimeSeconds')
  })
}

/**
 * @private
 * The claims Entra puts in both tokens about the user. Entra leaves `roles`
 * out when the user has none, so the stub does too.
 *
 * @param {import('../clients/store.js').StubUser} user
 * @returns {object}
 */
function _userClaims (user) {
  return {
    oid: user.id,
    tid: STUB_TENANT_ID,
    name: user.name,
    preferred_username: user.username,
    ...(user.roles.length > 0 && { roles: [...user.roles] }),
    ver: '2.0'
  }
}

/**
 * @private
 * @param {import('./signing-key.js').SigningKey} signingKey
 * @param {object} params
 * @param {object} params.claims
 * @param {string} [params.type] - the header's `typ`; `JWT` when not given
 * @param {string} params.tenant
 * @param {string} params.subject
 * @param {string} params.audience
 * @param {number} params.lifetimeSeconds
 * @returns {Promise<string>}
 */
async function _sign (signingKey, { claims, type = 'JWT', tenant, subject, audience, lifetimeSeconds }) {
  const now = Math.floor(Date.now() / 1000)

  return new SignJWT(claims)
    .setProtectedHeader({
      alg: ALGORITHM,
      kid: signingKey.publicJwk.kid,
      typ: type
    })
    .setIssuer(issuerFor(tenant))
    .setSubject(subject)
    .setAudience(audience)
    .setIssuedAt(now)
    .setNotBefore(now - NOT_BEFORE_ALLOWANCE_SECONDS)
    .setExpirationTime(now + lifetimeSeconds)
    .sign(signingKey.privateKey)
}

/**
 * @private
 * @param {import('./signing-key.js').SigningKey} signingKey
 * @param {string} jwt
 * @param {{ type: string, tenant: string }} expected
 * @returns {Promise<import('jose').JWTPayload>}
 */
async function _verify (signingKey, jwt, { type, tenant }) {
  const { payload } = await jwtVerify(jwt, signingKey.publicKey, {
    algorithms: [ALGORITHM],
    typ: type,
    issuer: issuerFor(tenant),
    audience: tokenEndpointFor(tenant),
    clockTolerance: CLOCK_TOLERANCE_SECONDS
  })

  return payload
}

export {
  createAuthorizationCode,
  GRAPH_AUDIENCE,
  issuerFor,
  issueTokens,
  readAuthorizationCode,
  readRefreshToken,
  tokenEndpointFor
}
