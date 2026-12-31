import { PATHS } from '../../constants/paths.js'
import { tenantParamsSchema } from '../../oauth/schemas.js'
import * as controller from './controller.js'

const routes = [
  {
    method: 'GET',
    path: PATHS.discovery,
    options: {
      validate: { params: tenantParamsSchema }
    },
    handler: controller.discovery
  }
]

export { routes }
