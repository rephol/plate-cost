import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { ATTESTATION_KEY } from 'mcp-app-attest'
import { createServer } from '../server.ts'

const RECIPE = {
  name: 'nasi goreng',
  yieldPortions: 4,
  ingredients: [
    { name: 'rice', purchasePrice: 12000, purchaseQuantity: 1, unit: 'kg', usedQuantity: 600, usedUnit: 'g' },
  ],
}

async function connect() {
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([createServer().connect(b), client.connect(a)])
  return client
}

/** The token the server substituted into the served document. */
function tokenFrom(html: string): string {
  // `<expiry>.<nonce>.<hmac>` — digits, then two base64url segments.
  const m = html.match(/\d{10,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{40,}/g)
  assert.ok(m?.length, 'expected a signed token in the served document')
  return m[m.length - 1] as string
}

test('the full loop: served token round-trips and is trusted', async () => {
  const client = await connect()
  const res: any = await client.readResource({ uri: 'ui://plate-cost/mcp-app.html' })
  const token = tokenFrom(res.contents[0].text)

  const called: any = await client.callTool({
    name: 'cost-recipe',
    arguments: RECIPE,
    _meta: { [ATTESTATION_KEY]: token },
  })

  assert.equal(called.structuredContent.inputsFrom, 'app')
  assert.doesNotMatch(called.content[0].text, /came from the model/)
})

test('a token from a different server instance is rejected', async () => {
  const mine = await connect()
  const theirs = await connect()

  const res: any = await theirs.readResource({ uri: 'ui://plate-cost/mcp-app.html' })
  const foreign = tokenFrom(res.contents[0].text)

  const called: any = await mine.callTool({
    name: 'cost-recipe',
    arguments: RECIPE,
    _meta: { [ATTESTATION_KEY]: foreign },
  })
  assert.equal(called.structuredContent.inputsFrom, 'model')
})
