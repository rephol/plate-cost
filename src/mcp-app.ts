import {
  App,
  applyDocumentTheme,
  applyHostFonts,
  applyHostStyleVariables,
  type McpUiHostContext,
} from '@modelcontextprotocol/ext-apps'
import { costRecipe, describePrice, type Ingredient, type Unit } from './costing.ts'
import { TOKEN_PLACEHOLDER, attestedMeta } from 'mcp-app-attest/widget'
import './mcp-app.css'

// Replaced by the server when it serves this resource. If it is still the
// placeholder we are running outside a host (vite dev), and `attestedMeta`
// sends no key at all — so the call is labelled model-sourced, which is the
// honest answer, rather than looking like a forged token.
const TOKEN = TOKEN_PLACEHOLDER

const UNITS: Unit[] = ['g', 'kg', 'ml', 'l', 'pcs']

let rows: Ingredient[] = [
  { name: 'rice', purchasePrice: 12000, purchaseQuantity: 1, unit: 'kg', usedQuantity: 600, usedUnit: 'g' },
  { name: 'egg', purchasePrice: 28000, purchaseQuantity: 30, unit: 'pcs', usedQuantity: 4, usedUnit: 'pcs' },
  { name: 'shallot', purchasePrice: 35000, purchaseQuantity: 1, unit: 'kg', usedQuantity: 80, usedUnit: 'g', wastePct: 0.2 },
]
let recipeName = 'nasi goreng'
let portions = 4
let overhead = 1500
let margin = 0.65

const idr = (n: number) =>
  new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(n)
const pct = (n: number) => `${Math.round(n * 1000) / 10}%`
const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

function render() {
  const cost = costRecipe({ name: recipeName, ingredients: rows, yieldPortions: portions, overheadPerPortion: overhead })
  const pricing = describePrice(cost.perPortion, cost.perPortion / (1 - margin))

  el('rows').innerHTML = rows
    .map(
      (r, i) => `<tr>
      <td><input data-i="${i}" data-f="name" value="${r.name}"></td>
      <td><input data-i="${i}" data-f="purchasePrice" type="number" value="${r.purchasePrice}"></td>
      <td><input data-i="${i}" data-f="purchaseQuantity" type="number" value="${r.purchaseQuantity}" class="qty"></td>
      <td>${sel(i, 'unit', r.unit)}</td>
      <td><input data-i="${i}" data-f="usedQuantity" type="number" value="${r.usedQuantity}" class="qty"></td>
      <td>${sel(i, 'usedUnit', r.usedUnit)}</td>
      <td><input data-i="${i}" data-f="wastePct" type="number" step="0.05" min="0" max="0.95" value="${r.wastePct ?? 0}" class="qty"></td>
      <td class="num">${idr(cost.breakdown[i].totalCost)}</td>
      <td class="num dim">${pct(cost.breakdown[i].share)}</td>
      <td><button data-del="${i}" title="Remove">×</button></td>
    </tr>`,
    )
    .join('')

  el('summary').innerHTML = `
    <div><span>Ingredients / portion</span><b>${idr(cost.ingredientCostPerPortion)}</b></div>
    <div><span>Overhead / portion</span><b>${idr(cost.overheadPerPortion)}</b></div>
    <div class="total"><span>Cost / portion</span><b>${idr(cost.perPortion)}</b></div>
    <div class="price"><span>Sell at</span><b>${idr(pricing.price)}</b></div>
    <div><span>Profit / portion</span><b>${idr(pricing.profit)}</b></div>
    <div class="dim"><span>Margin ${pct(pricing.marginPct)} · markup ${pct(pricing.markupPct)} · food cost ${pct(pricing.foodCostPct)}</span></div>`

  el<HTMLOutputElement>('margin-out').value = pct(margin)
}

const sel = (i: number, f: string, v: string) =>
  `<select data-i="${i}" data-f="${f}">${UNITS.map(
    (u) => `<option${u === v ? ' selected' : ''}>${u}</option>`,
  ).join('')}</select>`

document.addEventListener('input', (e) => {
  const t = e.target as HTMLInputElement
  if (t.dataset.i === undefined) return
  const row = rows[Number(t.dataset.i)] as unknown as Record<string, unknown>
  const field = t.dataset.f!
  row[field] = field === 'name' || field === 'unit' || field === 'usedUnit' ? t.value : Number(t.value)
  render()
})

document.addEventListener('click', (e) => {
  const t = e.target as HTMLElement
  if (t.dataset.del !== undefined) {
    rows.splice(Number(t.dataset.del), 1)
    render()
  }
})

el('add').addEventListener('click', () => {
  rows.push({ name: 'new item', purchasePrice: 0, purchaseQuantity: 1, unit: 'g', usedQuantity: 0, usedUnit: 'g' })
  render()
})

for (const [id, set] of [
  ['portions', (v: number) => (portions = Math.max(1, v))],
  ['overhead', (v: number) => (overhead = v)],
] as const) {
  el(id).addEventListener('input', (e) => {
    set(Number((e.target as HTMLInputElement).value))
    render()
  })
}

el('margin').addEventListener('input', (e) => {
  margin = Number((e.target as HTMLInputElement).value) / 100
  render()
})

el('recipe-name').addEventListener('input', (e) => {
  recipeName = (e.target as HTMLInputElement).value
  render()
})

// --- host wiring ------------------------------------------------------------

const app = new App({ name: 'plate-cost', version: '0.1.0' })

app.ontoolinput = (params) => {
  // The model proposed a recipe. Load it so the user can correct it rather
  // than arguing with it in prose.
  const r = (params as { arguments?: Record<string, unknown> })?.arguments
  if (!r) return
  if (Array.isArray(r.ingredients) && r.ingredients.length) rows = r.ingredients as Ingredient[]
  if (typeof r.name === 'string') (el<HTMLInputElement>('recipe-name').value = recipeName = r.name)
  if (typeof r.yieldPortions === 'number') (el<HTMLInputElement>('portions').value = String((portions = r.yieldPortions)))
  if (typeof r.overheadPerPortion === 'number')
    (el<HTMLInputElement>('overhead').value = String((overhead = r.overheadPerPortion)))
  render()
}

app.onhostcontextchanged = (ctx: McpUiHostContext) => {
  if (ctx.theme) applyDocumentTheme(ctx.theme)
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables)
  if (ctx.styles?.css?.fonts) applyHostFonts(ctx.styles.css.fonts)
}

app.onerror = console.error

el('send').addEventListener('click', async () => {
  const cost = costRecipe({ name: recipeName, ingredients: rows, yieldPortions: portions, overheadPerPortion: overhead })
  await app.callServerTool({
    name: 'cost-recipe',
    arguments: { name: recipeName, ingredients: rows, yieldPortions: portions, overheadPerPortion: overhead },
    // The attestation: these numbers came from the form, not from the model.
    _meta: attestedMeta(TOKEN),
  } as Parameters<typeof app.callServerTool>[0])

  await app.sendMessage({
    role: 'user',
    content: [
      {
        type: 'text',
        text:
          `I costed ${recipeName}: ${idr(cost.perPortion)} per portion at ${portions} portions per batch, ` +
          `and I want a ${pct(margin)} margin.`,
      },
    ],
  })
})

render()
app.connect().then(() => {
  const ctx = app.getHostContext()
  if (ctx) app.onhostcontextchanged?.(ctx)
})
