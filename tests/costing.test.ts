import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  UnitMismatch,
  convert,
  costRecipe,
  describePrice,
  priceForMargin,
  priceForMarkup,
  type Recipe,
} from '../src/costing.ts'

test('converts within a family and refuses across families', () => {
  assert.equal(convert(1.5, 'kg', 'g'), 1500)
  assert.equal(convert(250, 'ml', 'l'), 0.25)
  assert.throws(() => convert(1, 'kg', 'l'), UnitMismatch)
  assert.throws(() => convert(1, 'pcs', 'g'), UnitMismatch)
})

test('waste means buying more, not using more', () => {
  // 1kg costs 40,000. The recipe uses 500g of trimmed product at 50% waste,
  // so a full kilo must be bought: 40,000, not 30,000.
  const recipe: Recipe = {
    name: 'waste check',
    yieldPortions: 1,
    ingredients: [
      {
        name: 'beef',
        purchasePrice: 40_000,
        purchaseQuantity: 1,
        unit: 'kg',
        usedQuantity: 500,
        usedUnit: 'g',
        wastePct: 0.5,
      },
    ],
  }
  const cost = costRecipe(recipe)
  assert.equal(cost.perPortion, 40_000)
  assert.equal(cost.breakdown[0].usableCost, 20_000)
  assert.equal(cost.breakdown[0].wasteCost, 20_000)
})

test('costs a batch across units and splits it per portion', () => {
  const nasiGoreng: Recipe = {
    name: 'nasi goreng',
    yieldPortions: 4,
    overheadPerPortion: 1_500,
    ingredients: [
      { name: 'rice', purchasePrice: 12_000, purchaseQuantity: 1, unit: 'kg', usedQuantity: 600, usedUnit: 'g' },
      { name: 'egg', purchasePrice: 28_000, purchaseQuantity: 30, unit: 'pcs', usedQuantity: 4, usedUnit: 'pcs' },
      {
        name: 'shallot',
        purchasePrice: 35_000,
        purchaseQuantity: 1,
        unit: 'kg',
        usedQuantity: 80,
        usedUnit: 'g',
        wastePct: 0.2,
      },
      { name: 'oil', purchasePrice: 20_000, purchaseQuantity: 1, unit: 'l', usedQuantity: 60, usedUnit: 'ml' },
    ],
  }

  const cost = costRecipe(nasiGoreng)
  // rice 7,200 + egg 3,733.33 + shallot 3,500 + oil 1,200 = 15,633.33
  assert.equal(cost.ingredientCostPerPortion, round2(15_633.33 / 4))
  assert.equal(cost.overheadPerPortion, 1_500)
  assert.equal(cost.perPortion, round2(15_633.33 / 4 + 1_500))

  const shares = cost.breakdown.reduce((s, r) => s + r.share, 0)
  assert.ok(Math.abs(shares - 1) < 0.001, `shares should sum to 1, got ${shares}`)
})

test('margin and markup are not the same number', () => {
  // The classic confusion: 60% markup is a 37.5% margin.
  const marked = priceForMarkup(1_000, 0.6)
  assert.equal(marked.price, 1_600)
  assert.equal(marked.markupPct, 0.6)
  assert.equal(marked.marginPct, 0.375)

  // And a 60% margin needs a 150% markup.
  const margined = priceForMargin(1_000, 0.6)
  assert.equal(margined.price, 2_500)
  assert.equal(margined.marginPct, 0.6)
  assert.equal(margined.markupPct, 1.5)
})

test('food cost percentage is the complement of margin', () => {
  const p = priceForMargin(10_000, 0.65)
  assert.equal(p.foodCostPct, 0.35)
  assert.equal(p.price, round2(10_000 / 0.35))
})

test('rejects impossible inputs instead of returning nonsense', () => {
  assert.throws(() => priceForMargin(1_000, 1), RangeError)
  assert.throws(() => priceForMargin(1_000, 1.5), RangeError)
  assert.throws(() => priceForMargin(1_000, -0.1), RangeError)
  assert.throws(
    () =>
      costRecipe({
        name: 'x',
        yieldPortions: 0,
        ingredients: [],
      }),
    RangeError,
  )
  assert.throws(
    () =>
      costRecipe({
        name: 'x',
        yieldPortions: 1,
        ingredients: [
          { name: 'y', purchasePrice: 1, purchaseQuantity: 1, unit: 'kg', usedQuantity: 1, usedUnit: 'kg', wastePct: 1 },
        ],
      }),
    RangeError,
  )
})

test('describePrice round-trips against both pricing helpers', () => {
  const d = describePrice(4_000, 12_000)
  assert.equal(d.marginPct, 0.6667)
  assert.equal(d.markupPct, 2)
  assert.equal(priceForMarkup(4_000, 2).price, 12_000)
})

const round2 = (n: number) => Math.round(n * 100) / 100
