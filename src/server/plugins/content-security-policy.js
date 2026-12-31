import Blankie from 'blankie'

const POLICY = Object.freeze({
  // The hash allows the GOV.UK Frontend script that its Nunjucks template
  // puts inline:
  // https://frontend.design-system.service.gov.uk/import-javascript/#if-our-inline-javascript-snippet-is-blocked-by-a-content-security-policy
  defaultSrc: ['self'],
  fontSrc: ['self', 'data:'],
  connectSrc: ['self'],
  mediaSrc: ['self'],
  styleSrc: ['self'],
  scriptSrc: [
    'self',
    "'sha256-GUQ5ad8JK5KmEWmROf3LZd9ge94daqNvd8xy9YS1iDw='"
  ],
  imgSrc: ['self', 'data:'],
  frameSrc: ['none'],
  objectSrc: ['none'],
  frameAncestors: ['none'],
  formAction: ['self'],
  manifestSrc: ['self'],
  generateNonces: false
})

/**
 * Manage content security policies.
 *
 * Set for each request, so `form-action` lets a sign-in's form post the code
 * to the one client signing in: the authorize page puts its origin in
 * `request.app.formActionOrigin`. Clients change while the stub runs, so
 * the policy cannot list them all at start-up.
 *
 * @satisfies {import('@hapi/hapi').Plugin}
 */
const contentSecurityPolicy = {
  plugin: Blankie,
  options: _policyFor
}

/**
 * @private
 * @param {import('@hapi/hapi').Request} request
 * @returns {object} blankie's options for the request
 */
function _policyFor (request) {
  const origin = request.app.formActionOrigin

  return {
    ...POLICY,
    formAction: origin ? [...POLICY.formAction, origin] : POLICY.formAction
  }
}

export { contentSecurityPolicy }
