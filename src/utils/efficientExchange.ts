import type { EnrichedMarket, FormattedItem } from '@/types/markets'
import { computeTransactionGoldFee, getItemGoldFee } from '@/utils/itemFormatter'

export type EfficientExchangeSortBy = 'savings' | 'liquidity' | 'gold'

export interface ExchangeLegSummary {
  marketId: string
  league: string
  fromItem: FormattedItem
  toItem: FormattedItem
  /** Units of toItem received per 1 unit of fromItem */
  rate: number
  fromVolume: number
  toVolume: number
  minLegVolume: number
  /** Units of fromItem spent on this leg for the requested targetAmount */
  spendAmount: number
  /** Units of toItem received on this leg for the requested targetAmount */
  receiveAmount: number
  baseGoldFee: number | null
  legGoldFee: number | null
}

export interface DirectExchangeBenchmark {
  leg: ExchangeLegSummary
  /** Total units of X required to buy targetAmount of Z directly */
  costX: number
  totalGold: number | null
}

export interface TwoHopExchangeRoute {
  id: string
  league: string
  fromItem: FormattedItem
  midItem: FormattedItem
  toItem: FormattedItem
  leg1: ExchangeLegSummary
  leg2: ExchangeLegSummary
  /** Units of Z received per 1 unit of X via X -> Y -> Z */
  combinedRate: number
  /** Total units of X required to obtain targetAmount of Z */
  costX: number
  /** Units of intermediate currency Y passed between leg1 and leg2 */
  midAmountY: number
  /** Positive when this route costs fewer X than direct X -> Z */
  savedX: number | null
  /** Cost savings % vs direct X -> Z: (directCostX - costX) / directCostX * 100 */
  savingsPercent: number | null
  isBetterThanDirect: boolean
  bottleneckVolume: number
  totalGold: number | null
  extraGoldVsDirect: number | null
}

export interface EfficientExchangeResult {
  direct: DirectExchangeBenchmark | null
  routes: TwoHopExchangeRoute[]
  totalCandidates: number
  betterCount: number
}

interface DirectedEdge {
  marketId: string
  league: string
  fromItem: FormattedItem
  toItem: FormattedItem
  rate: number
  fromVolume: number
  toVolume: number
  minLegVolume: number
}

export interface EfficientExchangeOptions {
  league: string
  fromItemId: string
  toItemId: string
  /** Target units of `toItem` (Z) the user wants to obtain */
  targetAmount: number
  minVolume: number
  sortBy: EfficientExchangeSortBy
  onlyBetterThanDirect: boolean
  maxResults?: number
}

export const COMMON_CURRENCY_IDS: readonly string[] = [
  'Metadata/Items/Currency/CurrencyAddModToRare', // Exalted Orb
  'Metadata/Items/Currency/CurrencyModValues', // Divine Orb
  'Metadata/Items/Currency/CurrencyRerollRare', // Chaos Orb
  'Metadata/Items/Currency/CurrencyUpgradeMagicToRare', // Regal Orb
  'Metadata/Items/Currency/CurrencyUpgradeToRare', // Orb of Alchemy
  'Metadata/Items/Currency/CurrencyUpgradeRandomly', // Orb of Chance
  'Metadata/Items/Currency/CurrencyCorrupt', // Vaal Orb
  'Metadata/Items/Currency/CurrencyRemoveMod', // Orb of Annulment
  'Metadata/Items/Currency/CurrencyDuplicate', // Mirror of Kalandra
  'Metadata/Items/Currency/CurrencyAddModToRare2', // Greater Exalted Orb
  'Metadata/Items/Currency/CurrencyAddModToRare3', // Perfect Exalted Orb
  'Metadata/Items/Currency/CurrencyRerollRare2', // Greater Chaos Orb
  'Metadata/Items/Currency/CurrencyRerollRare3', // Perfect Chaos Orb
  'Metadata/Items/Currency/CurrencyAddSkillGemSocket3', // Lesser Jeweller's Orb
  'Metadata/Items/Currency/CurrencyAddSkillGemSocket4', // Greater Jeweller's Orb
  'Metadata/Items/Currency/CurrencyAddSkillGemSocket5', // Perfect Jeweller's Orb
  'Metadata/Items/Currency/CurrencyGemQuality', // Gemcutter's Prism
  'Metadata/Items/Currency/CurrencyAddEquipmentSocket', // Artificer's Orb
]

function buildLegSummary(
  edge: DirectedEdge,
  spendAmount: number,
  receiveAmount: number,
): ExchangeLegSummary {
  return {
    marketId: edge.marketId,
    league: edge.league,
    fromItem: edge.fromItem,
    toItem: edge.toItem,
    rate: edge.rate,
    fromVolume: edge.fromVolume,
    toVolume: edge.toVolume,
    minLegVolume: edge.minLegVolume,
    spendAmount,
    receiveAmount,
    baseGoldFee: getItemGoldFee(edge.toItem.id),
    legGoldFee: computeTransactionGoldFee(edge.toItem.id, receiveAmount),
  }
}

/**
 * Finds the most efficient 2-hop exchange routes (X -> Y -> Z) in a single league
 * and compares each against the direct trade (X -> Z).
 */
