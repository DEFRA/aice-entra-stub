import path from 'node:path'
import url from 'node:url'

import convict from 'convict'

import * as formats from './formats.js'

const dirname = path.dirname(url.fileURLToPath(import.meta.url))

const oneHourSeconds = 3600
const oneDaySeconds = 86400
const oneWeekMs = 604800000

const isProduction = process.env.NODE_ENV === 'production'
const isTest = process.env.NODE_ENV === 'test'

// Where the stub may run. Anyone who can reach it can sign in as any of its
// users, so it refuses to start anywhere else, prod and ext-test included.
// An allowlist, so an environment added to CDP later is refused until it is
// added here on purpose.
const ALLOWED_ENVIRONMENTS = ['local', 'dev', 'test', 'perf-test']

convict.addFormats(formats)

const config = convict({
  serviceVersion: {
    doc: 'The service version, this variable is injected into your docker container in CDP environments',
    format: String,
    nullable: true,
    default: null,
    env: 'SERVICE_VERSION'
  },
  host: {
    doc: 'The IP address to bind',
    format: 'ipaddress',
    default: '0.0.0.0',
    env: 'HOST'
  },
  port: {
    doc: 'The port to bind. 3010 by default, so it does not collide with the UI on 3000 when both run on the host',
    format: 'port',
    default: 3010,
    env: 'PORT'
  },
  staticCacheTimeout: {
    doc: 'Static cache timeout in milliseconds',
    format: Number,
    default: oneWeekMs,
    env: 'STATIC_CACHE_TIMEOUT'
  },
  serviceName: {
    doc: 'Applications Service Name',
    format: String,
    default: 'Entra ID stub'
  },
  root: {
    doc: 'Project root',
    format: String,
    default: path.resolve(dirname, '../..')
  },
  assetPath: {
    doc: 'Asset path',
    format: String,
    default: '/public',
    env: 'ASSET_PATH'
  },
  cdpEnvironment: {
    doc: `The CDP environment the service runs in. CDP injects it. The stub refuses to start outside ${ALLOWED_ENVIRONMENTS.join(', ')}`,
    format: ALLOWED_ENVIRONMENTS,
    default: 'local',
    env: 'CDP_ENVIRONMENT'
  },
  env: {
    doc: 'The application environment',
    format: ['production', 'development', 'test'],
    default: 'development',
    env: 'NODE_ENV'
  },
  publicUrl: {
    doc: 'The origin browsers and the UI reach the stub on, e.g. https://aice-entra-stub.perf-test.cdp-int.defra.cloud. The issuer is built from it, so it must be what the UI has as ENTRA_AUTHORITY_HOST',
    format: 'origin',
    default: 'http://localhost:3010',
    env: 'PUBLIC_URL'
  },
  assertionAudience: {
    doc: 'The audience a client assertion must be for: each client\'s ENTRA_FEDERATED_AUDIENCE, as the UI calls it. Never an audience a real app registration trusts, or the client would send the stub a real credential',
    format: String,
    default: 'aice-entra-stub',
    env: 'CLIENT_ASSERTION_AUDIENCE'
  },
  cdpJwt: {
    issuer: {
      doc: 'The issuer of the AWS STS web identity tokens clients send as assertions: the account\'s STS issuer. Required outside local',
      format: String,
      default: null,
      nullable: true,
      env: 'CDP_JWT_ISSUER'
    },
    jwksUri: {
      doc: 'Where the keys that sign those tokens are published. Required outside local; unset locally, clients can only use secrets',
      format: String,
      default: null,
      nullable: true,
      env: 'CDP_JWT_JWKS_URI'
    }
  },
  clients: {
    s3Bucket: {
      doc: 'The bucket holding the clients file: each client\'s ID, CDP service, redirect URIs and users',
      format: String,
      default: 'aice-entra-stub-clients',
      env: 'CLIENTS_S3_BUCKET'
    },
    s3Key: {
      doc: 'The clients file\'s key in the bucket',
      format: String,
      default: 'clients.json',
      env: 'CLIENTS_S3_KEY'
    },
    refreshSeconds: {
      doc: 'How often the clients file is read again, so a change takes effect without a restart',
      format: 'nat',
      default: 60,
      env: 'CLIENTS_REFRESH_SECONDS'
    }
  },
  aws: {
    region: {
      doc: 'The AWS region',
      format: String,
      default: 'eu-west-2',
      env: 'AWS_REGION'
    },
    flociEndpointUrl: {
      doc: 'Floci\'s URL, to use it in place of AWS locally. Unset on CDP',
      format: String,
      default: null,
      nullable: true,
      env: 'FLOCI_ENDPOINT_URL'
    }
  },
  signingKey: {
    doc: 'The RSA private key that signs tokens, as a base64-encoded PKCS#8 PEM. Required outside local, so every instance signs with the same key; generated at start-up when it is unset locally',
    format: String,
    default: null,
    nullable: true,
    env: 'SIGNING_KEY',
    sensitive: true
  },
  tokens: {
    lifetimeSeconds: {
      doc: 'How long access and ID tokens last. The UI signs a user out when the access token expires, unless it uses refresh tokens',
      format: 'nat',
      default: oneHourSeconds,
      env: 'TOKEN_LIFETIME_SECONDS'
    },
    refreshLifetimeSeconds: {
      doc: 'How long refresh tokens last',
      format: 'nat',
      default: oneDaySeconds,
      env: 'REFRESH_TOKEN_LIFETIME_SECONDS'
    }
  },
  log: {
    enabled: {
      doc: 'Is logging enabled',
      format: Boolean,
      default: !isTest,
      env: 'LOG_ENABLED'
    },
    level: {
      doc: 'Logging level',
      format: ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'],
      default: 'info',
      env: 'LOG_LEVEL'
    },
    format: {
      doc: 'Format to output logs in.',
      format: ['ecs', 'pino-pretty'],
      default: isProduction ? 'ecs' : 'pino-pretty',
      env: 'LOG_FORMAT'
    },
    redact: {
      doc: 'Log paths to redact',
      format: Array,
      default: isProduction
        ? ['req.headers.authorization', 'req.headers.cookie', 'res.headers']
        : []
    }
  },
  tracing: {
    header: {
      doc: 'Which header to track',
      format: String,
      default: 'x-cdp-request-id',
      env: 'TRACING_HEADER'
    }
  }
})

config.validate({ allowed: 'strict' })

_assertRequiredOutsideLocal()

/**
 * @private
 * Outside local, refuses to start without a signing key or the means to
 * verify client assertions. A key generated at start-up would differ between
 * instances and change on every restart, so clients would reject tokens they
 * were given a moment ago. Without CDP's keys, no client could authenticate:
 * secrets are for local runs only.
 */
function _assertRequiredOutsideLocal () {
  const environment = config.get('cdpEnvironment')

  if (environment === 'local') {
    return
  }

  const required = {
    SIGNING_KEY: config.get('signingKey'),
    CDP_JWT_ISSUER: config.get('cdpJwt.issuer'),
    CDP_JWT_JWKS_URI: config.get('cdpJwt.jwksUri')
  }

  for (const [name, value] of Object.entries(required)) {
    if (!value) {
      throw new Error(`${name} is required when CDP_ENVIRONMENT is "${environment}"`)
    }
  }
}

export { ALLOWED_ENVIRONMENTS, config }
