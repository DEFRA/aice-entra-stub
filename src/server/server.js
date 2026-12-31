import path from 'node:path'

import Hapi from '@hapi/hapi'
import HapiInert from '@hapi/inert'
import Scooter from '@hapi/scooter'
import HapiPino from 'hapi-pino'

import { ClientStore } from '../clients/store.js'
import { config } from '../config/config.js'
import { getS3Client } from '../infra/aws/s3.js'
import { options as loggerOptions } from '../infra/logging/options.js'
import { AssertionVerifier } from '../oauth/assertion.js'
import { loadSigningKey } from '../oauth/signing-key.js'
import { catchAll } from './catch-all.js'
import { contentSecurityPolicy } from './plugins/content-security-policy.js'
import { pulse } from './plugins/pulse.js'
import { requestTracing } from './plugins/request-tracing.js'
import { router } from './plugins/router.js'
import { serveStaticFiles } from './plugins/serve-static-files.js'
import { viewPlugin } from './plugins/views.js'

/**
 * Creates and configures a Hapi.Server instance. What every handler uses is
 * in `server.app`: the `signingKey` tokens are signed and verified with, the
 * `clients`, read from S3 before the server is returned, and the
 * `assertions` verifier.
 *
 * @returns {Promise<Hapi.Server>} A promise representing a Hapi server instance
 * @throws {Error} If the clients file cannot be read or is not valid
 */
async function createServer () {
  const server = _buildServer()

  await server.register({
    plugin: HapiPino,
    options: loggerOptions
  })

  server.app.signingKey = await loadSigningKey(config.get('signingKey'))
  server.app.clients = new ClientStore({
    s3Client: getS3Client(),
    bucket: config.get('clients.s3Bucket'),
    key: config.get('clients.s3Key'),
    refreshSeconds: config.get('clients.refreshSeconds'),
    allowSecrets: config.get('cdpEnvironment') === 'local',
    logger: server.logger
  })
  server.app.assertions = new AssertionVerifier({
    issuer: config.get('cdpJwt.issuer'),
    jwksUri: config.get('cdpJwt.jwksUri'),
    audience: config.get('assertionAudience')
  })

  await server.app.clients.load()

  await server.register([
    requestTracing,
    pulse,
    Scooter,
    contentSecurityPolicy,
    HapiInert,
    serveStaticFiles,
    viewPlugin,
    router
  ])

  server.ext('onPreResponse', catchAll)

  return server
}

function _buildServer () {
  return Hapi.server({
    host: config.get('host'),
    port: config.get('port'),
    routes: {
      validate: {
        options: {
          abortEarly: false
        }
      },
      files: {
        relativeTo: path.resolve(config.get('root'), '.public')
      },
      security: {
        hsts: {
          maxAge: 31536000,
          includeSubDomains: true,
          preload: false
        },
        xss: 'enabled',
        noSniff: true,
        xframe: true
      }
    },
    router: {
      stripTrailingSlash: true
    },
    state: {
      strictHeader: false
    }
  })
}

/**
 * Helper function to start the Hapi server
 *
 * @param {Hapi.Server} server - The Hapi server instance to start
 *
 * @returns {Promise<void>} A promise that resolves when the server has started
 */
async function startServer (server) {
  await server.start()

  server.logger.info(
    { event: { type: 'stub_started', outcome: 'success' }, environment: config.get('cdpEnvironment') },
    `Entra ID stub started. Point each client's ENTRA_AUTHORITY_HOST at ${config.get('publicUrl')}`
  )
}

export { createServer, startServer }
