# Using the stub: changes in other repos

This page says what each repo needs to change to use the Entra ID stub, for the
RPA AI Guidance Hub's UI and its test suites, and how to add another service.
Only the dev orchestrator's has been made (not yet committed). Each section is
meant to be picked up as a ticket of its own.

- [Why](#why)
- [The sign-in, step by step](#the-sign-in-step-by-step)
- [Order of work](#order-of-work)
- [CDP Portal](#cdp-portal)
- [Adding a service](#adding-a-service)
- [UI](#ui)
- [Perf tests (k6)](#perf-tests-k6)
- [Journey tests (Playwright)](#journey-tests-playwright)
- [Dev orchestrator](#dev-orchestrator)
- [Open questions](#open-questions)

## Why

Today the UI has a perf-test sign-in route (UI PR #127). `GET /login` with the
header `x-perf-test-sign-in-secret` set to `PERF_TEST_SIGN_IN_SECRET` signs in
a hard-coded perf test user and skips Entra. It needs:

- `PERF_TEST_SIGN_IN_ENABLED` and `PERF_TEST_SIGN_IN_SECRET` on the UI, with a
  start-up check that only allows them in `dev`, `test` and `perf-test`
- the same secret on both test suites, sent on every sign-in, and kept out of
  Playwright traces because the published report would show it
- code in the UI that exists only for tests, next to its real sign-in

With the stub, the UI runs its real Entra sign-in in every environment. Only
its configuration changes: `ENTRA_AUTHORITY_HOST` points at the stub where
tests run. The tests sign in the way a person does. No shared secret, no
test-only code in the UI, no config gates.

## The sign-in, step by step

`{ui}` is the UI's origin. `{stub}` is the stub's `PUBLIC_URL`, the same value
as the UI's `ENTRA_AUTHORITY_HOST`. `{tenant}` is the UI's `ENTRA_TENANT_ID`.

1. **`GET {ui}/login`.** The UI makes a `state`, a `nonce` and a PKCE verifier,
   stores them in its encrypted `entra-oidc` cookie (path `/login/callback`,
   `SameSite=None; Secure`), and answers `302` to
   `{stub}/{tenant}/oauth2/v2.0/authorize?client_id=…&response_type=code&response_mode=form_post&redirect_uri={ui}/login/callback&scope=User.Read openid profile email offline_access&state=…&nonce=…&code_challenge=…&code_challenge_method=S256`.
2. **`GET` the authorize URL.** The stub finds the client in its clients file,
   checks the redirect URI is one of the client's, and lists the client's
   users. Each has a "Sign in" button: a submit button named
   `username`, whose value is the user's username.
3. **`POST` the same authorize URL, with `username=<username>`.** The stub
   signs a code holding the user, client, redirect URI, scope, nonce and PKCE
   challenge. It answers `200` with a page holding
   `<form method="post" action="{ui}/login/callback" data-auto-submit>`, with
   hidden `code` and `state` fields. In a browser, the page's script submits
   the form at once.
4. **`POST {ui}/login/callback`, with `code` and `state`.** The browser sends
   the `entra-oidc` cookie with it. The UI checks `state` against the cookie,
   then:
   1. posts the code, its PKCE verifier and its client authentication (an
      STS web identity token for the stub's audience) to
      `{stub}/{tenant}/oauth2/v2.0/token`, which checks the token is from the
      UI's own CDP service
   2. fetches `{stub}/{tenant}/discovery/v2.0/keys` and checks the ID token's
      signature, issuer (`{stub}/{tenant}/v2.0`), audience (its client ID) and
      nonce
   3. finds or makes the hub user from `oid` and `tid`, and stores the session
5. **`302` to `/hub`,** with the `userSessionCookie` session cookie.

Signing out (`GET {ui}/logout`) clears the UI's session and, on UI `main`,
sends the browser to `{stub}/{tenant}/oauth2/v2.0/logout`, which sends it back
to `{ui}/`.

## Order of work

1. [CDP Portal](#cdp-portal): create the stub's service and its bucket, upload
   the clients file, and deploy it to `perf-test` (and any other environments
   decided on).
2. [UI](#ui): point `ENTRA_AUTHORITY_HOST` at the stub in those environments,
   and add the prod guard. Keep the perf-test sign-in for now.
3. [Perf tests](#perf-tests-k6) and [journey tests](#journey-tests-playwright):
   sign in through the stub. Check each passes on CDP.
4. [UI](#ui): remove the perf-test sign-in, then remove
   `PERF_TEST_SIGN_IN_ENABLED` and `PERF_TEST_SIGN_IN_SECRET` from the CDP
   Portal for the UI and both suites.
5. [Dev orchestrator](#dev-orchestrator): done (not yet committed); switch it
   to the published image once there is one.

Steps 2 and 3 can overlap: until step 4, the old sign-in still works.

## CDP Portal

1. **Create the service** `aice-entra-stub` from this repo.
   Create it as a **frontend**, internal only: **do not ask for a public
   route**. Anyone who reaches the stub can sign in as any of its users.
   It must be a frontend, not a backend: a client sends every browser that
   signs in to the stub, including a person's on VPN, and a backend is not
   reachable from a person's browser. It gets a URL like
   `https://aice-entra-stub.<environment>.cdp-int.defra.cloud`, and that one
   URL must work for every caller, because the issuer is built from it.
   Check with CDP that both of these can reach it:
   - each client's server, for the token and keys endpoints
   - the browser in the journey test suite's container and the k6 runner, for
     the authorize page
2. **Deploy it only to the environments where tests sign in through it**
   (see [Open questions](#open-questions)). It refuses to start in `prod`,
   `ext-test` or any environment not on its allowlist; don't try.
3. **Give it a bucket** for its clients file, `aice-entra-stub-clients`,
   in its CDP tenant config, as the hub's other buckets are. The stub's task
   role needs `s3:GetObject` on `clients.json` and nothing more. Keep write
   access to the team that owns the stub: whoever can write the file can add
   redirect URIs, which is where codes are sent.
4. **Upload the clients file** to each environment's bucket, as
   `clients.json`, before the stub's first deploy: it will not start without
   one. For the hub's UI (see [Adding a service](#adding-a-service) for the
   fields):

   ```json
   {
     "clients": [
       {
         "clientId": "<the UI's ENTRA_CLIENT_ID in that environment>",
         "name": "RPA AI Guidance Hub",
         "service": "rpa-ai-guidance-hub-ui",
         "redirectUris": [
           "https://rpa-ai-guidance-hub-ui.<environment>.cdp-int.defra.cloud/login/callback"
         ],
         "users": [
           { "username": "viewer@entra-stub.test", "name": "Test Viewer", "roles": ["Hub.Viewer"] },
           { "username": "editor@entra-stub.test", "name": "Test Editor", "roles": ["Hub.Viewer", "Hub.Editor"] },
           { "username": "admin@entra-stub.test", "name": "Test Admin", "roles": ["Hub.Viewer", "Hub.Editor", "Hub.Admin"] },
           { "username": "no-roles@entra-stub.test", "name": "Test No Roles", "roles": [] },
           { "username": "perf-test@entra-stub.test", "name": "Perf Test User", "roles": ["Hub.Viewer", "Hub.Editor", "Hub.Admin"] }
         ]
       }
     ]
   }
   ```

   No `secret`: the stub refuses a clients file with one outside `local`.
5. **Set its secret** `SIGNING_KEY` in each of those environments, a different
   key in each (see the README's
   [Making a signing key](../README.md#making-a-signing-key)).
6. **Set its environment variables** in each:

   | Variable | Value |
   | --- | --- |
   | `PUBLIC_URL` | `https://aice-entra-stub.<environment>.cdp-int.defra.cloud` |
   | `CLIENTS_S3_BUCKET` | the bucket's name, as the Portal gives it |
   | `CDP_JWT_ISSUER` | the account's STS issuer: the value the hub's API has as `CDP_JWT_ISSUER` in that environment |
   | `CDP_JWT_JWKS_URI` | that issuer's keys: the value the API has as `CDP_JWT_JWKS_URI` |
   | `TOKEN_LIFETIME_SECONDS` | longer than the longest run, e.g. `10800` for the 2-hour soak, unless the UI uses refresh tokens |

   The stub refuses to start outside `local` without `SIGNING_KEY`,
   `CDP_JWT_ISSUER` and `CDP_JWT_JWKS_URI`. CDP may set the two `CDP_JWT_*`
   variables itself (the UI's README says it sets `CDP_JWT_ISSUER`); check,
   and set whichever it does not. The keys are fetched through CDP's proxy,
   which CDP turns on with `NODE_USE_ENV_PROXY`.
   `CLIENT_ASSERTION_AUDIENCE` keeps its default,
   `aice-entra-stub`, which each client's
   `ENTRA_FEDERATED_AUDIENCE` must match.
7. **Run one or more instances.** The stub keeps no state, so any number
   works. Each reads the clients file every minute.

## Adding a service

Any CDP service that signs in with Entra through OpenID Connect can use the
stub, if it builds its URLs from an authority host it can set, as the hub's UI
does. To add one:

1. **Add it to the clients file** in each environment's bucket (see the
   README's [Clients](../README.md#clients)):
   - `clientId`: the service's `ENTRA_CLIENT_ID`, or whatever it calls it
   - `service`: its CDP service name. Its STS tokens must come from its own
     task role, so no other service can authenticate as it
   - `redirectUris`: its callback URLs in that environment
   - `users`: usernames on `.test`, with the service's own app roles

   The stub reads the file again within a minute; no deploy is needed.
2. **Point the service at the stub** in those environments: its authority
   host to the stub's `PUBLIC_URL`, and its federated audience to
   `aice-entra-stub`, **before** the authority host. As for
   the UI, it must authenticate with an STS web identity token for that
   audience, and its task role must be allowed to ask STS for one.
3. **Check the claims it reads.** The stub sends Entra's v2.0 claims: `oid`,
   `tid` (`entra-stub`), `name`, `preferred_username`, `email` (ID token
   only) and `roles`. A service that needs others will need the stub
   changed.

## UI

Repo: `rpa-ai-guidance-hub-ui`.

### 1. Point the UI at the stub where tests run

CDP Portal environment variables for the UI, in each environment the stub
serves:

| Variable | Value |
| --- | --- |
| `ENTRA_AUTHORITY_HOST` | the stub's `PUBLIC_URL`, exactly: no trailing slash |

And, **before** `ENTRA_AUTHORITY_HOST`, in the same environments:

| Variable | Value |
| --- | --- |
| `ENTRA_FEDERATED_AUDIENCE` | `aice-entra-stub` |

Otherwise the UI sends the stub a web identity token for its default audience,
`rpa_ai_guidance_hub_ui`: the one the real app registration's federated
credential trusts, which anyone holding it could exchange at real Entra until
it expired. With the stub's audience, STS mints a token real Entra refuses.
The stub refuses any other audience, and its `stub_client_auth_failed` log
names this setting, so a UI that misses it fails on its first sign-in. See the
README's
[Never send it real credentials](../README.md#never-send-it-real-credentials).

Nothing else changes. `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID`,
`ENTRA_CLIENT_AUTH=federated` and `ENTRA_REDIRECT_HOST` stay as they are. The
stub accepts any tenant ID, and finds the UI by its client ID in its clients
file. Do not switch these environments to `ENTRA_CLIENT_AUTH=secret`: the real
`ENTRA_CLIENT_SECRET` would go to the stub.

The stub checks the token's signature against CDP's keys, and that it was
asked for by the `rpa-ai-guidance-hub-ui` role, the client's `service` in the
clients file.

Check with CDP that the UI's task role may call `sts:GetWebIdentityToken` for
this audience. If its IAM policy limits audiences, the new one needs adding;
the sign-in then fails at the UI with an STS access-denied error.

Once an environment signs in only through the stub, remove that environment's
federated credential from the real app registration in Entra. Then no STS
token from that environment's UI is a real credential, whatever its
audience.

**Real people can no longer sign in with Entra in those environments.**
Everyone signing in there gets the stub's user list. See
[Open questions](#open-questions).

### 2. Refuse the stub in prod

A guard in `src/config/config.js`, so a stub URL set by mistake in prod stops
the deploy instead of letting anyone sign in. It goes on `CDP_ENVIRONMENT`,
not `isProduction`: CDP runs every environment with `NODE_ENV=production`.

```js
// The only authority host prod may use. Anything else, such as the Entra ID
// stub, would let whoever reaches it sign in as anyone.
const ENTRA_AUTHORITY_HOST = 'https://login.microsoftonline.com'
const REAL_ENTRA_ONLY_ENVIRONMENTS = new Set(['prod', 'ext-test'])

// ...after config.validate():
function _assertRealEntraWhereRequired () {
  const environment = config.get('cdpEnvironment')

  if (!REAL_ENTRA_ONLY_ENVIRONMENTS.has(environment)) {
    return
  }

  if (config.get('auth.entra.authorityHost') !== ENTRA_AUTHORITY_HOST) {
    throw new Error(`ENTRA_AUTHORITY_HOST must be ${ENTRA_AUTHORITY_HOST} when CDP_ENVIRONMENT is "${environment}"`)
  }
}
```

`ENTRA_AUTHORITY_HOST` already defaults to `https://login.microsoftonline.com`
(`auth.entra.authorityHost`), so prod only fails if someone sets it to
something else. Whether `ext-test` is in the set is an
[open question](#open-questions).

Unit tests in `tests/unit/config/config.test.js`: prod (and ext-test) refuse
another host; prod starts with the default; perf-test starts with the stub's
URL.

### 3. Remove the perf-test sign-in

Once both suites sign in through the stub on CDP. Everything PR #127 added:

| File | Change |
| --- | --- |
| `src/server/plugins/auth/perf-test-sign-in.js` | Delete |
| `src/pages/login/perf-test-user.js` | Delete |
| `src/pages/login/controller.js` | `startLogin` goes back to starting the Entra sign-in only; remove `loginAsPerfTestUser` and the import of `hasPerfTestSecret` |
| `src/pages/login/routes.js` | `GET /login`'s handler back to `controller.startEntraLogin` (or keep `startLogin` as the Entra sign-in) |
| `src/server/plugins/auth/auth.js` | Remove `_logPerfTestSignIn` and the import of `perfTestSignInEnabled` |
| `src/config/config.js` | Remove `auth.perfTest`, `PERF_TEST_SIGN_IN_ENVIRONMENTS`, `_assertPerfTestSignInAllowed`, `_perfTestSignInConfigured`, and `req.headers["x-perf-test-sign-in-secret"]` from `log.redact` |
| `tests/unit/server/plugins/auth/perf-test-sign-in.test.js` | Delete |
| `tests/unit/config/config.test.js` | Remove the perf-test sign-in cases |
| `tests/integration/pages/login/login.test.js` | Remove the perf-test sign-in cases |
| `.env.example`, `README.md` | Remove the "Perf test sign-in" section and variables; add a line on pointing `ENTRA_AUTHORITY_HOST` at the stub |
| CDP Portal | Remove `PERF_TEST_SIGN_IN_ENABLED` and `PERF_TEST_SIGN_IN_SECRET` from every environment |

### 4. Check

- Sign in through the stub in each environment, as each user, and check the
  hub shows the right role-based pages (Test No Roles is refused when
  `AUTH_ENFORCE_ROLES` is on).
- Sign out, and check the browser comes back to the UI.

## Perf tests (k6)

Repo: `rpa-ai-guidance-hub-perf-tests`.

### Sign-in (`tests/lib/session.js`)

`signIn()` follows the sign-in instead of sending the secret. k6 runs no
JavaScript in pages, so it posts the stub's form itself:

```js
// 1. The UI starts the sign-in and sets its entra-oidc cookie
const login = http.get(requests.uiUrl('/login'), { redirects: 0, ...tags })
// check: 302 whose Location is the stub's /oauth2/v2.0/authorize

// 2. Choose the user. The authorize URL already carries everything the
//    stub needs, so post straight to it; there is no need to GET the list
const authorize = http.post(login.headers.Location,
  { username: config.SIGN_IN_USERNAME }, { redirects: 0, ...tags })
// check: 200 with form[data-auto-submit]

// 3. Post the form, as the page's script would, with the jar's entra-oidc
//    cookie
const form = authorize.html().find('form[data-auto-submit]')
const callback = http.post(form.attr('action'), {
  code: form.find('input[name=code]').attr('value'),
  state: form.find('input[name=state]').attr('value')
}, { redirects: 0, ...tags })
// check: 302 to /hub, and the userSessionCookie cookie is set
```

Then load `/hub` and check its heading, as now.

- Tag each of the three requests (for example `sign_in_start`,
  `sign_in_choose_user`, `sign_in_callback`), and keep the `sign_in` threshold
  on the whole of it or on the callback. Sign-in now includes two requests to
  the stub, so its timings will differ from before; record a new baseline.
- The step that fails says what failed: no redirect to the stub (UI not
  pointed at it), no form (unknown user or bad client config), or no session
  cookie (callback refused; the UI's log says why).
- A redirect to Entra's real host at step 1 means the UI is not pointed at the
  stub in this environment.

### Config (`tests/lib/config.js`)

- Remove `PERF_TEST_SIGN_IN_SECRET`, `SIGN_IN_SECRET_ENVIRONMENTS` and the
  start-up check for them.
- Add `SIGN_IN_USERNAME`, defaulting to `perf-test@entra-stub.test`.
- Locally the UI still signs in its dev user (`AUTH_PROVIDER=local`): `GET
  /login` answers `302 /hub` at once. Keep handling that, so a local run
  without the stub still works.

### Docs

- `README.md`: rewrite "Sign-in"; drop the secret from the CDP Portal set-up.
- `.claude/skills/k6-performance-tests/SKILL.md`: update its sign-in notes.
- Remove `PERF_TEST_SIGN_IN_SECRET` from the suite's CDP Portal secrets.

### Later: more than one user

"Limits of the single mock user" in the README comes from every virtual user
sharing one user's pins and recent guides. The stub can hold any number of
users, so a later change could add `perf-test-1@entra-stub.test` and so on,
and sign each virtual user in as its own.

## Journey tests (Playwright)

Repo: `rpa-ai-guidance-hub-tests`.

### Sign-in (`tests/e2e/auth.setup.js`, `tests/e2e/support/sign-in.js`)

Sign in in the browser, as a person does. No headers, so traces are safe to
keep on for sign-in.

```js
setup('signs in and saves the session', async ({ page }) => {
  await page.goto('/login')

  // On the stub's page. Locally the UI may sign its dev user in at once and
  // go straight to /hub, so the button is only clicked when it is there.
  const signInAs = page.getByRole('button', { name: `Sign in as ${SIGN_IN_NAME}` })

  if (await signInAs.isVisible()) {
    await signInAs.click()
  }

  // The stub's next page submits itself to the UI's /login/callback
  await page.waitForURL('**/hub')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('RPA Guidance hub')

  await page.context().storageState({ path: AUTH_FILE })
})
```

- `SIGN_IN_NAME` is the user's name as the stub lists it, e.g.
  `Perf Test User`, from an env var with that default. The button's
  accessible name is "Sign in as {name}".
- Remove `signInHeaders`, `SIGN_IN_SECRET_HEADER` and the check that throws
  when the secret is missing.
- Remove `setup.use({ trace: 'off' })` and its comment from `auth.setup.js`.
- Tests can now sign in as other users for role tests (Test Viewer for "no
  editor pages", Test No Roles for access denied) by running the same steps
  in a fresh context.

### Docs

- `README.md`: rewrite "Signing in"; remove the secret.
- `.env.example`: remove `PERF_TEST_SIGN_IN_SECRET`; add `SIGN_IN_NAME`.
- Remove `PERF_TEST_SIGN_IN_SECRET` from the suite's CDP Portal secrets.

## Dev orchestrator

Repo: `rpa-ai-guidance-hub-dev`. **Done, not yet committed.** The stub is a
dependency, as cdp-uploader is, not a service the orchestrator develops:

| File | What it does |
| --- | --- |
| `dependencies/aice-entra-stub.yaml` | The stub, on port 3010, always running like cdp-uploader. Built from a clone in `repos/aice-entra-stub` until `defradigital/aice-entra-stub` is published, then a pinned `image:` like cdp-uploader's |
| `compose/floci/start.d/02-aice-entra-stub.sh` | Creates the `aice-entra-stub-clients` bucket and uploads the clients file, at floci's start, as `01-cdp-uploader.sh` does for the uploader |
| `compose/aice-entra-stub/clients.json` | The clients file: the UI on http://localhost:3000, secret `not-a-secret`, and the five users. Mounted into floci |
| `service-compose/rpa-ai-guidance-hub-ui.yaml` | The UI's `ENTRA_*` default to the stub, and the UI depends on it |

To use it, clone the stub, then set `AUTH_PROVIDER=entra` in `.env`, with no
`ENTRA_*` settings there:

```bash
git clone https://github.com/DEFRA/aice-entra-stub.git repos/aice-entra-stub
docker compose up --build
```

The clone is by hand: `uv run task clone` only clones the repos named in
`service-compose/`. Until the image is published, compose cannot start
without it. A real Entra's settings in `.env` win over the stub's defaults;
never mix the stub's authority host with a real secret, or the UI sends the
secret to the stub.

### One URL for the browser and the UI's server

The UI uses one `ENTRA_AUTHORITY_HOST` for the browser, sent to the sign-in
page on the host, and for its server, calling the token and keys endpoints in
its container; and the issuer it checks is built from it. `localhost` won't
do: in the UI's container it is the container itself. So the stub is
`http://entra-stub.localhost:3010`:

- Browsers (Chrome, Firefox, Playwright's Chromium) and curl resolve any
  `*.localhost` name to the loopback address, so on the host it reaches the
  published port.
- In the compose network, the stub's network alias `entra-stub.localhost`
  resolves to its container.

The port is the same on the host and in the container. Checked by hand on
2026-12-18 with curl on the host (macOS) and Node in a container. Not yet
checked: k6 on the host (Go's resolver may not treat `*.localhost` as
loopback; run k6 in a container on the network, or add the name to
`/etc/hosts`), and Safari.

### Cookies over plain http

The UI's `entra-oidc` cookie is `SameSite=None; Secure`. Browsers send `Secure`
cookies to `http://localhost`, so Playwright is fine. k6 may not send them over
plain http, which would fail the callback with "OIDC state cookie not sent by
the browser" in the UI's log. That doesn't arise on CDP, where everything is
https. Check before relying on k6 locally.

## Open questions

1. **Which environments point the UI at the stub?** Wherever it does, real
   people can't sign in with Entra; they get the stub's list. If people use
   dev or test with their own accounts, only `perf-test` can use the stub, and
   the journey tests would need to run there, or the decision changes.
2. **Does the guard cover `ext-test` as well as `prod`?** The stub refuses to
   start in both. The UI's guard is a choice for the UI: the old perf-test
   sign-in refused both.
3. **Does CDP set `CDP_JWT_ISSUER` and `CDP_JWT_JWKS_URI` on a frontend
   service?** The stub needs both outside `local`. If CDP does not, they are
   set in the Portal to the API's values.
4. **Who may write the clients file?** Write access decides who can add
   redirect URIs and users. The stub's role only reads it.
5. **Can the test suites' browsers and the UI's server reach the stub's
   internal frontend URL?** Playwright's browser and k6 run in their suites'
   containers, and the UI's server calls the token and keys endpoints, all
   by the same URL. Confirm with CDP.
