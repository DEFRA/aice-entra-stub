# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this repository is

A stand-in for Microsoft Entra ID, so CDP services' perf tests and journey
tests can sign in without a real account. A service runs its real Entra code
with `ENTRA_AUTHORITY_HOST` pointed here. It serves any number of services,
each a client in a clients file in S3.

Its first client is the RPA AI Guidance Hub's UI (`rpa-ai-guidance-hub-ui`),
where it replaces a perf-test sign-in secret (UI PR #127); the examples, the
seed clients file and `docs/integration.md` use it.

Of the other repos, only `rpa-ai-guidance-hub-dev` has been changed (a
dependency, `dependencies/aice-entra-stub.yaml`, with its own clients file and
floci script; not yet committed). What each repo needs is in
`docs/integration.md`; keep it, and the dev repo's clients file, up to date
when the stub's behaviour changes.

## Commands

```bash
npm install            # dependencies (ignore-scripts is on in .npmrc)
docker compose up --build   # stub + floci (its clients file), on http://localhost:3010
docker compose up floci     # then, for the stub on the host: cp .env.example .env
npm run dev            # vite build --watch + node --watch, on http://localhost:3010
npm test               # lint, build, then unit + integration tests with coverage
npm run test:js        # tests only
npx vitest run --project unit          # or --project integration
./scripts/check-unpinned-dependencies.sh   # npm pins, Dockerfile FROM tags, compose digests
```

## How it fits together

- **The UI never reads the discovery document.** It builds every URL from
  `ENTRA_AUTHORITY_HOST` + `ENTRA_TENANT_ID`, so the stub serves Entra's own
  paths under `/{tenant}` (`src/constants/paths.js`) and accepts any tenant.
  The issuer is `{PUBLIC_URL}/{tenant}/v2.0`; `PUBLIC_URL` must equal the UI's
  `ENTRA_AUTHORITY_HOST` exactly.
- **What the UI checks** (its `src/server/plugins/auth/oidc.js`): ID token
  signature via the keys endpoint (jwks-rsa), `iss`, `aud` = client ID, and
  `nonce` (not on refresh). It reads `oid`, `tid`, `name`,
  `preferred_username` and `roles`. It only decodes the access token and
  checks its `exp`. Don't change claims without checking the UI.
- **No state.** Codes and refresh tokens are JWTs signed with the same key
  (`src/oauth/tokens.js`), each with its own `typ` and the token endpoint as
  audience, so they can't be confused with each other or an ID token. Any
  instance can redeem them. The cost: codes aren't single use.
- **The signing key** is `server.app.signingKey`, loaded in `createServer`
  (`src/oauth/signing-key.js`). `SIGNING_KEY` (base64 PKCS#8 PEM) is required
  outside `local`; locally one is generated per start. `kid` is the JWK
  thumbprint.
- **Environment allowlist.** `cdpEnvironment` in `src/config/config.js` only
  accepts `local`, `dev`, `test`, `perf-test`; anything else, `prod` and
  `ext-test` included, fails at start-up. Don't widen it without a decision.
- **Clients** (`server.app.clients`, `src/clients/store.js`) come from a JSON
  file in S3 (`CLIENTS_S3_BUCKET`/`CLIENTS_S3_KEY`), read the way the hub's
  API and search read S3 (`src/infra/aws/s3.js`: `FLOCI_ENDPOINT_URL`
  locally, 2.5s timeouts, one retry, the global https agent for CDP's
  proxy). Read at start-up (no file, no start) and every
  `CLIENTS_REFRESH_SECONDS`, in the background, keeping the last good
  clients on a failed read. Schema in `src/clients/schema.js`: each client
  has `clientId`, `name`, `service` (its CDP service), `redirectUris`,
  `users`, and a `secret` only in `local`. Usernames must be on `.test`; a
  user's `oid` is derived from the username; `tid` is `entra-stub`
  (`src/constants/tenant.js`).
- **Floci.** `compose.yaml` runs floci; `compose/floci/start.d/` creates the
  bucket and uploads `compose/floci/seed/clients.json` (the hub's UI, secret
  `not-a-secret`). `99-ready.sh` gates the healthcheck.
- **form_post.** The authorize POST renders `authorize/form-post.njk`, a form
  marked `data-auto-submit` that `src/client/javascripts/auto-submit.js`
  submits. k6 can't run it, so it posts the form's fields itself. CSP is set
  per request (blankie's callback form,
  `src/server/plugins/content-security-policy.js`): `form-action` allows only
  the origin in `request.app.formActionOrigin`, which the authorize page sets
  to the signing-in client's.
- **Client auth** (`src/oauth/client.js`, `src/oauth/assertion.js`). A
  `client_assertion`: an AWS STS web identity token for
  `CLIENT_ASSERTION_AUDIENCE`, verified against `CDP_JWT_JWKS_URI` and
  `CDP_JWT_ISSUER` (required outside `local`), whose `sub` role name is the
  client's `service`, so one service can't pass for another. The audience is
  checked first, so a real credential (for a real app registration's
  audience) gets a message naming the setting to fix; don't drop it. Or,
  locally, the client's `secret`. Codes and refresh tokens are only redeemed
  by the client they were issued to.

## Conventions

- AICE JavaScript style guide and testing standards, and the UI repo's layout:
  `src/pages/<page>/{routes,controller,schemas}.js` plus `.njk`,
  `src/endpoints/<name>/` for JSON endpoints, named exports at the bottom,
  `@private` helpers named `_name`, JSDoc on exported functions.
- Logs use `buildEventLog` / `buildErrorLog` with `stub_*` event types. The
  users are fake, so logging usernames is fine; never log codes or tokens.
- Tests live in `tests/unit` (mirroring `src/`) and `tests/integration`
  (through `server.inject`, started with `startStub` in
  `tests/integration/helpers/sign-in.js`). S3 and STS are intercepted with
  `nock`, as in the UI (`tests/fixtures/clients.js`, `tests/fixtures/sts.js`,
  which signs real STS-shaped tokens); `vitest.setup.js` disables network.
  Integration tests verify ID tokens with `jose` against the keys endpoint,
  as the UI does.
- Lines are at most 80 characters (`@stylistic/max-len` in
  `eslint.config.js`; strings are exempt), per the AICE style guide.
- Tokens' `nbf` is backdated 5 minutes, because the UI's `@hapi/jwt` allows
  no clock skew; `tests/integration/endpoints/token/token.test.js` checks it
  with the UI's library. Don't remove it.
- Exact dependency versions. Dockerfile images are written on the `FROM`
  line with an exact tag (no digest needed for `defradigital/*`).
- The secret-scan hook rejects `token|secret…= '<16+ chars>'`; test values
  such as `not-a-secret` stay short.
