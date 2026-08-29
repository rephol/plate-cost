/**
 * stdio entry point — how Claude Desktop and most MCP clients run a server.
 *
 * Nothing may be written to stdout except protocol traffic: stdout *is* the
 * transport. Diagnostics go to stderr, which is why the debug logging in
 * `server.ts` uses `console.error`.
 */
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { createServer } from '../server.ts'

const transport = new StdioServerTransport()
await createServer().connect(transport)

// stderr, deliberately: a stdout write here would corrupt the first message.
console.error('plate-cost MCP server ready on stdio')
