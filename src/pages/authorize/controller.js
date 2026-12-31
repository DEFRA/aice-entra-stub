import Boom from '@hapi/boom'

import { findUserByUsername } from '../../clients/store.js'
import { statusCodes } from '../../constants/status-codes.js'
import { buildEventLog } from '../../infra/logging/utils/build-error-log.js'
import { createAuthorizationCode } from '../../oauth/tokens.js'

const PAGE_TITLE = 'Choose a user to sign in as'

const UNKNOWN_USER_MESSAGE = 'Choose one of the users'

/**
 * GET {tenant}/oauth2/v2.0/authorize. Shows the users to sign in as, or,
 * when `login_hint` names one, signs in as them at once.
 *
 * @param {import('@hapi/hapi').Request} request
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @returns {Promise<import('@hapi/hapi').ResponseObject>}
 */
async function showUsers (request, h) {
  const client = _registeredClient(request)
  const hinted = findUserByUsername(client, request.query.login_hint)

  if (hinted) {
    return _completeSignIn(request, h, hinted)
  }

  return _usersView(h, client)
}

/**
 * POST {tenant}/oauth2/v2.0/authorize. Signs in as the user chosen from the
 * list, or shows the list again if there is no such user.
 *
 * @param {import('@hapi/hapi').Request} request
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @returns {Promise<import('@hapi/hapi').ResponseObject>}
 */
async function chooseUser (request, h) {
  const client = _registeredClient(request)
  const user = findUserByUsername(client, request.payload?.username)

  if (!user) {
    const errorList = [{ text: UNKNOWN_USER_MESSAGE, href: '#users' }]

    return _usersView(h, client, { errorList })
      .code(statusCodes.HTTP_STATUS_BAD_REQUEST)
  }

  return _completeSignIn(request, h, user)
}

/**
 * The `failAction` for the authorize endpoint's query: shows the error page
 * with what is wrong, as Entra shows its own error page for a bad request.
 *
 * @param {import('@hapi/hapi').Request} _request
 * @param {import('@hapi/hapi').ResponseToolkit} _h
 * @param {Error} error - Joi's validation error
 * @throws {Boom.Boom} always
 */
function rejectInvalidQuery (_request, _h, error) {
  throw Boom.badRequest(error.message)
}

/**
 * @private
 * The client signing in. Refuses an unknown client, or a sign-in sending the
 * user anywhere but the client's own redirect URIs, compared whole as Entra
 * compares them: the code would go wherever it says.
 *
 * @param {import('@hapi/hapi').Request} request
 * @returns {import('../../clients/store.js').StubClient}
 * @throws {Boom.Boom} 400 when either is not registered
 */
function _registeredClient (request) {
  const { client_id: clientId, redirect_uri: redirectUri } = request.query
  const client = request.server.app.clients.find(clientId)

  if (!client) {
    throw Boom.badRequest(`client_id "${clientId}" is not in the stub's clients file`)
  }

  if (!client.redirectUris.includes(redirectUri)) {
    throw Boom.badRequest(`redirect_uri "${redirectUri}" is not one of ${client.clientId}'s redirect URIs`)
  }

  return client
}

/**
 * @private
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @param {import('../../clients/store.js').StubClient} client
 * @param {{ errorList?: { text: string, href: string }[] }} [errors]
 * @returns {import('@hapi/hapi').ResponseObject}
 */
function _usersView (h, client, { errorList } = {}) {
  return h.view('authorize/authorize', {
    pageTitle: errorList ? `Error: ${PAGE_TITLE}` : PAGE_TITLE,
    heading: PAGE_TITLE,
    clientName: client.name,
    users: client.users,
    errorList
  })
}

/**
 * @private
 * Issues a code for the user and returns it to the client as the sign-in
 * asked: posted by a form (`form_post`, as the UI asks) or in the redirect's
 * query.
 *
 * @param {import('@hapi/hapi').Request} request
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @param {import('../../clients/store.js').StubUser} user
 * @returns {Promise<import('@hapi/hapi').ResponseObject>}
 */
async function _completeSignIn (request, h, user) {
  const { query, params } = request

  const code = await createAuthorizationCode(request.server.app.signingKey, {
    tenant: params.tenant,
    user,
    clientId: query.client_id,
    redirectUri: query.redirect_uri,
    scope: query.scope,
    nonce: query.nonce,
    codeChallenge: query.code_challenge
  })

  request.logger.info(
    buildEventLog({ type: 'stub_sign_in', action: query.response_mode }),
    `Signed in to ${query.client_id} as ${user.username}`
  )

  const fields = { code, ...(query.state && { state: query.state }) }

  if (query.response_mode === 'form_post') {
    // The page's form may post only to the client's origin: the
    // content-security-policy plugin reads this.
    request.app.formActionOrigin = new URL(query.redirect_uri).origin

    return h
      .view('authorize/form-post', {
        pageTitle: 'Signing you in',
        action: query.redirect_uri,
        fields,
        user
      })
      .header('Cache-Control', 'no-store')
  }

  const redirect = new URL(query.redirect_uri)

  for (const [name, value] of Object.entries(fields)) {
    redirect.searchParams.set(name, value)
  }

  return h.redirect(redirect.toString())
}

export { chooseUser, rejectInvalidQuery, showUsers }