export function findEfficientExchanges(
  markets: EnrichedMarket[],
  options: EfficientExchangeOptions,
): EfficientExchangeResult {
  const { league, fromItemId, toItemId, minVolume, sortBy, onlyBetterThanDirect } = options
  const targetAmount = Math.max(0.0001, Number.isFinite(options.targetAmount) ? options.targetAmount : 1)
  const maxResults = options.maxResults ?? 40

  if (!league || !fromItemId || !toItemId || fromItemId === toItemId) {
    return { direct: null, routes: [], totalCandidates: 0, betterCount: 0 }
  }

  // Adjacency for edges from X (X -> Y) and edges into Z (Y -> Z), plus direct X -> Z
  const fromXEdges = new Map<string, DirectedEdge>()
  const toZEdges = new Map<string, DirectedEdge>()
  let directEdge: DirectedEdge | null = null

  for (const m of markets) {
    if (m.league !== league) continue
    if (m.avgQuotePerBase === null || m.avgQuotePerBase <= 0) continue

    const minLegVolume = Math.min(m.baseVolume, m.quoteVolume)

    // Forward edge: base -> quote
    const fwd: DirectedEdge = {
      marketId: m.marketId,
      league: m.league,
      fromItem: m.baseItem,
      toItem: m.quoteItem,
      rate: m.avgQuotePerBase,
      fromVolume: m.baseVolume,
      toVolume: m.quoteVolume,
      minLegVolume,
    }

    // Reverse edge: quote -> base
    const rev: DirectedEdge = {
      marketId: m.marketId,
      league: m.league,
      fromItem: m.quoteItem,
      toItem: m.baseItem,
      rate: 1 / m.avgQuotePerBase,
      fromVolume: m.quoteVolume,
      toVolume: m.baseVolume,
      minLegVolume,
    }

    for (const edge of [fwd, rev]) {
      if (edge.fromItem.id === fromItemId && edge.toItem.id === toItemId) {
        directEdge = edge
        continue
      }

      if (!m.isLiveOverride && edge.minLegVolume < minVolume) continue

      if (edge.fromItem.id === fromItemId && edge.toItem.id !== toItemId) {
        fromXEdges.set(edge.toItem.id, edge)
      } else if (edge.toItem.id === toItemId && edge.fromItem.id !== fromItemId) {
        toZEdges.set(edge.fromItem.id, edge)
      }
    }
  }

  let direct: DirectExchangeBenchmark | null = null
  if (directEdge) {
    const costX = targetAmount / directEdge.rate
    const leg = buildLegSummary(directEdge, costX, targetAmount)
    direct = {
      leg,
      costX,
      totalGold: leg.legGoldFee,
    }
  }

  const allRoutes: TwoHopExchangeRoute[] = []

  for (const [midId, edge1] of fromXEdges.entries()) {
    const edge2 = toZEdges.get(midId)
    if (!edge2) continue

    const combinedRate = edge1.rate * edge2.rate
    if (!Number.isFinite(combinedRate) || combinedRate <= 0) continue

    const midAmountY = targetAmount / edge2.rate
    const costX = midAmountY / edge1.rate

    const leg1 = buildLegSummary(edge1, costX, midAmountY)
    const leg2 = buildLegSummary(edge2, midAmountY, targetAmount)

    const savedX = direct ? direct.costX - costX : null
    const savingsPercent =
      direct && direct.costX > 0 && savedX !== null ? (savedX / direct.costX) * 100 : null
    const isBetterThanDirect = direct ? costX < direct.costX : true

    const totalGold =
      leg1.legGoldFee !== null && leg2.legGoldFee !== null
        ? leg1.legGoldFee + leg2.legGoldFee
        : null
    const extraGoldVsDirect =
      totalGold !== null && direct && direct.totalGold !== null
        ? totalGold - direct.totalGold
        : null

    const bottleneckVolume = Math.min(edge1.minLegVolume, edge2.minLegVolume)

    allRoutes.push({
      id: `${league}::${fromItemId}->${midId}->${toItemId}`,
      league,
      fromItem: edge1.fromItem,
      midItem: edge1.toItem,
      toItem: edge2.toItem,
      leg1,
      leg2,
      combinedRate,
      costX,
      midAmountY,
      savedX,
      savingsPercent,
      isBetterThanDirect,
      bottleneckVolume,
      totalGold,
      extraGoldVsDirect,
    })
  }

  const betterCount = allRoutes.filter((r) => r.isBetterThanDirect).length
  const filtered =
    direct && onlyBetterThanDirect
      ? allRoutes.filter((r) => r.isBetterThanDirect)
      : allRoutes

  filtered.sort((a, b) => {
    if (sortBy === 'liquidity') {
      if (b.bottleneckVolume !== a.bottleneckVolume) {
        return b.bottleneckVolume - a.bottleneckVolume
      }
      return a.costX - b.costX
    }
    if (sortBy === 'gold') {
      const ga = a.totalGold ?? Number.POSITIVE_INFINITY
      const gb = b.totalGold ?? Number.POSITIVE_INFINITY
      if (ga !== gb) return ga - gb
      return a.costX - b.costX
    }
    // Default: lowest costX (most savings)
    if (a.costX !== b.costX) return a.costX - b.costX
    return b.bottleneckVolume - a.bottleneckVolume
  })

  return {
    direct,
    routes: filtered.slice(0, maxResults),
    totalCandidates: allRoutes.length,
    betterCount,
  }
}
