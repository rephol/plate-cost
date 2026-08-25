import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createServer } from '../server.ts'

async function connect() {
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([createServer().connect(b), client.connect(a)])
  return client
}

test('serves the widget with a fresh token substituted in', async () => {
  const client = await connect()
  const one: any = await client.readResource({ uri: 'ui://plate-cost/mcp-app.html' })
  const two: any = await client.readResource({ uri: 'ui://plate-cost/mcp-app.html' })

  const a = one.contents[0].text as string
  const b = two.contents[0].text as string

  assert.ok(!a.includes('__MCP_APP_ATTESTATION_TOKEN__'), 'placeholder must be replaced')
  assert.equal(a.length, b.length, 'documents differ only by the token')

  // Compare rather than parse: the bundle is minified, so any regex for the
  // token is really a regex for whatever the minifier did this week.
  let differing = 0
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) differing++
  assert.ok(differing > 0, 'each read must mint a distinct token')
  // The token is `<expiry>.<nonce>.<hmac>` (~74 chars) and `inject` replaces
  // every occurrence, so the bound covers a couple of substitutions.
  assert.ok(differing <= 200, `only tokens should differ, got ${differing} chars`)
})
