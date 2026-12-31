import { constants as statusCodes } from 'node:http2'
import { startStub, stopStub } from '../../helpers/sign-in.js'

test('names the tenant\'s issuer and endpoints at the stub\'s public URL, on Entra\'s paths', async () => {
  const server = await startStub()

  const { result, statusCode } = await server.inject({
    method: 'GET',
    url: '/my-tenant/v2.0/.well-known/openid-configuration'
  })

  await stopStub(server)

  expect(statusCode).toBe(statusCodes.HTTP_STATUS_OK)
  expect(result).toMatchObject({
    issuer: 'http://localhost:3010/my-tenant/v2.0',
    authorization_endpoint: 'http://localhost:3010/my-tenant/oauth2/v2.0/authorize',
    token_endpoint: 'http://localhost:3010/my-tenant/oauth2/v2.0/token',
    end_session_endpoint: 'http://localhost:3010/my-tenant/oauth2/v2.0/logout',
    jwks_uri: 'http://localhost:3010/my-tenant/discovery/v2.0/keys'
  })
})
