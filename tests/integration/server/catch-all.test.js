import { constants as statusCodes } from 'node:http2'

import { pageOf } from '../helpers/page.js'
import { startStub, stopStub } from '../helpers/sign-in.js'

test('renders an unknown path as the error page, saying it was not found', async () => {
  const server = await startStub()

  const { payload, statusCode } = await server.inject({
    method: 'GET',
    url: '/no-such-page'
  })

  await stopStub(server)

  const page = pageOf(payload)

  expect(statusCode).toBe(statusCodes.HTTP_STATUS_NOT_FOUND)
  expect(page.getByRole('heading', { level: 1 })).toHaveProperty('textContent', '404')
  expect(page.getByText('Page not found')).toHaveProperty('tagName', 'P')
})
