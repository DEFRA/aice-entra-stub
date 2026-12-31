import { PATHS } from '../../constants/paths.js'
import { tenantParamsSchema } from '../../oauth/schemas.js'
import * as controller from './controller.js'
import { tokenPayloadSchema } from './schemas.js'

const routes = [
  {
    method: 'POST',
    path: PATHS.token,
    options: {
      validate: {
        params: tenantParamsSchema,
        payload: tokenPayloadSchema,
        failAction: controller.rejectInvalidRequest
      }
    },
    handler: controller.token
  }
]

export { routes }
