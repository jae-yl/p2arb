import type { ArbitrageLeg, ArbitrageOpportunity } from '@/types/markets'

export type RoundingMode = 'strict-unit' | 'small-lot'

export interface RoundedIntegerRatio {
  give: number
  get: number
  effectiveRate: number
  rawRate: number
  /** Negative percentage representing value lost to worst-case integer rounding */
  slippagePercent: number
  /** True when even 1 unit of `toItem` required exceeding `maxLotGive` */
  exceededLotCap: boolean
}

export interface AdjustedLeg {
  leg: ArbitrageLeg
  rounded: RoundedIntegerRatio
}

export interface DiscreteExecutionResult {
  startBudget: number
  lots1: number
  spentA: number
  leftoverA: number
  receivedB: number
  lots2: number
  spentB: number
  leftoverB: number
  receivedC: number
  lots3: number
  spentC: number
  leftoverC: number
  receivedA: number
  endTotalA: number
  netProfitA: number
  /** Pure realized return % on startBudget ignoring unspent B/C dust */
  discreteReturnPercent: number
  completedCycle: boolean
  /** Minimum integer units of A needed to execute at least 1 lot of Leg 1 -> Leg 2 -> Leg 3 */
  minUnitsToExecute: number
}

export interface LVAdjustedOpportunity {
  opportunity: ArbitrageOpportunity
  legs: [AdjustedLeg, AdjustedLeg, AdjustedLeg]
  rawProfitPercent: number
  adjustedMultiplier: number
  adjustedProfitPercent: number
  /** adjustedProfitPercent - rawProfitPercent (typically <= 0) */
  roundingDragPercent: number
  survivesRounding: boolean
  simulation: DiscreteExecutionResult
}

/**
 * Computes a guaranteed worst-case integer ratio (give : get) where `get / give <= rawRate`.
 *
 * - `strict-unit`:
 *   - If rawRate >= 1: `1 : floor(rawRate)` (e.g. `1 : 5.1` -> `1 : 5`)
 *   - If rawRate < 1: `ceil(1 / rawRate) : 1` (e.g. `2.3 : 1` -> `3 : 1`)
 *
 * - `small-lot`:
 *   - Searches whole-number `give` in `1..maxLotGive` with `get = floor(give * rawRate) >= 1`
 *     and picks the highest effective rate `get / give <= rawRate` (tie-break: smallest `give`).
 *   - Models having limited currency (e.g. only 9 units available instead of 40 for 23:40).
 */
export function computeWorstCaseIntegerRatio(
  rawRate: number,
  mode: RoundingMode,
  maxLotGive = 10,
): RoundedIntegerRatio {
  if (!Number.isFinite(rawRate) || rawRate <= 0) {
    return {
      give: 1,
      get: 1,
      effectiveRate: 1,
      rawRate,
      slippagePercent: 0,
      exceededLotCap: false,
    }
  }

  let give = 1
  let get = 1
  let exceededLotCap = false

  if (mode === 'strict-unit') {
    if (rawRate >= 1) {
      give = 1
      get = Math.max(1, Math.floor(rawRate))
    } else {
      give = Math.max(1, Math.ceil(1 / rawRate))
      get = 1
    }
  } else {
    const cap = Math.max(1, Math.min(200, Math.floor(maxLotGive)))
    let bestGive = -1
    let bestGet = -1
    let bestRate = -1

    for (let g = 1; g <= cap; g++) {
      const k = Math.floor(g * rawRate)
      if (k < 1) continue
      const eff = k / g
      // Strictly prefer higher effective rate (still <= rawRate); ties keep smaller `give`
      if (eff > bestRate + 1e-12) {
        bestRate = eff
        bestGive = g
        bestGet = k
      }
    }

    if (bestGive > 0) {
      give = bestGive
      get = bestGet
    } else {
      // Even `cap` units aren't enough to buy 1 unit of `toItem`
      give = Math.max(1, Math.ceil(1 / rawRate))
      get = 1
      exceededLotCap = true
    }
  }

  const effectiveRate = get / give
  const slippagePercent = ((effectiveRate - rawRate) / rawRate) * 100

  return {
    give,
    get,
    effectiveRate,
    rawRate,
    slippagePercent,
    exceededLotCap,
  }
}

