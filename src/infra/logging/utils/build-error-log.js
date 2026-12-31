/**
 * The ECS fields for a failure: the event, marked as failed, and the error.
 *
 * @param {Error | object} error
 * @param {object} event - ECS event fields, such as `type`
 * @returns {object}
 */
const buildErrorLog = (error, event) => ({
  event: { ...event, outcome: 'failure' },
  error: {
    code: error?.code ?? error?.status,
    message: error?.message,
    stack_trace: error?.stack,
    type: error?.name ?? 'Error'
  }
})

/**
 * The ECS fields for an event that succeeded.
 *
 * @param {object} event - ECS event fields, such as `type`
 * @returns {object}
 */
const buildEventLog = (event) => ({
  event: { outcome: 'success', ...event }
})

export { buildErrorLog, buildEventLog }
