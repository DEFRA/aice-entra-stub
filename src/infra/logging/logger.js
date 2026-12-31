import pino from 'pino'

import { options as loggerOptions } from './options.js'

const logger = pino(loggerOptions)

/**
 * The service's logger, outside a request. In a handler, use
 * `request.logger`, which carries the request's trace ID.
 *
 * @returns {import('pino').Logger}
 */
function createLogger () {
  return logger
}

export { createLogger }
