import { constants as statusCodes } from 'node:http2'

import { OTHER_CLIENT, TEST_CLIENT } from '../../../fixtures/clients.js'
import { pageOf } from '../../helpers/page.js'
import {
  authorizeUrl,
  pkcePair,
  REDIRECT_URI,
  signInForCode,
  startStub,
  stopStub,
  uiAuthorizeQuery
} from '../../helpers/sign-in.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

/**
 * The query for a sign-in to the other client, as the UI would send it.
 *
 * @param {Record<string, string>} [overrides]
 * @returns {Record<string, string>}
 */
function otherClientQuery (overrides = {}) {
  return uiAuthorizeQuery({
    client_id: OTHER_CLIENT.clientId,
    redirect_uri: OTHER_CLIENT.redirectUris[0],
    ...overrides
  })
}

// jsdom joins "Sign in" and the visually hidden " as {name}" without the
// space a screen reader hears, so names are matched either way.
const signInButtonName = (name = '.+') => new RegExp(`^Sign in ?as ${name}$`)

describe('authorize', () => {
  let server

  beforeAll(async () => {
    server = await startStub()
  })

  afterAll(async () => {
    await stopStub(server)
  })

  describe('GET with the query the UI sends', () => {
    test('lists every one of the client\'s users with a button to sign in as them', async () => {
      const { payload, statusCode } = await server.inject({
        method: 'GET',
        url: authorizeUrl(uiAuthorizeQuery())
      })
      const page = pageOf(payload)

      expect(statusCode).toBe(statusCodes.HTTP_STATUS_OK)
      expect(page.getByRole('heading', { level: 1 })).toHaveProperty('textContent', 'Choose a user to sign in as')
      expect(page.getByText('Signing in to Test Service.', { exact: false })).toBeTruthy()

      for (const user of TEST_CLIENT.users) {
        const button = page.getByRole('button', { name: signInButtonName(user.name) })

        expect(button).toHaveProperty('value', user.username)
      }
    })

    test('lists only the client\'s own users', async () => {
      const { payload } = await server.inject({
        method: 'GET',
        url: authorizeUrl(otherClientQuery())
      })
      const buttons = pageOf(payload)
        .getAllByRole('button', { name: signInButtonName() })

      expect(buttons.map((button) => button.value)).toEqual(['other@entra-stub.test'])
    })

    test('allows its form to post only back to the stub', async () => {
      const { headers } = await server.inject({
        method: 'GET',
        url: authorizeUrl(uiAuthorizeQuery())
      })

      expect(headers['content-security-policy']).toContain("form-action 'self';")
    })
  })

  describe('GET with a login_hint naming a user', () => {
    test('signs in as that user without listing the users', async () => {
      const { payload } = await server.inject({
        method: 'GET',
        url: authorizeUrl(uiAuthorizeQuery({ login_hint: 'EDITOR@entra-stub.test' }))
      })
      const page = pageOf(payload)

      expect(page.getByRole('heading', { level: 1 })).toHaveProperty('textContent', 'Signing you in as Test Editor')
      expect(page.queryByRole('button', { name: signInButtonName() })).toBeNull()
    })
  })

  describe('POST choosing a user, for response_mode=form_post', () => {
    test('returns a form that posts the code and state to the redirect URI', async () => {
      const { payload, statusCode, headers } = await server.inject({
        method: 'POST',
        url: authorizeUrl(uiAuthorizeQuery()),
        payload: { username: 'viewer@entra-stub.test' }
      })
      const form = pageOf(payload).document.querySelector('form[data-auto-submit]')

      expect(statusCode).toBe(statusCodes.HTTP_STATUS_OK)
      expect(headers['cache-control']).toBe('no-store')
      expect(form.getAttribute('method')).toBe('post')
      expect(form.getAttribute('action')).toBe(REDIRECT_URI)
      expect(form.elements.namedItem('state').value).toBe('test-state')
      expect(form.elements.namedItem('code').value).toMatch(/^[\w-]+\.[\w-]+\.[\w-]+$/)
    })

    test.each([
      ['the client', uiAuthorizeQuery(), 'viewer@entra-stub.test', 'http://localhost:3000'],
      ['another client', otherClientQuery(), 'other@entra-stub.test', 'http://localhost:4000']
    ])('allows the form to post the code to %s\'s origin only', async (_case, query, username, origin) => {
      const { headers } = await server.inject({
        method: 'POST',
        url: authorizeUrl(query),
        payload: { username }
      })

      expect(headers['content-security-policy']).toContain(`form-action 'self' ${origin};`)
    })
  })

  describe('POST choosing a user, for response_mode=query', () => {
    test('redirects to the redirect URI with the code and state in its query', async () => {
      const { statusCode, headers } = await server.inject({
        method: 'POST',
        url: authorizeUrl(uiAuthorizeQuery({ response_mode: 'query' })),
        payload: { username: 'viewer@entra-stub.test' }
      })
      const location = new URL(headers.location)

      expect(statusCode).toBe(statusCodes.HTTP_STATUS_FOUND)
      expect(`${location.origin}${location.pathname}`).toBe(REDIRECT_URI)
      expect(location.searchParams.get('state')).toBe('test-state')
      expect(location.searchParams.get('code')).toMatch(/^[\w-]+\.[\w-]+\.[\w-]+$/)
    })
  })

  describe('POST with a username that is not one of the client\'s users', () => {
    test.each([
      ['no user\'s', 'someone@example.com'],
      ['another client\'s user\'s', 'other@entra-stub.test']
    ])('shows the users again, with an error that links to them, for %s username', async (_case, username) => {
      const { payload, statusCode } = await server.inject({
        method: 'POST',
        url: authorizeUrl(uiAuthorizeQuery()),
        payload: { username }
      })
      const page = pageOf(payload)
      const summary = page.getByRole('alert')

      expect(statusCode).toBe(statusCodes.HTTP_STATUS_BAD_REQUEST)
      expect(page.document.title).toMatch(/^Error: /)
      expect(summary.querySelector('a').getAttribute('href')).toBe('#users')
      expect(summary.textContent).toContain('Choose one of the users')
    })
  })

  test.each([
    ['client_id is not in the clients file', { client_id: 'unknown-client' }, 'client_id "unknown-client" is not in the stub\'s clients file'],
    ['redirect_uri is not registered', { redirect_uri: 'https://elsewhere.example/login/callback' }, 'redirect_uri "https://elsewhere.example/login/callback" is not one of test-client\'s redirect URIs'],
    ['redirect_uri is another client\'s', { redirect_uri: OTHER_CLIENT.redirectUris[0] }, 'is not one of test-client\'s redirect URIs'],
    ['response_type is not code', { response_type: 'token' }, 'response_type must be "code"'],
    ['scope has no openid', { scope: 'User.Read profile' }, 'scope must include openid'],
    ['code_challenge_method is plain', { code_challenge: pkcePair().codeChallenge, code_challenge_method: 'plain' }, 'code_challenge_method must be S256']
  ])('refuses a sign-in when %s, saying why', async (_case, overrides, message) => {
    const { payload, statusCode } = await server.inject({
      method: 'GET',
      url: authorizeUrl(uiAuthorizeQuery(overrides))
    })

    expect(statusCode).toBe(statusCodes.HTTP_STATUS_BAD_REQUEST)
    expect(pageOf(payload).getByText(message, { exact: false })).toHaveProperty('tagName', 'P')
  })

  test('refuses a tenant that is not a tenant ID', async () => {
    const { statusCode } = await server.inject({
      method: 'GET',
      url: authorizeUrl(uiAuthorizeQuery(), '/not%20a%20tenant/oauth2/v2.0/authorize')
    })

    expect(statusCode).toBe(statusCodes.HTTP_STATUS_BAD_REQUEST)
  })

  test('issues a code for the client, for the chosen user, whose object ID is the same every time', async () => {
    const claimsOf = async (username) => {
      const { code } = await signInForCode(server, username, uiAuthorizeQuery())

      return JSON.parse(Buffer.from(code.split('.')[1], 'base64url'))
    }
    const first = await claimsOf('admin@entra-stub.test')
    const second = await claimsOf('admin@entra-stub.test')
    const other = await claimsOf('editor@entra-stub.test')

    expect(first.client_id).toBe(TEST_CLIENT.clientId)
    expect(first.sub).toMatch(UUID)
    expect(second.sub).toBe(first.sub)
    expect(other.sub).not.toBe(first.sub)
  })
})
