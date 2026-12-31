import { createHash } from 'node:crypto'

import { GetObjectCommand } from '@aws-sdk/client-s3'

import { buildErrorLog, buildEventLog } from '../infra/logging/utils/build-error-log.js'
import { validateClientsDocument } from './schema.js'

/**
 * One of a client's users.
 *
 * @typedef {object} StubUser
 * @property {string} id - the object ID, sent as `oid` and `sub`
 * @property {string} username - sent as `preferred_username` and `email`
 * @property {string} name
 * @property {readonly string[]} roles - the client's app roles
 */

/**
 * A service the stub signs users in to, as an app registration is to Entra.
 *
 * @typedef {object} StubClient
 * @property {string} clientId
 * @property {string} name
 * @property {string} service - the CDP service its assertions come from
 * @property {readonly string[]} redirectUris
 * @property {readonly string[]} redirectOrigins
 * @property {string} [secret] - local runs only
 * @property {readonly StubUser[]} users
 */

/**
 * The clients, read from the clients file in S3 and read again every
 * `refreshSeconds`, so a client can be added or changed without a restart.
 *
 * `load` must succeed before the server starts: without clients nobody can
 * sign in. After that, a read that fails, or a file that is not valid, keeps
 * the clients the stub has and logs why, so a bad edit does not stop sign-in.
 *
 * Reads happen in the background: a request is answered from the clients
 * the stub has, and only starts a read if they are older than
 * `refreshSeconds`.
 */
class ClientStore {
  /** @type {Map<string, StubClient>} */
  #clients = new Map()
  #loadedAt = 0
  #refreshInFlight = null

  /**
   * @param {object} options
   * @param {import('@aws-sdk/client-s3').S3Client} options.s3Client
   * @param {string} options.bucket
   * @param {string} options.key
   * @param {number} options.refreshSeconds
   * @param {boolean} options.allowSecrets - whether clients may have
   *   secrets, which is so only locally
   * @param {import('pino').Logger} options.logger
   */
  constructor (options) {
    const {
      s3Client, bucket, key, refreshSeconds, allowSecrets, logger
    } = options

    this.s3Client = s3Client
    this.bucket = bucket
    this.key = key
    this.refreshMs = refreshSeconds * 1000
    this.allowSecrets = allowSecrets
    this.logger = logger
  }

  /**
   * Reads the clients file.
   *
   * @returns {Promise<void>}
   * @throws {Error} If it cannot be read or is not valid
   */
  async load () {
    const document = await this.#read()
    const { clients } = validateClientsDocument(document, {
      allowSecrets: this.allowSecrets
    })

    this.#clients = new Map(
      clients.map((client) => [client.clientId, _toStubClient(client)])
    )
    this.#loadedAt = Date.now()

    this.logger.info(
      buildEventLog({ type: 'stub_clients_loaded' }),
      `Loaded ${clients.length} clients from s3://${this.bucket}/${this.key}`
    )
  }

  /**
   * The client with this ID.
   *
   * @param {string} [clientId]
   * @returns {StubClient | undefined}
   */
  find (clientId) {
    this.#refreshIfStale()

    return this.#clients.get(clientId)
  }

  /**
   * Every client's redirect origins: where signing out may send the browser
   * back to.
   *
   * @returns {string[]}
   */
  redirectOrigins () {
    this.#refreshIfStale()

    const origins = [...this.#clients.values()]
      .flatMap((client) => client.redirectOrigins)

    return [...new Set(origins)]
  }

  /**
   * Waits for a read already under way. For tests.
   *
   * @returns {Promise<void>}
   */
  async settled () {
    await this.#refreshInFlight
  }

  #refreshIfStale () {
    if (Date.now() - this.#loadedAt < this.refreshMs) {
      return
    }

    this.#refreshInFlight ??= this.load()
      .catch((error) => {
        // Tried again after refreshSeconds, not on the next request: under
        // load, that would read the file for every request while it is bad.
        this.#loadedAt = Date.now()
        this.logger.error(
          buildErrorLog(error, { type: 'stub_clients_refresh_failed' }),
          `Kept the clients the stub has: ${error.message}`
        )
      })
      .finally(() => {
        this.#refreshInFlight = null
      })
  }

  async #read () {
    const location = `s3://${this.bucket}/${this.key}`

    try {
      const response = await this.s3Client.send(new GetObjectCommand({
        Bucket: this.bucket,
        Key: this.key
      }))

      return JSON.parse(await response.Body.transformToString())
    } catch (error) {
      throw new Error(`Could not read the clients file ${location}: ${error.message}`, { cause: error })
    }
  }
}

/**
 * @private
 * @param {object} client - a validated entry from the clients file
 * @returns {StubClient}
 */
function _toStubClient (client) {
  const users = client.users.map((user) => Object.freeze({
    id: _objectIdFor(user.username),
    username: user.username.toLowerCase(),
    name: user.name,
    roles: Object.freeze([...user.roles])
  }))
  const origins = client.redirectUris.map((uri) => new URL(uri).origin)

  return Object.freeze({
    clientId: client.clientId,
    name: client.name,
    service: client.service,
    redirectUris: Object.freeze([...client.redirectUris]),
    redirectOrigins: Object.freeze([...new Set(origins)]),
    ...(client.secret && { secret: client.secret }),
    users: Object.freeze(users)
  })
}

/**
 * @private
 * A user's object ID, worked out from their username, so it is the same on
 * every instance, after every restart, and in every client that lists them:
 * the same user every time to the services they sign in to. In UUID form, as
 * Entra's are (version 8, for a custom UUID).
 *
 * @param {string} username
 * @returns {string}
 */
function _objectIdFor (username) {
  const hex = createHash('sha256')
    .update(`entra-stub:${username.toLowerCase()}`)
    .digest('hex')
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16)

  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `8${hex.slice(13, 16)}`,
    `${variant}${hex.slice(17, 20)}`,
    hex.slice(20, 32)
  ].join('-')
}

/**
 * The user with a username in a client, ignoring case as Entra does.
 *
 * @param {StubClient} client
 * @param {string} [username]
 * @returns {StubUser | undefined}
 */
function findUserByUsername (client, username) {
  const wanted = username?.toLowerCase()

  return client.users.find((user) => user.username === wanted)
}

/**
 * The user with an object ID in a client.
 *
 * @param {StubClient} client
 * @param {string} [id]
 * @returns {StubUser | undefined}
 */
function findUserById (client, id) {
  return client.users.find((user) => user.id === id)
}

export { ClientStore, findUserById, findUserByUsername }
