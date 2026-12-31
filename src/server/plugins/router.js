import { routes as discoveryRoutes } from '../../endpoints/discovery/routes.js'
import { routes as keysRoutes } from '../../endpoints/keys/routes.js'
import { routes as tokenRoutes } from '../../endpoints/token/routes.js'
import { router as healthRouter } from '../../health-probe/router.js'
import { routes as authorizeRoutes } from '../../pages/authorize/routes.js'
import { routes as logoutRoutes } from '../../pages/logout/routes.js'

const router = {
  plugin: {
    name: 'router',
    async register (server) {
      await server.register(healthRouter)

      server.route([
        ...authorizeRoutes,
        ...tokenRoutes,
        ...logoutRoutes,
        ...keysRoutes,
        ...discoveryRoutes
      ])
    }
  }
}

export { router }
