import Https from 'node:https'

import { S3Client } from '@aws-sdk/client-s3'

import { config } from '../../config/config.js'
import { createLogger } from '../logging/logger.js'

// As the hub's API and search services set their S3 clients: each call has
// 2.5 seconds to connect and 2.5 to answer, and a failure that can be
// retried (throttling, timeouts, 5xx) is tried once more.
const TIMEOUT_MS = 2500
const ATTEMPTS = 2

let client = null

/**
 * The process's one S3 client, built on first use.
 *
 * Against floci when `FLOCI_ENDPOINT_URL` is set, as locally; otherwise
 * AWS, with the SDK's own credentials (the ECS task role on CDP). It uses
 * Node's global https agent, which `NODE_USE_ENV_PROXY` points at CDP's
 * egress proxy: the SDK's own agent would bypass it.
 *
 * @returns {S3Client}
 */
function getS3Client () {
  if (client) {
    return client
  }

  const endpoint = config.get('aws.flociEndpointUrl')

  createLogger().info(
    `Creating S3 client${endpoint ? ` against ${endpoint}` : ''}`
  )

  client = new S3Client({
    region: config.get('aws.region'),
    maxAttempts: ATTEMPTS,
    retryMode: 'standard',
    requestHandler: {
      httpsAgent: Https.globalAgent,
      connectionTimeout: TIMEOUT_MS,
      requestTimeout: TIMEOUT_MS
    },
    ...(endpoint && { endpoint, forcePathStyle: true })
  })

  return client
}

export { getS3Client }
