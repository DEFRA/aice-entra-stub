import nock from 'nock'

import { ClientStore, findUserById, findUserByUsername } from '../../../src/clients/store.js'
import { getS3Client } from '../../../src/infra/aws/s3.js'
import {
  clientsDocument,
  interceptClientsFile,
  OTHER_CLIENT,
  TEST_CLIENT
} from '../../fixtures/clients.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

/**
 * A store reading the intercepted clients file, with a logger to inspect.
 *
 * @param {object} [overrides]
 */
function createStore (overrides = {}) {
  return new ClientStore({
    s3Client: getS3Client(),
    bucket: 'aice-entra-stub-clients',
    key: 'clients.json',
    refreshSeconds: 60,
    allowSecrets: true,
    logger: { info: vi.fn(), error: vi.fn() },
    ...overrides
  })
}

afterEach(() => {
  nock.cleanAll()
  vi.useRealTimers()
})

test('loads the clients from S3, each with its users and redirect origins', async () => {
  interceptClientsFile()

  const store = createStore()

  await store.load()

  const client = store.find('test-client')

  expect(client).toMatchObject({
    clientId: 'test-client',
    service: 'test-service',
    redirectOrigins: ['http://localhost:3000'],
    secret: 'not-a-secret'
  })
  expect(client.users.map((user) => user.username))
    .toEqual(TEST_CLIENT.users.map((user) => user.username))
  expect(store.find('unknown')).toBeUndefined()
  expect(store.redirectOrigins()).toEqual(['http://localhost:3000', 'http://localhost:4000'])
})

test('gives each user an object ID from their username, the same in every client', async () => {
  const shared = { username: 'Shared@entra-stub.test', name: 'Shared', roles: [] }

  interceptClientsFile(clientsDocument([
    { ...TEST_CLIENT, users: [shared] },
    { ...OTHER_CLIENT, users: [{ ...shared, username: 'shared@entra-stub.test' }] }
  ]))

  const store = createStore()

  await store.load()

  const inTest = findUserByUsername(store.find('test-client'), 'SHARED@entra-stub.test')
  const inOther = findUserByUsername(store.find('other-client'), 'shared@entra-stub.test')

  expect(inTest.id).toMatch(UUID)
  expect(inOther.id).toBe(inTest.id)
  expect(findUserById(store.find('other-client'), inTest.id)).toBe(inOther)
})

test.each([
  ['is missing', '<?xml version="1.0" encoding="UTF-8"?><Error><Code>NoSuchKey</Code><Message>The specified key does not exist.</Message></Error>', 404, 'The specified key does not exist.'],
  ['is not JSON', 'not json', 200, 'Unexpected token'],
  ['is not valid', JSON.stringify({ clients: [] }), 200, 'The clients file is not valid']
])('fails to load when the file %s', async (_case, body, status, message) => {
  interceptClientsFile(body, status)

  await expect(createStore().load()).rejects.toThrow(message)
})

test('reads the file again once refreshSeconds have passed, without holding up the request', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  interceptClientsFile()

  const store = createStore()

  await store.load()
  nock.cleanAll()
  interceptClientsFile(clientsDocument([OTHER_CLIENT]))

  vi.advanceTimersByTime(59000)
  expect(store.find('test-client')).toBeDefined()
  await store.settled()
  expect(store.find('test-client')).toBeDefined()

  vi.advanceTimersByTime(2000)
  expect(store.find('test-client')).toBeDefined()
  await store.settled()
  expect(store.find('test-client')).toBeUndefined()
  expect(store.find('other-client')).toBeDefined()
})

test('keeps the clients it has when a later read fails, logs why, and waits refreshSeconds to try again', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  interceptClientsFile()

  const store = createStore()

  await store.load()
  nock.cleanAll()
  interceptClientsFile('not json')

  vi.advanceTimersByTime(61000)
  store.find('test-client')
  await store.settled()

  expect(store.find('test-client')).toBeDefined()
  expect(store.logger.error).toHaveBeenCalledWith(
    expect.objectContaining({ event: expect.objectContaining({ type: 'stub_clients_refresh_failed' }) }),
    expect.stringContaining('Kept the clients the stub has')
  )

  nock.cleanAll()
  store.find('test-client')
  await store.settled()

  expect(store.logger.error).toHaveBeenCalledTimes(1)
})
