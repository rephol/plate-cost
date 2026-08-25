import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ATTESTATION_KEY, AttestationStore, attestationMeta } from '../src/provenance.ts'

test('accepts a token it minted', () => {
  const store = new AttestationStore()
  const meta = attestationMeta(store.issue())
  assert.deepEqual(store.verify(meta), { fromApp: true })
})

test('rejects a model-initiated call, which carries no token', () => {
  const store = new AttestationStore()
  store.issue()
  assert.deepEqual(store.verify(undefined), { fromApp: false, reason: 'missing' })
  assert.deepEqual(store.verify({}), { fromApp: false, reason: 'missing' })
})

test('rejects a guessed token', () => {
  const store = new AttestationStore()
  store.issue()
  const guess = { [ATTESTATION_KEY]: 'x'.repeat(43) }
  assert.deepEqual(store.verify(guess), { fromApp: false, reason: 'unknown' })
})

test('rejects malformed tokens without throwing', () => {
  const store = new AttestationStore()
  store.issue()
  assert.equal(store.verify({ [ATTESTATION_KEY]: '' }).reason, 'malformed')
  assert.equal(store.verify({ [ATTESTATION_KEY]: 42 }).reason, 'malformed')
  assert.equal(store.verify({ [ATTESTATION_KEY]: null }).reason, 'malformed')
})

test('expires tokens on a clock it does not control', () => {
  let now = 1_000_000
  const store = new AttestationStore({ ttlMs: 60_000, now: () => now })
  const meta = attestationMeta(store.issue())

  now += 59_000
  assert.equal(store.verify(meta).fromApp, true)

  now += 2_000
  assert.deepEqual(store.verify(meta), { fromApp: false, reason: 'expired' })
})

test('sweeps expired tokens rather than growing forever', () => {
  let now = 0
  const store = new AttestationStore({ ttlMs: 1_000, now: () => now })
  for (let i = 0; i < 50; i++) store.issue()
  assert.equal(store.size, 50)

  now += 1_001
  assert.equal(store.size, 0)
})

test('clear invalidates everything', () => {
  const store = new AttestationStore()
  const meta = attestationMeta(store.issue())
  store.clear()
  assert.deepEqual(store.verify(meta), { fromApp: false, reason: 'unknown' })
})

test('tokens are unique per issue', () => {
  const store = new AttestationStore()
  const tokens = new Set(Array.from({ length: 200 }, () => store.issue()))
  assert.equal(tokens.size, 200)
})
