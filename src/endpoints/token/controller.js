import { findUserById } from '../../clients/store.js'
import { statusCodes } from '../../constants/status-codes.js'
import { buildEventLog } from '../../infra/logging/utils/build-error-log.js'
import { authenticateClient } from '../../oauth/client.js'
import { verifiesChallenge } from '../../oauth/pkce.js'
import {
  issueTokens,
  readAuthorizationCode,
  readRefreshToken
} from '../../oauth/tokens.js'

const GRANT_TYPES = Object.freeze({
  AUTHORIZATION_CODE: 'authorization_code',
  REFRESH_TOKEN: 'refresh_token'
})

/**
 * POST {tenant}/oauth2/v2.0/token. Redeems a code or a refresh token for
 * tokens, once the client has authenticated. Errors are OAuth's JSON
 * `{ error, error_description }`, as Entra's are, so the UI tells a rejected
 * grant (`invalid_grant`) from a fault.
 *
 * @param {import('@hapi/hapi').Request} request
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @returns {Promise<import('@hapi/hapi').ResponseObject>}
 */
async function token (request, h) {
  const { payload, server } = request
  const auth = await authenticateClient(payload, server.app)

  if (!auth.ok) {
    request.logger.warn(
      {
        event: {
          type: 'stub_client_auth_failed',
          outcome: 'failure',
          reason: auth.reason
        },
        client: { id: payload.client_id }
      },
      `Client authentication failed: ${auth.reason}`
    )

    return _oauthError(h, statusCodes.HTTP_STATUS_UNAUTHORIZED, 'invalid_client', auth.reason)
  }

  if (payload.grant_type === GRANT_TYPES.AUTHORIZATION_CODE) {
    return _redeemCode(request, h, auth.client)
  }

  if (payload.grant_type === GRANT_TYPES.REFRESH_TOKEN) {
    return _redeemRefreshToken(request, h, auth.client)
  }

  return _oauthError(h, statusCodes.HTTP_STATUS_BAD_REQUEST, 'unsupported_grant_type', `grant_type "${payload.grant_type}" is not supported`)
}

/**
 * The `failAction` for the token request's form: OAuth's `invalid_request`.
 *
 * @param {import('@hapi/hapi').Request} _request
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @param {Error} error - Joi's validation error
 * @returns {import('@hapi/hapi').ResponseObject}
 */
function rejectInvalidRequest (_request, h, error) {
  return _oauthError(h, statusCodes.HTTP_STATUS_BAD_REQUEST, 'invalid_request', error.message)
    .takeover()
}

/**
 * @private
 * The authorization code grant. The code must be the stub's, unexpired, for
 * this client and redirect URI, and answered by the PKCE verifier when the
 * sign-in sent a challenge.
 *
 * A code is not single use: it holds no state, so the stub cannot tell it was
 * redeemed before. It expires after 10 minutes.
 *
 * @param {import('@hapi/hapi').Request} request
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @param {import('../../clients/store.js').StubClient} client
 * @returns {Promise<import('@hapi/hapi').ResponseObject>}
 */
async function _redeemCode (request, h, client) {
  const { payload, params: { tenant } } = request

  if (!payload.code) {
    return _invalidRequest(h, 'code is required')
  }

  let claims

  try {
    claims = await readAuthorizationCode(
      request.server.app.signingKey,
      payload.code,
      tenant
    )
  } catch (error) {
    return _invalidGrant(request, h, `The code is not valid: ${error.message}`)
  }

  const mismatch = _codeMismatch(claims, payload)

  if (mismatch) {
    return _invalidGrant(request, h, mismatch)
  }

  return _issue(request, h, client, {
    userId: claims.sub,
    scope: claims.scope,
    nonce: claims.nonce
  })
}

/**
 * @private
 * The refresh token grant. The token must be the stub's, unexpired and for
 * this client. The new tokens are for the scopes of the original sign-in.
 *
 * @param {import('@hapi/hapi').Request} request
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @param {import('../../clients/store.js').StubClient} client
 * @returns {Promise<import('@hapi/hapi').ResponseObject>}
 */
