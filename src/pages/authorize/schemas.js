import Joi from 'joi'

import { S256 } from '../../oauth/pkce.js'

// What the UI sends to Entra's authorize endpoint (oidc.js in the UI), and
// `login_hint`, which lets a test sign in as a user without the user list.
// Anything else Entra takes, such as `prompt`, is stripped and ignored.
const authorizeQuerySchema = Joi.object({
  client_id: Joi.string().required(),
  response_type: Joi.string().valid('code').required()
    .messages({ 'any.only': 'response_type must be "code": the stub supports only the authorization code flow' }),
  redirect_uri: Joi.string().required(),
  scope: Joi.string().pattern(/(^| )openid( |$)/).required()
    .messages({ 'string.pattern.base': 'scope must include openid' }),
  state: Joi.string(),
  nonce: Joi.string(),
  response_mode: Joi.string().valid('query', 'form_post').default('query'),
  code_challenge: Joi.string().pattern(/^[A-Za-z0-9_-]{43}$/)
    .messages({ 'string.pattern.base': 'code_challenge must be a base64url SHA-256 hash' }),
  code_challenge_method: Joi.when('code_challenge', {
    is: Joi.exist(),
    then: Joi.string().valid(S256).required(),
    otherwise: Joi.forbidden()
  }).messages({ 'any.only': 'code_challenge_method must be S256' }),
  login_hint: Joi.string()
}).options({ stripUnknown: true })

// The user list's form: the button pressed names the user.
const chooseUserPayloadSchema = Joi.object({
  username: Joi.string().allow('')
}).options({ stripUnknown: true })

export { authorizeQuerySchema, chooseUserPayloadSchema }
