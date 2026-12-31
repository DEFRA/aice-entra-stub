import { createRemoteJWKSet, decodeJwt, errors, jwtVerify } from 'jose'

// The role in an STS web identity token's `sub`. CDP names each service's
// ECS task role after the service, as the hub's API relies on to know its
// callers. A path before the name is allowed and ignored.
const ROLE_ARN = /^arn:aws:iam::\d{12}:role\/(?:[^/]+\/)*([^/]+)$/

// STS signs with RS256 or ES384; the UI asks for RS256.
const ALGORITHMS = ['RS256', 'ES384']

const CLOCK_TOLERANCE_SECONDS = 60

/**
 * Checks client assertions as Entra checks one against an app
 * registration's federated credential: an AWS STS web identity token,
 * signed by the account's STS issuer, for the stub's audience, whose subject
 * is the role of the client's own CDP service.
 *
 * The signature is what makes the role trustworthy: a service can only get
 * a token for its own role, so it cannot authenticate as another client.
 */
class AssertionVerifier {
  #keySet

  /**
   * @param {object} options
   * @param {string | null} options.issuer - CDP_JWT_ISSUER
   * @param {string | null} options.jwksUri - CDP_JWT_JWKS_URI
   * @param {string} options.audience - the stub's assertion audience
   */
  constructor ({ issuer, jwksUri, audience }) {
    this.issuer = issuer
    this.jwksUri = jwksUri
    this.audience = audience
  }

  /**
   * Whether an assertion is the client's. Gives the reason when it is not,
   * for the log.
   *
   * @param {string} assertion
   * @param {import('../clients/store.js').StubClient} client
   * @returns {Promise<{ ok: true } | { ok: false, reason: string }>}
   */
  async verify (assertion, client) {
    if (!this.issuer || !this.jwksUri) {
      return { ok: false, reason: 'Client assertions are not accepted: CDP_JWT_ISSUER and CDP_JWT_JWKS_URI are not set' }
    }

    // Before the signature, so a real credential is named as one even if
    // it comes from somewhere the stub does not trust.
    const audienceProblem = this.#audienceProblem(assertion)

    if (audienceProblem) {
      return { ok: false, reason: audienceProblem }
    }

    let payload

    try {
      ({ payload } = await jwtVerify(assertion, this.#getKeySet(), {
        algorithms: ALGORITHMS,
        issuer: this.issuer,
        audience: this.audience,
        clockTolerance: CLOCK_TOLERANCE_SECONDS
      }))
    } catch (error) {
      return { ok: false, reason: `client_assertion is not valid: ${_describe(error)}` }
    }

    const role = ROLE_ARN.exec(payload.sub ?? '')?.[1]

    if (role !== client.service) {
      return {
        ok: false,
        reason: `client_assertion is from ${payload.sub ?? 'no subject'}, not the ${client.service} service that ${client.clientId} belongs to`
      }
    }

    return { ok: true }
  }

  /**
   * @param {string} assertion
   * @returns {string | null}
   */
  #audienceProblem (assertion) {
    let claims

    try {
      claims = decodeJwt(assertion)
    } catch {
      return 'client_assertion is not a JWT'
    }

    const audiences = [claims.aud].flat().filter(Boolean)

    if (audiences.includes(this.audience)) {
      return null
    }

    return `client_assertion is for audience ${JSON.stringify(audiences)}, not "${this.audience}". It may be a real credential: set the client's ENTRA_FEDERATED_AUDIENCE to "${this.audience}" wherever it uses the stub`
  }

  #getKeySet () {
    if (this.#keySet) {
      return this.#keySet
    }

    // jose fetches the keys when first needed, caches them, and fetches them
    // again when a token names a key it does not have. Its fetch goes
    // through CDP's proxy, by NODE_USE_ENV_PROXY.
    const remote = createRemoteJWKSet(new URL(this.jwksUri))

    this.#keySet = async (header, token) => {
      try {
        return await remote(header, token)
      } catch (error) {
        if (error instanceof errors.JWKSNoMatchingKey) {
          throw error
        }

        throw new KeysUnreadableError(error)
      }
    }

    return this.#keySet
  }
}

/**
 * @private
 * The keys at CDP_JWT_JWKS_URI could not be fetched or were not a key set:
 * a fault, not a bad assertion, so it is named as one.
 */
class KeysUnreadableError extends Error {
  /**
   * @param {Error} cause
   */
  constructor (cause) {
    super(`the keys at CDP_JWT_JWKS_URI could not be read (${cause.message})`, { cause })
  }
}

/**
 * @private
 * @param {Error} error
 * @returns {string}
 */
function _describe (error) {
  if (error instanceof errors.JWKSNoMatchingKey) {
    return 'it is not signed by a key CDP publishes'
  }

  if (error instanceof errors.JWSSignatureVerificationFailed) {
    return 'its signature is wrong'
  }

  return error.message
}

export { AssertionVerifier }
