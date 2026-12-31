import Joi from 'joi'

// A token request's form fields, for either grant. Which ones a grant needs
// is checked by the controller, so a missing one gets the error Entra gives.
const tokenPayloadSchema = Joi.object({
  grant_type: Joi.string().required(),
  client_id: Joi.string().required(),
  client_secret: Joi.string(),
  client_assertion_type: Joi.string(),
  client_assertion: Joi.string(),
  code: Joi.string(),
  redirect_uri: Joi.string(),
  code_verifier: Joi.string(),
  refresh_token: Joi.string(),
  scope: Joi.string()
}).options({ stripUnknown: true })

export { tokenPayloadSchema }
