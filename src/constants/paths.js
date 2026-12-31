// Entra's own paths, under the tenant, because the UI builds every endpoint
// from ENTRA_AUTHORITY_HOST and ENTRA_TENANT_ID rather than reading the
// discovery document. Point the UI's authority host at the stub and every
// path it builds is one of these.
const PATHS = Object.freeze({
  authorize: '/{tenant}/oauth2/v2.0/authorize',
  token: '/{tenant}/oauth2/v2.0/token',
  logout: '/{tenant}/oauth2/v2.0/logout',
  keys: '/{tenant}/discovery/v2.0/keys',
  discovery: '/{tenant}/v2.0/.well-known/openid-configuration'
})

/**
 * A path with its tenant filled in.
 *
 * @param {string} path - One of `PATHS`
 * @param {string} tenant
 * @returns {string}
 */
function pathFor (path, tenant) {
  return path.replace('{tenant}', encodeURIComponent(tenant))
}

export { PATHS, pathFor }
