import fs from 'node:fs/promises'
import path from 'node:path'
import {
  RESOURCE_MIME_TYPE,
  registerAppResource,
  registerAppTool,
} from '@modelcontextprotocol/ext-apps/server'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult, ReadResourceResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { costRecipe, describePrice, priceForMargin, type Recipe } from './src/costing.ts'
import { createAttestor } from 'mcp-app-attest'

const DIST_DIR = import.meta.filename.endsWith('.ts')
  ? path.join(import.meta.dirname, 'dist')
  : import.meta.dirname

const RESOURCE_URI = 'ui://plate-cost/mcp-app.html'

const unit = z.enum(['g', 'kg', 'ml', 'l', 'pcs'])

const ingredientSchema = z.object({
  name: z.string(),
  purchasePrice: z.number().positive(),
  purchaseQuantity: z.number().positive(),
  unit,
  usedQuantity: z.number().nonnegative(),
  usedUnit: unit,
  wastePct: z.number().min(0).max(0.99).optional(),
})

const recipeSchema = z.object({
  name: z.string(),
  ingredients: z.array(ingredientSchema).min(1),
  yieldPortions: z.number().positive(),
  overheadPerPortion: z.number().nonnegative().optional(),
})

export function createServer(): McpServer {
  const server = new McpServer({ name: 'plate-cost', version: '0.1.0' })
  // Secret from the environment when the process serving the resource may not
  // be the one verifying the call; otherwise a random per-process key.
  const attest = createAttestor({ secret: process.env.PLATE_COST_ATTEST_SECRET })

  registerAppTool(
    server,
    'cost-recipe',
    {
      title: 'Cost a recipe',
      description:
        'Cost one batch of a recipe and one portion of it, given ingredient purchase ' +
        'prices, quantities used, waste percentages and portion yield. Opens an ' +
        'interactive calculator. Do not compute food costs yourself — call this.',
      inputSchema: recipeSchema.shape,
      outputSchema: z.object({
        perBatch: z.number(),
        perPortion: z.number(),
        ingredientCostPerPortion: z.number(),
        overheadPerPortion: z.number(),
        breakdown: z.array(
          z.object({
            name: z.string(),
            usableCost: z.number(),
            wasteCost: z.number(),
            totalCost: z.number(),
            share: z.number(),
          }),
        ),
        inputsFrom: z.enum(['app', 'model']),
      }).shape,
      _meta: { ui: { resourceUri: RESOURCE_URI } },
    },
    async (args, extra): Promise<CallToolResult> => {
      const recipe = recipeSchema.parse(args) as Recipe
      const cost = costRecipe(recipe)

      // The point of the attestation: numbers a person typed into the widget
      // are measurements; the same fields arriving from the model are a guess
      // dressed as data. Both are costed — the caller is told which it got.
      const { fromApp, reason } = attest.verify(extra?._meta)
      const inputsFrom = fromApp ? 'app' : 'model'
      if (process.env.PLATE_COST_DEBUG) {
        console.error(
          `[provenance] inputsFrom=${inputsFrom}${reason ? ` reason=${reason}` : ''} ` +
            `meta=${JSON.stringify(extra?._meta ?? null)}`,
        )
      }

      const note = fromApp
        ? ''
        : '\n\nNote: these figures came from the model, not from the calculator. ' +
          'Confirm the purchase prices with the user before relying on them.'

      return {
        content: [
          {
            type: 'text',
            text:
              `${recipe.name}: ${fmt(cost.perPortion)} per portion ` +
              `(${fmt(cost.ingredientCostPerPortion)} ingredients + ` +
              `${fmt(cost.overheadPerPortion)} overhead), ` +
              `${fmt(cost.perBatch)} per batch of ${recipe.yieldPortions}.${note}`,
          },
        ],
        structuredContent: { ...cost, inputsFrom },
      }
    },
  )

  registerAppTool(
    server,
    'price-portion',
    {
      title: 'Price a portion',
      description:
        'Turn a portion cost into a selling price at a target margin, and report ' +
        'margin, markup and food-cost percentage. Margin and markup are different ' +
        'numbers — call this rather than converting between them yourself.',
      inputSchema: {
        cost: z.number().nonnegative(),
        targetMarginPct: z.number().min(0).max(0.99).optional(),
        price: z.number().positive().optional(),
      },
      outputSchema: z.object({
        cost: z.number(),
        price: z.number(),
        profit: z.number(),
        marginPct: z.number(),
        markupPct: z.number(),
        foodCostPct: z.number(),
      }).shape,
      _meta: { ui: { resourceUri: RESOURCE_URI } },
    },
    async ({ cost, targetMarginPct, price }): Promise<CallToolResult> => {
      const pricing =
        price !== undefined ? describePrice(cost, price) : priceForMargin(cost, targetMarginPct ?? 0.65)
      return {
        content: [
          {
            type: 'text',
            text:
              `Sell at ${fmt(pricing.price)} for ${fmt(pricing.profit)} profit — ` +
              `${pct(pricing.marginPct)} margin, ${pct(pricing.markupPct)} markup, ` +
              `${pct(pricing.foodCostPct)} food cost.`,
          },
        ],
        structuredContent: { ...pricing },
      }
    },
  )

  registerAppResource(
    server,
    RESOURCE_URI,
    RESOURCE_URI,
    { mimeType: RESOURCE_MIME_TYPE },
    async (): Promise<ReadResourceResult> => {
      const html = await fs.readFile(path.join(DIST_DIR, 'mcp-app.html'), 'utf-8')
      // Minted per read and substituted into the document the host renders. The
      // model is never shown this body, so it cannot echo the token back.
      // `inject` throws rather than serving a token-less document.
      return {
        contents: [
          { uri: RESOURCE_URI, mimeType: RESOURCE_MIME_TYPE, text: attest.inject(html) },
        ],
      }
    },
  )

  return server
}

const fmt = (n: number) =>
  new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(n)
const pct = (n: number) => `${Math.round(n * 1000) / 10}%`
