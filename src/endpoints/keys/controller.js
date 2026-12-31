/**
 * GET {tenant}/discovery/v2.0/keys. The public key the stub's tokens are
 * signed with, as a JSON Web Key Set. The UI fetches it to check ID tokens.
 *
 * @param {import('@hapi/hapi').Request} request
 * @returns {{ keys: object[] }}
 */
function keys (request) {
  return { keys: [request.server.app.signingKey.publicJwk] }
}

export { keys }
