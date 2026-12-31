# aice-entra-stub

A stand-in for Microsoft Entra ID, so CDP services' perf tests (k6) and
journey tests (Playwright) can sign in without a real account. It serves any
number of services: each is a client in its [clients file](#clients), as each
would be an app registration in Entra.

A service signs in with Entra through OpenID Connect. Pointed at this stub
instead (its `ENTRA_AUTHORITY_HOST`), it runs exactly the same code: it is sent
to a sign-in page, gets a code back, swaps it for tokens and checks the ID token
against the stub's public key. Nothing in the service knows it is a stub, so it
needs no test-only sign-in route, header or shared secret.

**Anyone who can reach the stub can sign in as any of its users.** It refuses
to start outside `local`, `dev`, `test` and `perf-test`, and must never be
deployed to `prod` or `ext-test`. See [Security](#security).

- [How it works](#how-it-works)
- [Clients](#clients)
- [Endpoints](#endpoints)
- [Configuration](#configuration)
- [Running it](#running-it)
- [Signing in from a test](#signing-in-from-a-test)
- [Security](#security)
- [What it does not do](#what-it-does-not-do)
- [Development](#development)
- [Docker](#docker)
- [Licence](#licence)

What other repos need to change to use the stub, and how to add a service, is
in [docs/integration.md](docs/integration.md).

## How it works

```text
Browser / test        UI (rpa-ai-guidance-hub-ui)            Entra ID stub
──────────────        ───────────────────────────            ─────────────
GET /login ─────────▶ makes state, nonce, PKCE verifier,
                      keeps them in its state cookie
          ◀───────── 302 to {stub}/{tenant}/oauth2/v2.0/authorize
GET authorize ──────────────────────────────────────────────▶ lists the users
POST authorize (username) ──────────────────────────────────▶ signs a code
          ◀────────────────────────────────────────────────── page with a form that
                                                              posts code + state
POST /login/callback ▶ checks state against its cookie
                      POST {stub}/{tenant}/oauth2/v2.0/token ▶ checks client,
                        (code, PKCE verifier, STS token)       redirect URI, PKCE
                                                     ◀──────── access, ID and
                                                               refresh tokens
                      GET {stub}/{tenant}/discovery/v2.0/keys ▶ public key
                      checks the ID token's signature, issuer,
                      audience and nonce; reads oid, tid,
                      name, preferred_username and roles
          ◀───────── 302 to /hub, with the session cookie
```

The UI builds every Entra URL itself, from `ENTRA_AUTHORITY_HOST` and
`ENTRA_TENANT_ID`, so the stub serves Entra's own paths under any tenant ID.
The tenant in the path becomes part of the issuer
(`{PUBLIC_URL}/{tenant}/v2.0`), which is the issuer the UI expects.

On CDP a client proves who it is with an AWS STS web identity token, as it
does to Entra. The stub checks it against CDP's keys, and checks that the role
that asked for it is the client's own CDP service, so one service cannot sign
in as another's client.

Codes and refresh tokens are JWTs signed with the stub's key, holding
everything needed to redeem them. The stub keeps no state, so any instance can
redeem them and a restart loses nothing. They have their own `typ` and their
audience is the token endpoint, so neither can pass for an ID token or for the
other.

## Clients

The clients are in a JSON file in S3: `s3://{CLIENTS_S3_BUCKET}/{CLIENTS_S3_KEY}`,
`aice-entra-stub-clients/clients.json` by default. The stub
reads it as it starts, and will not start without a valid one. It reads it
again every `CLIENTS_REFRESH_SECONDS` (a minute), so a client or user can be
added without a restart. If a later read fails, or the file is not valid, it
keeps the clients it has and logs `stub_clients_refresh_failed` with why.

```json
{
  "clients": [
    {
      "clientId": "rpa-ai-guidance-hub-ui",
      "name": "RPA AI Guidance Hub",
      "service": "rpa-ai-guidance-hub-ui",
      "redirectUris": [
        "https://rpa-ai-guidance-hub-ui.perf-test.cdp-int.defra.cloud/login/callback"
      ],
      "users": [
        { "username": "viewer@entra-stub.test", "name": "Test Viewer", "roles": ["Hub.Viewer"] },
        { "username": "admin@entra-stub.test", "name": "Test Admin", "roles": ["Hub.Viewer", "Hub.Editor", "Hub.Admin"] }
      ]
    }
  ]
}
```

| Field | What it is |
| --- | --- |
| `clientId` | The service's `ENTRA_CLIENT_ID`. Unique in the file |
| `name` | Shown on the sign-in page |
| `service` | The service's CDP name. Its ECS task role, which CDP names after it, must be the role in its assertions' `sub` |
| `redirectUris` | Where codes may be sent, compared whole, as on an app registration. Their origins are also where signing out may return to |
| `secret` | **Local runs only**, where there is no STS. The stub refuses a file with a secret outside `local` |
| `users` | Who can sign in to it. `roles` are its app roles, sent as the `roles` claim; leave them out or empty for none |

Every username must be on `.test`, a domain reserved so it can never be a real
person's. Every user's `tid` is `entra-stub`, which no Entra tenant has, so a
service keeps them apart from real users. A user's `oid` is worked out from
their username, so it is the same on every instance, after every restart, and
in every client that lists them.

The schema is in [src/clients/schema.js](src/clients/schema.js), and the file
floci is seeded with locally is
[compose/floci/seed/clients.json](compose/floci/seed/clients.json).

## Endpoints

Every path is under a tenant ID: a GUID, a domain or `common`. The stub accepts
any, so use the service's `ENTRA_TENANT_ID`.

| Method | Path | What it does |
| --- | --- | --- |
| GET | `/{tenant}/oauth2/v2.0/authorize` | Checks the client and redirect URI, then lists the client's users. With a `login_hint` naming one, signs in as them at once |
| POST | `/{tenant}/oauth2/v2.0/authorize` | Signs in as the user in the `username` field. Returns the code as the sign-in asked: a page whose form posts `code` and `state` (`response_mode=form_post`, as the UI asks), or a redirect with them in the query |
| POST | `/{tenant}/oauth2/v2.0/token` | The `authorization_code` and `refresh_token` grants, with Entra's JSON errors (`invalid_grant`, `invalid_client`, ...) |
| GET | `/{tenant}/discovery/v2.0/keys` | The public signing key, as a JSON Web Key Set |
| GET | `/{tenant}/oauth2/v2.0/logout` | Sends the browser to `post_logout_redirect_uri` if it is on a client's redirect origin; otherwise says the user has signed out |
| GET | `/{tenant}/v2.0/.well-known/openid-configuration` | The discovery document. The UI does not use it |
| GET | `/health` | CDP's health check |

### Tokens

| Token | Audience | Claims about the user |
| --- | --- | --- |
| ID token | the client ID | `oid`, `tid`, `name`, `preferred_username`, `email`, `roles`, and the sign-in's `nonce` (not on a refresh) |
| Access token | Microsoft Graph (`00000003-0000-0000-c000-000000000000`) | as the ID token, with `scp` and `azp` |
| Refresh token | the stub's token endpoint | only issued when the sign-in asked for `offline_access` |

All are RS256, issued by `{PUBLIC_URL}/{tenant}/v2.0`, and last
`TOKEN_LIFETIME_SECONDS` (refresh tokens `REFRESH_TOKEN_LIFETIME_SECONDS`).
Each is valid from 5 minutes before it was issued (`nbf`): the UI allows no
clock skew, so a token valid only from the second it was issued would be
refused now and then by a UI whose clock is a moment behind the stub's.

### What the token endpoint checks

- The client authenticates, as Entra checks a federated credential: by a
  `client_assertion` of type
  `urn:ietf:params:oauth:client-assertion-type:jwt-bearer` that is an AWS STS
  web identity token
  - for the stub's audience, `CLIENT_ASSERTION_AUDIENCE`. Any other is
    refused, with a message naming the setting to fix (see
    [Never send it real credentials](#never-send-it-real-credentials));
  - signed by a key at `CDP_JWT_JWKS_URI` and issued by `CDP_JWT_ISSUER`,
    unexpired;
  - whose `sub` is the role of the client's `service`
    (`arn:aws:iam::{account}:role/{service}`).

  Or, locally only, by the client's `secret`.
- The code is the stub's, signed with its key, unexpired (10 minutes) and for
  this tenant.
- The code was issued to this client and this `redirect_uri`, so a service
  cannot redeem another's code even if it gets one.
- The `code_verifier` answers the sign-in's PKCE `code_challenge`, when it
  sent one.

## Configuration

All from environment variables, in [src/config/config.js](src/config/config.js).

| Variable | Default | Purpose |
| --- | --- | --- |
| `CDP_ENVIRONMENT` | `local` | CDP injects it. The stub refuses to start unless it is `local`, `dev`, `test` or `perf-test` |
| `PUBLIC_URL` | `http://localhost:3010` | The origin browsers and clients reach the stub on. Must be exactly each client's `ENTRA_AUTHORITY_HOST` |
| `SIGNING_KEY` | unset | The RSA private key, as a base64-encoded PKCS#8 PEM. **Required outside `local`**, so every instance signs with the same key. Generated at start-up locally |
| `CLIENTS_S3_BUCKET` | `aice-entra-stub-clients` | The bucket holding the [clients file](#clients). On CDP, the bucket's full name, as the Portal gives it |
| `CLIENTS_S3_KEY` | `clients.json` | The clients file's key |
| `CLIENTS_REFRESH_SECONDS` | `60` | How often the clients file is read again |
| `CDP_JWT_ISSUER` | unset | The issuer of the STS tokens clients send: the account's STS issuer. **Required outside `local`** |
| `CDP_JWT_JWKS_URI` | unset | Where that issuer's keys are published. **Required outside `local`**. Unset locally, clients can only use secrets |
| `CLIENT_ASSERTION_AUDIENCE` | `aice-entra-stub` | The audience a client's STS token must be for: each client's `ENTRA_FEDERATED_AUDIENCE` where it uses the stub. Never an audience a real app registration trusts |
| `AWS_REGION` | `eu-west-2` | |
| `FLOCI_ENDPOINT_URL` | unset | Floci in place of S3, locally. Unset on CDP |
| `TOKEN_LIFETIME_SECONDS` | `3600` | Access and ID token lifetime. The UI signs a user out when the access token expires unless it uses refresh tokens, so raise it for runs longer than an hour |
| `REFRESH_TOKEN_LIFETIME_SECONDS` | `86400` | Refresh token lifetime |
| `PORT` | `3010` | 3010, not 3000, so it does not collide with the UI on the host |
| `LOG_FORMAT`, `LOG_LEVEL`, `LOG_ENABLED` | | As in the UI |

### Making a signing key

```bash
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 | base64 | tr -d '\n'
```

Store the output as the `SIGNING_KEY` secret on the stub in the CDP Portal,
one key per environment. It signs only fake users' tokens for the
environments the stub runs in, but treat it as a secret all the same: anyone
with it can mint tokens the UI there accepts.

The key ID (`kid`) is the key's thumbprint, so it is the same on every
instance without being configured. To rotate the key, change the secret and
redeploy. The UI fetches the keys again when it sees an unknown `kid`. Sessions
already signed in are not affected: the UI checks an ID token's signature only
at sign-in, and on a refresh when `ENTRA_USE_REFRESH_TOKENS` is on.

## Running it

Locally the clients file is in floci, the AWS emulator the hub uses. Its
start-up script ([compose/floci/start.d](compose/floci/start.d)) creates the
bucket and uploads [compose/floci/seed/clients.json](compose/floci/seed/clients.json):
the hub's UI on http://localhost:3000, with the secret `not-a-secret` and
five users.

### In Docker

```bash
docker compose up --build
```

The stub runs on http://localhost:3010 once floci has its clients file. If the
dev orchestrator's floci already has port 4566, run
`FLOCI_HOST_PORT=4567 docker compose up --build`.

To change the clients, edit the seed file and restart floci, or copy a file
over the one in the bucket; the stub reads it again within a minute:

```bash
aws --endpoint-url=http://localhost:4566 s3 cp my-clients.json \
  s3://aice-entra-stub-clients/clients.json
```

### On the host

```bash
docker compose up floci
cp .env.example .env
nvm use
npm install
npm run dev
```

To try it, open
http://localhost:3010/any-tenant/oauth2/v2.0/authorize?client_id=rpa-ai-guidance-hub-ui&response_type=code&redirect_uri=http%3A%2F%2Flocalhost%3A3000%2Flogin%2Fcallback&scope=openid

To point a UI running on the host at it, set these in the UI's `.env`. Locally
there is no STS, so the UI uses the client's secret from the seed file:

```bash
AUTH_PROVIDER=entra
ENTRA_AUTHORITY_HOST=http://localhost:3010
ENTRA_TENANT_ID=any-tenant
ENTRA_CLIENT_ID=rpa-ai-guidance-hub-ui
ENTRA_CLIENT_AUTH=secret
ENTRA_CLIENT_SECRET=not-a-secret
ENTRA_REDIRECT_HOST=http://localhost:3000
```

### With the rest of the hub

In [rpa-ai-guidance-hub-dev](https://github.com/DEFRA/rpa-ai-guidance-hub-dev),
as a dependency like cdp-uploader, with its own clients file in that repo's
floci; `AUTH_PROVIDER=entra` in its `.env` signs the UI in through it. See
[docs/integration.md](docs/integration.md#dev-orchestrator).

## Signing in from a test

Start the UI's sign-in with `GET /login`, follow its redirect to the stub, and
then either:

- **In a browser (Playwright):** click the user's "Sign in" button. The page
  that follows submits itself to the UI's `/login/callback`.
- **Without JavaScript (k6):** post `username=<user's username>` to the
  authorize URL, then read the `form[data-auto-submit]` on the page that comes
  back and post its fields (`code`, `state`) to its `action`, with the UI's
  state cookie.

Adding `login_hint=<username>` to the authorize URL skips the list, but the UI
does not send it, so a test following the UI's redirect will see the list.

The step-by-step for each test suite is in
[docs/integration.md](docs/integration.md).

## Security

- **It signs in anyone as anyone.** Treat reaching the stub as being signed
  in as any of its users, in each of its clients, in that environment.
- **It has no public route.** On CDP it is an internal frontend; never ask
  for a public route for it.
- **It only runs where tests run.** `CDP_ENVIRONMENT` must be `local`, `dev`,
  `test` or `perf-test`, or the stub will not start. It is an allowlist, so a
  new CDP environment is refused until someone adds it on purpose. In the CDP
  Portal, deploy it to those environments only.
- **The UI should refuse it in prod.** The UI's own guard, allowing only
  `https://login.microsoftonline.com` as the authority host in prod, is
  described in [docs/integration.md](docs/integration.md#ui) and is not built
  yet.
- **Its users cannot be mistaken for real ones.** `tid` is `entra-stub`, which
  no Entra tenant has; the clients file must have every username on `.test`.
- **One service cannot pass for another.** A client authenticates with an STS
  token signed by CDP's issuer, from its own service's role, and a code or
  refresh token can only be redeemed by the client it was issued to.
- **Whoever can write the clients file can add redirect URIs,** which is where
  codes are sent. Keep write access to the bucket to the team that owns the
  stub.
- **Every page says it is a test stand-in,** so nobody types a real password
  into it. It asks for no password.
- **No secret is committed or kept in S3.** Locally the key is generated at
  start-up; on CDP it is a Portal secret. Client secrets are refused outside
  `local`.

### Never send it real credentials

A service authenticates to the token endpoint with whatever its `ENTRA_*`
settings say. Pointing only `ENTRA_AUTHORITY_HOST` at the stub would send it
the service's real credential on every sign-in:

- **Federated** (`ENTRA_CLIENT_AUTH=federated`, as on CDP): an AWS STS web
  identity token for `ENTRA_FEDERATED_AUDIENCE`. With the UI's default
  audience, `rpa_ai_guidance_hub_ui`, that is the token the real app
  registration's federated credential trusts, so whoever held it could
  exchange it at real Entra until it expired.
- **Secret** (`ENTRA_CLIENT_AUTH=secret`): `ENTRA_CLIENT_SECRET`, as is.

So wherever a service uses the stub, it uses **federated** with
`ENTRA_FEDERATED_AUDIENCE=aice-entra-stub`. It still gets a real
token from AWS STS, but one only the stub accepts: no federated credential on
an app registration trusts that audience, so real Entra would refuse it. No
secret is needed anywhere. Secret mode, with a made-up value in the clients
file, is for local runs, where there is no STS.

The stub refuses an assertion for any audience but its own, and its log says
which setting to change. That makes a misconfigured service fail on its first
sign-in. It cannot un-send the token, so set the audience **before** pointing
the service at the stub. Once an environment uses only the stub, also remove
that environment's federated credential from the real app registration: then
no token from it is a real credential at all.

## What it does not do

- **Codes can be redeemed more than once** within their 10 minutes. The stub
  keeps no state, so it cannot tell a code was used before. Entra refuses a
  second redemption.
- **No single sign-on session.** Every sign-in shows the users again; signing
  out ends nothing at the stub.
- **No admin pages.** Clients are changed by editing the clients file.
- **Errors are shown, not returned.** A bad authorize request shows the error
  page, where Entra would sometimes redirect back with an `error` parameter.
- Only the authorization code flow, `query` and `form_post` response modes, and
  S256 PKCE.

## Development

Node.js 24 (see [.nvmrc](.nvmrc)), with npm.

| Command | Does |
| --- | --- |
| `npm run dev` | Builds the client assets and the server with watchers |
| `npm test` | Lint, build, and the unit and integration tests with coverage |
| `npm run test:js` | The tests alone |
| `npm run lint` | ESLint (neostandard) and Stylelint |

Layout:

```text
src/
├── clients/         the clients file: its schema, and reading it from S3
├── config/          convict config, with the environment allowlist
├── constants/       Entra's paths and the stub's tenant
├── endpoints/       token, keys and discovery (JSON)
├── health-probe/    /health
├── infra/           logging, and the S3 client
├── oauth/           signing key, tokens and codes, PKCE, client
│                    authentication and STS assertions
├── pages/           authorize and logout pages, layout and error page
├── server/          hapi server, plugins and error handling
└── client/          styles and scripts, built by Vite
compose/floci/       floci's start-up scripts and the local clients file
tests/
├── fixtures/        the test clients file in S3, and STS tokens and keys
├── unit/            modules tested on their own
└── integration/     the endpoints, through a running server
```

Tests run against intercepted S3 and STS (`nock`), as the UI's do: nothing
reaches a real service.

The code follows the
[AICE JavaScript style guide](https://github.com/DEFRA/aice-team) and the
layout and conventions of
[rpa-ai-guidance-hub-ui](https://github.com/DEFRA/rpa-ai-guidance-hub-ui).
Dependencies are pinned to exact versions, and `.npmrc` sets `save-exact`,
`ignore-scripts` and a 7-day `min-release-age`.
`scripts/check-unpinned-dependencies.sh` checks the npm dependencies, the
Dockerfile's base images and compose's images (tag and digest).

Set up the pre-commit hook (lint) with `npm run git:setup-hooks`.

## Docker

```bash
# Development image, with watchers
docker compose up --build

# Production image
docker build --tag aice-entra-stub .
docker run -p 127.0.0.1:3010:3010 aice-entra-stub
```

The base images are the Defra `defradigital/node-development` and
`defradigital/node` images, pinned to an exact tag on the `FROM` line so
Dependabot can update them.

## Licence

THIS INFORMATION IS LICENSED UNDER THE CONDITIONS OF THE OPEN GOVERNMENT LICENCE found at:

<http://www.nationalarchives.gov.uk/doc/open-government-licence/version/3>

The following attribution statement MUST be cited in your products and applications when using this information.

> Contains public sector information licensed under the Open Government license v3

### About the licence

The Open Government Licence (OGL) was developed by the Controller of Her Majesty's Stationery Office (HMSO) to enable
information providers in the public sector to license the use and re-use of their information under a common open
licence.

It is designed to encourage use and re-use of information freely and flexibly, with only a few conditions.
