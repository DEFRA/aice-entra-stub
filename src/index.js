import process from 'node:process'

import { createLogger } from './infra/logging/logger.js'
import { buildErrorLog } from './infra/logging/utils/build-error-log.js'
import { createServer, startServer } from './server/server.js'

try {
  await startServer(await createServer())
} catch (error) {
  createLogger().error(
    buildErrorLog(error, { type: 'stub_start_failed' }),
    `The stub could not start: ${error.message}`
  )

  process.exit(1)
}

process.on('unhandledRejection', (error) => {
  const logger = createLogger()

  logger.error(
    buildErrorLog(error, { type: 'unhandled_rejection' }),
    'Unhandled rejection'
  )

  process.exitCode = 1
})
