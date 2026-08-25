/**
 * Streamable HTTP entry point.
 *
 * Mainly for local development against a host that speaks HTTP — including the
 * `basic-host` example in ext-apps.
 *
 * Sessions are real rather than per-request. The first version created a fresh
 * server per request, which works for stateless tools and silently breaks
 * anything holding state between calls: the attestation minted while serving
 * the app resource belonged to a server instance that no longer existed by the
 * time the widget called a tool, so every widget call was rejected as
 * `unknown`. The in-memory tests could not see it — they share one instance.
 */
import { randomUUID } from 'node:crypto'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import express from 'express'
import { createServer } from '../server.ts'

const PORT = Number(process.env.PORT ?? 3001)
const app = express()
app.use(express.json())

app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin ?? '*')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, mcp-session-id, mcp-protocol-version')
  res.setHeader('Access-Control-Expose-Headers', 'mcp-session-id')
  if (req.method === 'OPTIONS') return res.sendStatus(204)
  next()
})

const sessions = new Map<string, StreamableHTTPServerTransport>()

app.all('/mcp', async (req, res) => {
  const sessionId = req.headers['mcp-session-id'] as string | undefined
  const existing = sessionId ? sessions.get(sessionId) : undefined

  if (existing) {
    await existing.handleRequest(req, res, req.body)
    return
  }

  if (sessionId) {
    res.status(404).json({
      jsonrpc: '2.0',
      error: { code: -32001, message: 'Unknown session' },
      id: null,
    })
    return
  }

  // No session header: this is an initialize. One server, one transport, kept
  // for the life of the session so per-session state survives between calls.
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: () => randomUUID(),
    onsessioninitialized: (id) => sessions.set(id, transport),
  })
  transport.onclose = () => {
    if (transport.sessionId) sessions.delete(transport.sessionId)
  }

  await createServer().connect(transport)
  await transport.handleRequest(req, res, req.body)
})

app.listen(PORT, () => console.log(`plate-cost MCP server on http://localhost:${PORT}/mcp`))