async function _redeemRefreshToken (request, h, client) {
  const { payload, params: { tenant } } = request

  if (!payload.refresh_token) {
    return _invalidRequest(h, 'refresh_token is required')
  }

  let claims

  try {
    claims = await readRefreshToken(
      request.server.app.signingKey,
      payload.refresh_token,
      tenant
    )
  } catch (error) {
    return _invalidGrant(request, h, `The refresh token is not valid: ${error.message}`)
  }

  // The client has proved who it is, so a token issued to another client is
  // refused: one service cannot redeem another's.
  if (claims.client_id !== client.clientId) {
    return _invalidGrant(request, h, 'The refresh token was issued to another client')
  }

  return _issue(request, h, client, { userId: claims.sub, scope: claims.scope })
}

/**
 * @private
 * Why a code's claims do not match the request redeeming it, or null when
 * they do.
 *
 * @param {import('jose').JWTPayload} claims
 * @param {{ client_id: string, redirect_uri?: string,
 *   code_verifier?: string }} payload
 * @returns {string | null}
 */
function _codeMismatch (claims, payload) {
  // The client has proved who it is, so a code issued to another client is
  // refused: one service cannot redeem another's.
  if (claims.client_id !== payload.client_id) {
    return 'The code was issued to another client'
  }

  if (claims.redirect_uri !== payload.redirect_uri) {
    return 'redirect_uri is not the one the code was issued for'
  }

  const challenge = claims.code_challenge

  if (challenge && !verifiesChallenge(challenge, payload.code_verifier)) {
    return 'code_verifier does not match the code_challenge'
  }

  return null
}

/**
 * @private
 * @param {import('@hapi/hapi').Request} request
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @param {import('../../clients/store.js').StubClient} client
 * @param {{ userId: string, scope: string, nonce?: string }} grant
 * @returns {Promise<import('@hapi/hapi').ResponseObject>}
 */
async function _issue (request, h, client, { userId, scope, nonce }) {
  const user = findUserById(client, userId)

  if (!user) {
    return _invalidGrant(request, h, `The user is no longer one of ${client.clientId}'s`)
  }

  const tokens = await issueTokens(request.server.app.signingKey, {
    tenant: request.params.tenant,
    user,
    clientId: client.clientId,
    scope,
    nonce
  })

  request.logger.info(
    buildEventLog({ type: 'stub_tokens_issued', action: request.payload.grant_type }),
    `Issued tokens to ${client.clientId} for ${user.username}`
  )

  return h.response(tokens)
    .header('Cache-Control', 'no-store')
    .header('Pragma', 'no-cache')
}

/**
 * @private
 * @param {import('@hapi/hapi').Request} request
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @param {string} reason
 * @returns {import('@hapi/hapi').ResponseObject}
 */
function _invalidGrant (request, h, reason) {
  request.logger.warn(
    { event: { type: 'stub_grant_rejected', outcome: 'failure', reason } },
    `Grant rejected: ${reason}`
  )

  return _oauthError(h, statusCodes.HTTP_STATUS_BAD_REQUEST, 'invalid_grant', reason)
}

/**
 * @private
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @param {string} reason
 * @returns {import('@hapi/hapi').ResponseObject}
 */
function _invalidRequest (h, reason) {
  return _oauthError(h, statusCodes.HTTP_STATUS_BAD_REQUEST, 'invalid_request', reason)
}

/**
 * @private
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @param {number} statusCode
 * @param {string} error - OAuth's error code
 * @param {string} description
 * @returns {import('@hapi/hapi').ResponseObject}
 */
function _oauthError (h, statusCode, error, description) {
  return h.response({ error, error_description: description })
    .code(statusCode)
    .header('Cache-Control', 'no-store')
}

export { rejectInvalidRequest, token }
