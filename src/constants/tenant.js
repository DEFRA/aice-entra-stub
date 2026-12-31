// The tenant every user's `tid` claim names. No Entra tenant has it, so a
// service keeps the stub's users apart from anyone signing in for real.
const STUB_TENANT_ID = 'entra-stub'

export { STUB_TENANT_ID }
