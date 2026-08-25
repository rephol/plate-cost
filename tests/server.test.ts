import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createServer } from '../server.ts'

const RECIPE = {
  name: 'nasi goreng',
  yieldPortions: 4,
  overheadPerPortion: 1500,
  ingredients: [
    { name: 'rice', purchasePrice: 12000, purchaseQuantity: 1, unit: 'kg', usedQuantity: 600, usedUnit: 'g' },
  ],
}

async function connect() {
  const [a, b] = InMemoryTransport.createLinkedPair()
  const server = createServer()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(b), client.connect(a)])
  return client
}

test('exposes both tools with UI metadata', async () => {
  const client = await connect()
  const { tools } = await client.listTools()
  const names = tools.map((t) => t.name).sort()
  assert.deepEqual(names, ['cost-recipe', 'price-portion'])
  for (const t of tools) {
    assert.equal((t._meta as any)?.ui?.resourceUri, 'ui://plate-cost/mcp-app.html')
  }
})

test('a call without an attestation is labelled as model-sourced', async () => {
  const client = await connect()
  const res: any = await client.callTool({ name: 'cost-recipe', arguments: RECIPE })
  assert.equal(res.structuredContent.inputsFrom, 'model')
  assert.match(res.content[0].text, /came from the model/)
  assert.equal(res.structuredContent.perPortion, 3300)
})

test('pricing reports margin and markup separately', async () => {
  const client = await connect()
  const res: any = await client.callTool({
    name: 'price-portion',
    arguments: { cost: 1000, targetMarginPct: 0.6 },
  })
  assert.equal(res.structuredContent.price, 2500)
  assert.equal(res.structuredContent.marginPct, 0.6)
  assert.equal(res.structuredContent.markupPct, 1.5)
})
