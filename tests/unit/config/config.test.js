import { generateKeyPairSync } from 'node:crypto'

/**
 * Loads the config afresh, as it is built when its module loads, with these
 * environment variables. A variable given as `undefined` is unset.
 *
 * @param {Record<string, string | undefined>} env
 * @returns {Promise<typeof import('../../../src/config/config.js')>}
 */
async function loadConfig (env) {
  vi.resetModules()

  for (const [name, value] of Object.entries(env)) {
    vi.stubEnv(name, value)
  }

  return import('../../../src/config/config.js')
}

function encodedTestKey () {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' })

  return Buffer.from(pem).toString('base64')
}

afterEach(() => {
  vi.unstubAllEnvs()
})

/**
 * What every environment but local requires.
 *
 * @returns {Record<string, string>}
 */
function cdpSettings () {
  return {
    SIGNING_KEY: encodedTestKey(),
    CDP_JWT_ISSUER: 'https://sts.test.example',
    CDP_JWT_JWKS_URI: 'https://sts.test.example/.well-known/jwks.json'
  }
}

test.each(['prod', 'ext-test', 'infra-dev', 'management'])(
  'refuses to start in the %s environment',
  async (environment) => {
    const loading = loadConfig({
      CDP_ENVIRONMENT: environment,
      ...cdpSettings()
    })

    await expect(loading).rejects.toThrow('cdpEnvironment: must be one of the possible values: ["local","dev","test","perf-test"]')
  }
)

test.each(['dev', 'test', 'perf-test'])(
  'starts in the %s environment with a signing key and CDP\'s token settings',
  async (environment) => {
    const { config } = await loadConfig({
      CDP_ENVIRONMENT: environment,
      ...cdpSettings()
    })

    expect(config.get('cdpEnvironment')).toBe(environment)
  }
)

test.each(['SIGNING_KEY', 'CDP_JWT_ISSUER', 'CDP_JWT_JWKS_URI'])(
  'refuses to start outside local without %s',
  async (name) => {
    const loading = loadConfig({
      CDP_ENVIRONMENT: 'perf-test',
      ...cdpSettings(),
      [name]: undefined
    })

    await expect(loading).rejects.toThrow(`${name} is required when CDP_ENVIRONMENT is "perf-test"`)
  }
)

test('starts locally without a signing key', async () => {
  const { config } = await loadConfig({
    CDP_ENVIRONMENT: 'local',
    SIGNING_KEY: undefined
  })

  expect(config.get('signingKey')).toBeNull()
})

test('refuses a public URL with a path, which would break every endpoint built from it', async () => {
  const loading = loadConfig({ PUBLIC_URL: 'http://localhost:3010/stub' })

  await expect(loading).rejects.toThrow('publicUrl: must be an origin, with no path or trailing slash')
})
