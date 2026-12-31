import { constants as statusCodes } from 'node:http2'
import { startStub, stopStub } from '../helpers/sign-in.js'

test('reports success on /health, for CDP\'s health check', async () => {
  const server = await startStub()

  const { result, statusCode } = await server.inject({
    method: 'GET',
    url: '/health'
  })

  await stopStub(server)

  expect(statusCode).toBe(statusCodes.HTTP_STATUS_OK)
  expect(result).toEqual({ message: 'success' })
})
