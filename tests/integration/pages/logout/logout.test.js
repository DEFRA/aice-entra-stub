import { constants as statusCodes } from 'node:http2'

import { pageOf } from '../../helpers/page.js'
import {
  startStub,
  stopStub,
  TENANT
} from '../../helpers/sign-in.js'

const LOGOUT_PATH = `/${TENANT}/oauth2/v2.0/logout`

describe('logout', () => {
  let server

  beforeAll(async () => {
    server = await startStub()
  })

  afterAll(async () => {
    await stopStub(server)
  })

  test.each([
    ['the client\'s, as the UI asks', 'http://localhost:3000/'],
    ['another client\'s', 'http://localhost:4000/signed-out']
  ])('sends the browser back to a post-logout URI on %s origin', async (_case, uri) => {
    const { statusCode, headers } = await server.inject({
      method: 'GET',
      url: `${LOGOUT_PATH}?post_logout_redirect_uri=${encodeURIComponent(uri)}`
    })

    expect(statusCode).toBe(statusCodes.HTTP_STATUS_FOUND)
    expect(headers.location).toBe(uri)
  })

  test.each([
    ['on another origin', `?post_logout_redirect_uri=${encodeURIComponent('https://elsewhere.example/')}`],
    ['that is not a URL', '?post_logout_redirect_uri=not-a-url'],
    ['missing', '']
  ])('says the user has signed out, sending them nowhere, when the post-logout URI is %s', async (_case, query) => {
    const { statusCode, payload } = await server.inject({
      method: 'GET',
      url: `${LOGOUT_PATH}${query}`
    })

    expect(statusCode).toBe(statusCodes.HTTP_STATUS_OK)
    expect(pageOf(payload).getByRole('heading', { level: 1 })).toHaveProperty('textContent', 'You have signed out')
  })
})
