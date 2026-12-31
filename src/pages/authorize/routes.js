import { PATHS } from '../../constants/paths.js'
import { tenantParamsSchema } from '../../oauth/schemas.js'
import * as controller from './controller.js'
import { authorizeQuerySchema, chooseUserPayloadSchema } from './schemas.js'

const validate = {
  params: tenantParamsSchema,
  query: authorizeQuerySchema,
  failAction: controller.rejectInvalidQuery
}

const routes = [
  {
    method: 'GET',
    path: PATHS.authorize,
    options: { validate },
    handler: controller.showUsers
  },
  {
    method: 'POST',
    path: PATHS.authorize,
    options: {
      validate: { ...validate, payload: chooseUserPayloadSchema }
    },
    handler: controller.chooseUser
  }
]

export { routes }
