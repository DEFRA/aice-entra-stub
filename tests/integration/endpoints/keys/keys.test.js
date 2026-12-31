import { constants as statusCodes } from 'node:http2'

import { decodeProtectedHeader } from 'jose'

import {
  REDIRECT_URI,
  requestTokens,
  signInForCode,
  startStub,
  stopStub,
  TENANT,
  uiAuthorizeQuery
} from '../../helpers/sign-in.js'

test('publishes the public key, under the key ID the tokens name', async () => {
  const server = await startStub()

  const { result, statusCode } = await server.inject({
    method: 'GET',
    url: `/${TENANT}/discovery/v2.0/keys`
  })
  const { code } = await signInForCode(server, 'viewer@entra-stub.test', uiAuthorizeQuery())
  const tokens = await requestTokens(server, {
    grant_type: 'authorization_code',
    code,
    redirect_uri: REDIRECT_URI
  })

  await stopStub(server)

  const { kid } = decodeProtectedHeader(tokens.result.id_token)

  expect(statusCode).toBe(statusCodes.HTTP_STATUS_OK)
  expect(result.keys).toHaveLength(1)
  expect(result.keys[0]).toMatchObject({ kty: 'RSA', use: 'sig', alg: 'RS256' })
  expect(result.keys[0]).not.toHaveProperty('d')
  expect(kid).toBe(result.keys[0].kid)
})
