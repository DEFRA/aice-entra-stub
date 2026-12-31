import { PATHS } from '../../constants/paths.js'
import { tenantParamsSchema } from '../../oauth/schemas.js'
import * as controller from './controller.js'
import { logoutQuerySchema } from './schemas.js'

const routes = [
  {
    method: 'GET',
    path: PATHS.logout,
    options: {
      validate: {
        params: tenantParamsSchema,
        query: logoutQuerySchema
      }
    },
    handler: controller.signOut
  }
]

export { routes }
