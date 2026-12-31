import { statusCodes } from '../constants/status-codes.js'

/**
 * Health check controller
 *
 * @param {import('@hapi/hapi').Request} _request - Hapi request object
 * @param {import('@hapi/hapi').ResponseToolkit} h - Hapi response toolkit
 *
 * @returns {import('@hapi/hapi').ResponseObject}
 */
function healthCheck (_request, h) {
  return h.response({ message: 'success' }).code(statusCodes.HTTP_STATUS_OK)
}

export { healthCheck }
