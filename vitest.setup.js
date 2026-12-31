import nock from 'nock'

process.env.CDP_ENVIRONMENT = 'local'
process.env.PUBLIC_URL = 'http://localhost:3010'

// S3, where the clients file is, as tests/fixtures/clients.js intercepts it.
process.env.FLOCI_ENDPOINT_URL = 'http://floci.test:4566'
process.env.AWS_REGION = 'eu-west-2'
process.env.AWS_ACCESS_KEY_ID = 'test'
process.env.AWS_SECRET_ACCESS_KEY = 'test'
// Read once per test file's server: tests of the refresh set their own.
process.env.CLIENTS_REFRESH_SECONDS = '3600'

// CDP's STS issuer and keys, as tests/fixtures/sts.js serves them.
process.env.CDP_JWT_ISSUER = 'https://sts.test.example'
process.env.CDP_JWT_JWKS_URI = 'https://sts.test.example/.well-known/jwks.json'

// Nothing reaches a real service: every call is to an interceptor.
nock.disableNetConnect()
