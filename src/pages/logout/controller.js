/**
 * GET {tenant}/oauth2/v2.0/logout. The stub keeps no session, so there is
 * nothing to end. Sends the browser to `post_logout_redirect_uri` when it is
 * on one of the clients' redirect origins, as Entra sends it to one
 * registered on an app registration; otherwise says the user is signed out.
 *
 * @param {import('@hapi/hapi').Request} request
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @returns {import('@hapi/hapi').ResponseObject}
 */
function signOut (request, h) {
  const target = request.query.post_logout_redirect_uri

  const origins = request.server.app.clients.redirectOrigins()

  if (target && origins.includes(_originOf(target))) {
    return h.redirect(target)
  }

  return h.view('logout/logout', {
    pageTitle: 'You have signed out',
    heading: 'You have signed out'
  })
}

/**
 * @private
 * @param {string} url
 * @returns {string | null} the URL's origin, or null if it is not a URL
 */
function _originOf (url) {
  try {
    return new URL(url).origin
  } catch {
    return null
  }
}

export { signOut }
