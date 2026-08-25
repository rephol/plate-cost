/**
 * Food costing arithmetic.
 *
 * Deliberately pure and dependency-free: this is the part a language model
 * must never do itself. Every number the widget shows comes from here.
 */

export type Unit = 'g' | 'kg' | 'ml' | 'l' | 'pcs'

/** Grams and millilitres are the base units. `pcs` converts to nothing else. */
const TO_BASE: Record<Unit, number> = { g: 1, kg: 1000, ml: 1, l: 1000, pcs: 1 }

const FAMILY: Record<Unit, 'mass' | 'volume' | 'count'> = {
  g: 'mass',
  kg: 'mass',
  ml: 'volume',
  l: 'volume',
  pcs: 'count',
}

export class UnitMismatch extends Error {
  constructor(from: Unit, to: Unit) {
    super(
      `Cannot convert ${from} to ${to}: ${FAMILY[from]} and ${FAMILY[to]} are ` +
        `different kinds of quantity. Convert by density yourself if you mean to.`,
    )
    this.name = 'UnitMismatch'
  }
}

export function convert(quantity: number, from: Unit, to: Unit): number {
  if (FAMILY[from] !== FAMILY[to]) throw new UnitMismatch(from, to)
  return (quantity * TO_BASE[from]) / TO_BASE[to]
}

export interface Ingredient {
  name: string
  /** What you paid, for `purchaseQuantity` of `unit`. */
  purchasePrice: number
  purchaseQuantity: number
  unit: Unit
  /** How much goes into one batch of the recipe. */
  usedQuantity: number
  usedUnit: Unit
  /**
   * Fraction lost to trimming, peeling, bones, evaporation — 0.2 means you
   * buy 1kg and 800g reaches the plate. Costed against the purchase weight,
   * because that is what you actually paid for.
   */
  wastePct?: number
}

export interface Recipe {
  name: string
  ingredients: Ingredient[]
  /** Portions produced by one batch. */
  yieldPortions: number
  /** Labour, packaging, gas — per portion, not per batch. */
  overheadPerPortion?: number
}

export interface IngredientCost {
  name: string
  /** Cost of the quantity used, before waste. */
  usableCost: number
  /** Extra cost attributable to waste. */
  wasteCost: number
  /** usableCost + wasteCost. */
  totalCost: number
  /** Share of the recipe's ingredient cost, 0–1. */
  share: number
}

export interface RecipeCost {
  perBatch: number
  perPortion: number
  ingredientCostPerPortion: number
  overheadPerPortion: number
  breakdown: IngredientCost[]
}

const round = (n: number, dp = 2) => Math.round(n * 10 ** dp) / 10 ** dp

/**
 * Cost one batch of a recipe, and one portion of it.
 *
 * Waste is applied as `used / (1 - wastePct)` — you must buy more than you
 * use. The common mistake is `used * (1 + wastePct)`, which understates:
 * at 50% waste you need to buy double, not one and a half times.
 */
export function costRecipe(recipe: Recipe): RecipeCost {
  if (recipe.yieldPortions <= 0) {
    throw new RangeError('yieldPortions must be greater than zero')
  }

  const rows = recipe.ingredients.map((ing) => {
    if (ing.purchaseQuantity <= 0) {
      throw new RangeError(`${ing.name}: purchaseQuantity must be greater than zero`)
    }
    const waste = ing.wastePct ?? 0
    if (waste < 0 || waste >= 1) {
      throw new RangeError(
        `${ing.name}: wastePct must be at least 0 and below 1 (got ${waste}). ` +
          `100% waste would mean an infinite purchase.`,
      )
    }

    const usedInPurchaseUnit = convert(ing.usedQuantity, ing.usedUnit, ing.unit)
    const unitPrice = ing.purchasePrice / ing.purchaseQuantity
    const usableCost = usedInPurchaseUnit * unitPrice
    const purchasedQty = usedInPurchaseUnit / (1 - waste)
    const totalCost = purchasedQty * unitPrice

    return {
      name: ing.name,
      usableCost: round(usableCost),
      wasteCost: round(totalCost - usableCost),
      totalCost: round(totalCost),
      share: 0,
    }
  })

  const ingredientTotal = rows.reduce((s, r) => s + r.totalCost, 0)
  for (const r of rows) r.share = ingredientTotal === 0 ? 0 : round(r.totalCost / ingredientTotal, 4)

  const overhead = recipe.overheadPerPortion ?? 0
  const ingredientPerPortion = ingredientTotal / recipe.yieldPortions

  return {
    perBatch: round(ingredientTotal + overhead * recipe.yieldPortions),
    perPortion: round(ingredientPerPortion + overhead),
    ingredientCostPerPortion: round(ingredientPerPortion),
    overheadPerPortion: round(overhead),
    breakdown: rows,
  }
}

export interface Pricing {
  cost: number
  price: number
  profit: number
  /** (price - cost) / price — the one caterers and accountants mean. */
  marginPct: number
  /** (price - cost) / cost — what you add on top. Always the larger number. */
  markupPct: number
  /** Cost as a share of price. The number F&B operators actually target. */
  foodCostPct: number
}

/**
 * Price a portion to hit a target **margin** (share of the selling price).
 *
 * Margin and markup are the classic confusion and they are not interchangeable:
 * a 60% markup is a 37.5% margin. This takes margin, because that is what
 * "we want 65% margin" means in a kitchen, and returns both so the difference
 * is visible rather than assumed.
 */
export function priceForMargin(cost: number, targetMarginPct: number): Pricing {
  if (targetMarginPct >= 1) {
    throw new RangeError(
      `Target margin must be below 1 (got ${targetMarginPct}). A margin of 1 ` +
        `means selling at infinite price; you may be thinking of markup.`,
    )
  }
  if (targetMarginPct < 0) throw new RangeError('Target margin cannot be negative')
  return describePrice(cost, cost / (1 - targetMarginPct))
}

/** Price a portion by adding a **markup** on top of cost. */
export function priceForMarkup(cost: number, markupPct: number): Pricing {
  if (markupPct < 0) throw new RangeError('Markup cannot be negative')
  return describePrice(cost, cost * (1 + markupPct))
}

/** Describe an already-decided price: what margin, markup and food cost is it? */
export function describePrice(cost: number, price: number): Pricing {
  return {
    cost: round(cost),
    price: round(price),
    profit: round(price - cost),
    marginPct: price === 0 ? 0 : round((price - cost) / price, 4),
    markupPct: cost === 0 ? 0 : round((price - cost) / cost, 4),
    foodCostPct: price === 0 ? 0 : round(cost / price, 4),
  }
}
