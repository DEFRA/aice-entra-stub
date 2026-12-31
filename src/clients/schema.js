import Joi from 'joi'

// A user's username must be on `.test`, a domain reserved so it can never
// have a real mailbox: nobody can be signed in as a real person by mistake.
const TEST_USERNAME = /^[^@\s]+@([a-z0-9-]+\.)*test$/i

const userSchema = Joi.object({
  username: Joi.string().pattern(TEST_USERNAME).required()
    .messages({ 'string.pattern.base': '{#label} must be an address on .test, so it can never be a real person\'s' }),
  name: Joi.string().required(),
  roles: Joi.array().items(Joi.string()).unique().default([])
})

const clientSchema = Joi.object({
  clientId: Joi.string().required(),
  name: Joi.string().required(),
  // The CDP service, whose ECS task role must have asked for the client's
  // assertions: one client cannot pass for another.
  service: Joi.string().pattern(/^[a-z0-9-]+$/).required(),
  redirectUris: Joi.array()
    .items(Joi.string().uri({ scheme: ['http', 'https'] }))
    .min(1)
    .unique()
    .required(),
  // For local runs, where there is no STS to give an assertion. Refused
  // outside local, so no secret is kept in the bucket.
  secret: Joi.string(),
  users: Joi.array().items(userSchema).min(1)
    .unique((a, b) => a.username.toLowerCase() === b.username.toLowerCase())
    .required()
})

const clientsDocumentSchema = Joi.object({
  clients: Joi.array().items(clientSchema).min(1).unique('clientId').required()
})

/**
 * Checks a clients file and returns it with defaults applied.
 *
 * @param {unknown} document - the file's parsed JSON
 * @param {{ allowSecrets: boolean }} options - whether clients may have
 *   secrets, which is so only locally
 * @returns {{ clients: object[] }}
 * @throws {Error} Naming everything that is wrong
 */
function validateClientsDocument (document, { allowSecrets }) {
  const { value, error } = clientsDocumentSchema.validate(document, {
    abortEarly: false
  })

  if (error) {
    throw new Error(`The clients file is not valid: ${error.message}`)
  }

  const withSecrets = value.clients.filter((client) => client.secret)

  if (!allowSecrets && withSecrets.length > 0) {
    const ids = withSecrets.map((client) => client.clientId).join(', ')

    throw new Error(`The clients file is not valid: client secrets are for local runs only, and ${ids} has one`)
  }

  return value
}

export { validateClientsDocument }
