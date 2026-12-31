import { statusCodes } from '../constants/status-codes.js'
import { buildErrorLog } from '../infra/logging/utils/build-error-log.js'

const DEFAULT_BOOM_500_MESSAGE = 'An internal server error occurred'

const STATUS_CODE_MESSAGES = {
  [statusCodes.HTTP_STATUS_NOT_FOUND]: 'Page not found',
  [statusCodes.HTTP_STATUS_FORBIDDEN]: 'Forbidden',
  [statusCodes.HTTP_STATUS_UNAUTHORIZED]: 'Unauthorized',
  [statusCodes.HTTP_STATUS_BAD_REQUEST]: 'Bad Request'
}

/**
 * The message a Boom error page shows: its own message when one was given,
 * otherwise a generic one for its status.
 *
 * @param {import('@hapi/boom').Boom} boom
 * @returns {string}
 */
function statusCodeMessage (boom) {
  const { payload } = boom.output
  const { error, message, statusCode } = payload

  // A bad request's message says what is wrong with it, which is what a
  // tester needs; hapi hides it in the payload, so take it from the error.
  if (statusCode === statusCodes.HTTP_STATUS_BAD_REQUEST && boom.message) {
    return boom.message
  }

  if (error !== message && message !== DEFAULT_BOOM_500_MESSAGE) {
    return message
  }

  return STATUS_CODE_MESSAGES[statusCode] ?? 'Something went wrong'
}

/**
 * Renders any error as the error page.
 *
 * @param {import('@hapi/hapi').Request} request
 * @param {import('@hapi/hapi').ResponseToolkit} h
 * @returns {import('@hapi/hapi').Lifecycle.ReturnValue}
 */
function catchAll (request, h) {
  const { response } = request

  if (!('isBoom' in response)) {
    return h.continue
  }

  const { payload } = response.output

  const errorMessage = statusCodeMessage(response)

  if (payload.statusCode >= statusCodes.HTTP_STATUS_INTERNAL_SERVER_ERROR) {
    request.logger.error(
      buildErrorLog(response, { type: 'internal_server_error' }),
      'Internal server error'
    )
  }

  return h
    .view('common/error', {
      pageTitle: errorMessage,
      heading: payload.statusCode,
      message: errorMessage
    })
    .code(payload.statusCode)
}

export { catchAll, statusCodeMessage }
