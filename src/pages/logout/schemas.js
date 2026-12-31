import Joi from 'joi'

const logoutQuerySchema = Joi.object({
  post_logout_redirect_uri: Joi.string()
}).options({ stripUnknown: true })

export { logoutQuerySchema }
