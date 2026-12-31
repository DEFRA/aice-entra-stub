import Https from 'node:https'

/**
 * The S3 client, built afresh with these environment variables.
 *
 * @param {Record<string, string | undefined>} env
 * @returns {Promise<import('@aws-sdk/client-s3').S3Client>}
 */
async function loadClient (env) {
  vi.resetModules()

  for (const [name, value] of Object.entries(env)) {
    vi.stubEnv(name, value)
  }

  const { getS3Client } = await import('../../../../src/infra/aws/s3.js')

  return getS3Client()
}

afterEach(() => {
  vi.unstubAllEnvs()
})

test('uses floci, by path, when FLOCI_ENDPOINT_URL is set', async () => {
  const client = await loadClient({ FLOCI_ENDPOINT_URL: 'http://floci:4566' })
  const endpoint = await client.config.endpoint()

  expect(`${endpoint.protocol}//${endpoint.hostname}:${endpoint.port}`).toBe('http://floci:4566')
  expect(client.config.forcePathStyle).toBe(true)
})

test('uses AWS in the configured region when FLOCI_ENDPOINT_URL is not set', async () => {
  const client = await loadClient({ FLOCI_ENDPOINT_URL: undefined })

  expect(client.config.endpoint).toBeUndefined()
  await expect(client.config.region()).resolves.toBe('eu-west-2')
})

test('tries a failed call once more, as the hub\'s services do', async () => {
  const client = await loadClient({})

  await expect(client.config.maxAttempts()).resolves.toBe(2)
})

test('goes through Node\'s global https agent, which CDP points at its proxy', async () => {
  const client = await loadClient({ FLOCI_ENDPOINT_URL: undefined })
  const handler = client.config.requestHandler
  const config = await handler.configProvider

  expect(config.httpsAgent).toBe(Https.globalAgent)
})

test('is built once', async () => {
  const client = await loadClient({})
  const { getS3Client } = await import('../../../../src/infra/aws/s3.js')

  expect(getS3Client()).toBe(client)
})
