import Joi from 'joi'

// A tenant ID, as Entra takes one in its paths: a GUID, a domain such as
// contoso.onmicrosoft.com, or `common`. The stub accepts any of them and
// puts it in the issuer, so the issuer is the one the UI expects.
const tenantParamsSchema = Joi.object({
  tenant: Joi.string().pattern(/^[A-Za-z0-9.-]{1,64}$/).required()
})

export { tenantParamsSchema }