/**
 * Simulates executing discrete whole-number trades through all 3 legs starting from `startBudget`
 * whole units of item A, tracking unspent remainders at each step.
 */
export function simulateDiscreteCycle(
  startBudget: number,
  ratios: readonly [{ give: number; get: number }, { give: number; get: number }, { give: number; get: number }],
): DiscreteExecutionResult {
  const safeBudget = Math.max(1, Math.floor(startBudget))
  const [r1, r2, r3] = ratios

  const g1 = Math.max(1, Math.floor(r1.give))
  const k1 = Math.max(1, Math.floor(r1.get))
  const g2 = Math.max(1, Math.floor(r2.give))
  const k2 = Math.max(1, Math.floor(r2.get))
  const g3 = Math.max(1, Math.floor(r3.give))
  const k3 = Math.max(1, Math.floor(r3.get))

  const lots1 = Math.floor(safeBudget / g1)
  const spentA = lots1 * g1
  const leftoverA = safeBudget - spentA
  const receivedB = lots1 * k1

  const lots2 = Math.floor(receivedB / g2)
  const spentB = lots2 * g2
  const leftoverB = receivedB - spentB
  const receivedC = lots2 * k2

  const lots3 = Math.floor(receivedC / g3)
  const spentC = lots3 * g3
  const leftoverC = receivedC - spentC
  const receivedA = lots3 * k3

  const endTotalA = leftoverA + receivedA
  const netProfitA = endTotalA - safeBudget
  const discreteReturnPercent = (netProfitA / safeBudget) * 100

  // Minimum whole units of A required to produce at least 1 lot on Leg 3:
  // Need receivedC >= g3 => lots2 >= ceil(g3 / k2) => receivedB >= lots2 * g2 => lots1 >= ceil(needB / k1) => needA = lots1 * g1
  const minLots2 = Math.ceil(g3 / k2)
  const minB = minLots2 * g2
  const minLots1 = Math.ceil(minB / k1)
  const minUnitsToExecute = minLots1 * g1

  return {
    startBudget: safeBudget,
    lots1,
    spentA,
    leftoverA,
    receivedB,
    lots2,
    spentB,
    leftoverB,
    receivedC,
    lots3,
    spentC,
    leftoverC,
    receivedA,
    endTotalA,
    netProfitA,
    discreteReturnPercent,
    completedCycle: receivedA > 0,
    minUnitsToExecute,
  }
}

export function buildLVAdjustedOpportunity(
  opportunity: ArbitrageOpportunity,
  mode: RoundingMode,
  maxLotGive: number,
  startBudget: number,
): LVAdjustedOpportunity {
  const leg0: AdjustedLeg = {
    leg: opportunity.legs[0],
    rounded: computeWorstCaseIntegerRatio(opportunity.legs[0].rate, mode, maxLotGive),
  }
  const leg1: AdjustedLeg = {
    leg: opportunity.legs[1],
    rounded: computeWorstCaseIntegerRatio(opportunity.legs[1].rate, mode, maxLotGive),
  }
  const leg2: AdjustedLeg = {
    leg: opportunity.legs[2],
    rounded: computeWorstCaseIntegerRatio(opportunity.legs[2].rate, mode, maxLotGive),
  }

  const adjustedMultiplier =
    leg0.rounded.effectiveRate * leg1.rounded.effectiveRate * leg2.rounded.effectiveRate
  const adjustedProfitPercent = (adjustedMultiplier - 1) * 100
  const roundingDragPercent = adjustedProfitPercent - opportunity.profitPercent

  const simulation = simulateDiscreteCycle(startBudget, [
    { give: leg0.rounded.give, get: leg0.rounded.get },
    { give: leg1.rounded.give, get: leg1.rounded.get },
    { give: leg2.rounded.give, get: leg2.rounded.get },
  ])

  return {
    opportunity,
    legs: [leg0, leg1, leg2],
    rawProfitPercent: opportunity.profitPercent,
    adjustedMultiplier,
    adjustedProfitPercent,
    roundingDragPercent,
    survivesRounding: adjustedProfitPercent > 0,
    simulation,
  }
}
