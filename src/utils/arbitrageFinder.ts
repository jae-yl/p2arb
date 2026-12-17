import type {
  ArbitrageLeg,
  ArbitrageOpportunity,
  ArbitrageSortBy,
  EnrichedMarket,
  FormattedItem,
} from '@/types/markets'

export const STALE_DRIFT_FACTOR = 0.1

const ANCHOR_PRIORITY: Record<string, number> = {
  'Metadata/Items/Currency/CurrencyModValues': 100, // Divine Orb
  'Metadata/Items/Currency/CurrencyAddModToRare': 90, // Exalted Orb
  'Metadata/Items/Currency/CurrencyRerollRare': 80, // Chaos Orb
  'Metadata/Items/Currency/CurrencyUpgradeMagicToRare': 70, // Regal Orb
  'Metadata/Items/Currency/CurrencyCorrupt': 65, // Vaal Orb
  'Metadata/Items/Currency/CurrencyRemoveMod': 60, // Orb of Annulment
  'Metadata/Items/Currency/CurrencyUpgradeToRare': 55, // Orb of Alchemy
  'Metadata/Items/Currency/CurrencyDuplicate': 50, // Mirror of Kalandra
}

export interface ArbitrageSearchOptions {
  minVolume: number
  startItemId: string | null
  includeMarginal: boolean
  sortBy: ArbitrageSortBy
  maxResults?: number
}

interface GraphEdge {
  market: EnrichedMarket
  marketKey: string
  /** Units of target received per 1 unit of source */
  rate: number
  originalRate: number | null
  isForward: boolean
  fromItem: FormattedItem
  toItem: FormattedItem
  fromVolume: number
  toVolume: number
  minLegVolume: number
}

export function makeMarketKey(league: string, marketId: string): string {
  return `${league}::${marketId}`
}

export function roundCleanRatio(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1
  if (value >= 100) return Number(value.toFixed(1))
  if (value >= 10) return Number(value.toFixed(2))
  if (value >= 1) return Number(value.toFixed(3))
  return Number(value.toPrecision(4))
}

export function rateToGiveGet(
  rate: number,
  liveBaseAmount: number | null,
  liveQuoteAmount: number | null,
  isForward: boolean,
): { give: number; get: number } {
  if (
    liveBaseAmount !== null &&
    liveQuoteAmount !== null &&
    liveBaseAmount > 0 &&
    liveQuoteAmount > 0
  ) {
    return isForward
      ? { give: liveBaseAmount, get: liveQuoteAmount }
      : { give: liveQuoteAmount, get: liveBaseAmount }
  }

  if (rate >= 1) {
    return { give: 1, get: roundCleanRatio(rate) }
  }
  return { give: roundCleanRatio(1 / rate), get: 1 }
}

function buildLeg(edge: GraphEdge): ArbitrageLeg {
  const { give, get } = rateToGiveGet(
    edge.rate,
    edge.market.liveBaseAmount,
    edge.market.liveQuoteAmount,
    edge.isForward,
  )

  return {
    marketKey: edge.marketKey,
    marketId: edge.market.marketId,
    league: edge.market.league,
    fromItem: edge.fromItem,
    toItem: edge.toItem,
    isForward: edge.isForward,
    rate: edge.rate,
    originalRate: edge.originalRate,
    defaultGive: give,
    defaultGet: get,
    rateLow: edge.rate * (1 - STALE_DRIFT_FACTOR),
    rateHigh: edge.rate * (1 + STALE_DRIFT_FACTOR),
    fromVolume: edge.fromVolume,
    toVolume: edge.toVolume,
    minLegVolume: edge.minLegVolume,
    isLiveOverride: edge.market.isLiveOverride,
  }
}

function chooseStartIndex(
  nodes: [string, string, string],
  preferredStartId: string | null,
  nodeVolumes: Map<string, number>,
): number {
  if (preferredStartId !== null) {
    const idx = nodes.indexOf(preferredStartId)
    if (idx !== -1) return idx
  }

  let bestIndex = 0
  let bestScore = -1
  for (let i = 0; i < 3; i++) {
    const id = nodes[i]!
    const priority = ANCHOR_PRIORITY[id] ?? 0
    const score = priority * 1_000_000_000 + (nodeVolumes.get(id) ?? 0)
    if (score > bestScore) {
      bestScore = score
      bestIndex = i
    }
  }
  return bestIndex
}

export function findTriangularArbitrage(
  markets: EnrichedMarket[],
  options: ArbitrageSearchOptions,
): ArbitrageOpportunity[] {
  const maxResults = options.maxResults ?? 40

  // Group eligible markets strictly by league so cycles never cross leagues
  const byLeague = new Map<string, EnrichedMarket[]>()
  for (const market of markets) {
    if (market.avgQuotePerBase === null || market.avgQuotePerBase <= 0) continue

    const minVol = Math.min(market.baseVolume, market.quoteVolume)
    if (!market.isLiveOverride && minVol < options.minVolume) continue

    let list = byLeague.get(market.league)
    if (!list) {
      list = []
      byLeague.set(market.league, list)
    }
    list.push(market)
  }

  const results: ArbitrageOpportunity[] = []

  for (const [league, leagueMarkets] of byLeague.entries()) {
    const adj = new Map<string, Map<string, GraphEdge>>()
    const nodeVolumes = new Map<string, number>()

    const addDirectedEdge = (fromId: string, toId: string, edge: GraphEdge) => {
      let neighbors = adj.get(fromId)
      if (!neighbors) {
        neighbors = new Map<string, GraphEdge>()
        adj.set(fromId, neighbors)
      }
      neighbors.set(toId, edge)
    }

    for (const m of leagueMarkets) {
      const rate = m.avgQuotePerBase!
      const origRate = m.originalAvgQuotePerBase
      const baseId = m.baseItem.id
      const quoteId = m.quoteItem.id
      const minLegVolume = Math.min(m.baseVolume, m.quoteVolume)
      const marketKey = makeMarketKey(league, m.marketId)

      nodeVolumes.set(baseId, (nodeVolumes.get(baseId) ?? 0) + m.baseVolume)
      nodeVolumes.set(quoteId, (nodeVolumes.get(quoteId) ?? 0) + m.quoteVolume)

      addDirectedEdge(baseId, quoteId, {
        market: m,
        marketKey,
        rate,
        originalRate: origRate,
        isForward: true,
        fromItem: m.baseItem,
        toItem: m.quoteItem,
        fromVolume: m.baseVolume,
        toVolume: m.quoteVolume,
        minLegVolume,
      })

      addDirectedEdge(quoteId, baseId, {
        market: m,
        marketKey,
        rate: 1 / rate,
        originalRate: origRate !== null && origRate > 0 ? 1 / origRate : null,
        isForward: false,
        fromItem: m.quoteItem,
        toItem: m.baseItem,
        fromVolume: m.quoteVolume,
        toVolume: m.baseVolume,
        minLegVolume,
      })
    }

    // Order nodes by ascending degree for fast Chiba-Nishizeki triangle listing
    const nodes = Array.from(adj.keys()).sort(
      (a, b) => (adj.get(a)?.size ?? 0) - (adj.get(b)?.size ?? 0),
    )
    const rank = new Map<string, number>()
    nodes.forEach((id, idx) => rank.set(id, idx))

    for (const u of nodes) {
      const uRank = rank.get(u)!
      const uNeighbors = adj.get(u)!

      for (const v of uNeighbors.keys()) {
        const vRank = rank.get(v)!
        if (vRank <= uRank) continue

        const vNeighbors = adj.get(v)!
        // Iterate over the smaller neighbor set
        const [smaller, larger] =
          uNeighbors.size <= vNeighbors.size ? [uNeighbors, vNeighbors] : [vNeighbors, uNeighbors]

        for (const w of smaller.keys()) {
          const wRank = rank.get(w)!
          if (wRank <= vRank) continue
          if (!larger.has(w)) continue

          if (
            options.startItemId !== null &&
            u !== options.startItemId &&
            v !== options.startItemId &&
            w !== options.startItemId
          ) {
            continue
          }

          // Evaluate both orientations: (u -> v -> w -> u) vs (u -> w -> v -> u)
          const eUV = uNeighbors.get(v)!
          const eVW = vNeighbors.get(w)!
          const eWU = adj.get(w)!.get(u)!

          const fwdMultiplier = eUV.rate * eVW.rate * eWU.rate
          const revMultiplier = 1 / fwdMultiplier

          const useForward = fwdMultiplier >= revMultiplier
          const orderedNodes: [string, string, string] = useForward ? [u, v, w] : [u, w, v]
          const startIdx = chooseStartIndex(orderedNodes, options.startItemId, nodeVolumes)

          const a = orderedNodes[startIdx]!
          const b = orderedNodes[(startIdx + 1) % 3]!
          const c = orderedNodes[(startIdx + 2) % 3]!

          const leg1Edge = adj.get(a)!.get(b)!
          const leg2Edge = adj.get(b)!.get(c)!
          const leg3Edge = adj.get(c)!.get(a)!

          const multiplier = leg1Edge.rate * leg2Edge.rate * leg3Edge.rate
          if (!Number.isFinite(multiplier) || multiplier <= 0) continue

          const profitPercent = (multiplier - 1) * 100
          const lowMultiplier = multiplier * (1 - STALE_DRIFT_FACTOR)
          const highMultiplier = multiplier * (1 + STALE_DRIFT_FACTOR)
          const lowProfitPercent = (lowMultiplier - 1) * 100
          const highProfitPercent = (highMultiplier - 1) * 100

          const liveLegsCount =
            (leg1Edge.market.isLiveOverride ? 1 : 0) +
            (leg2Edge.market.isLiveOverride ? 1 : 0) +
            (leg3Edge.market.isLiveOverride ? 1 : 0)

          // Keep cycles that are profitable, potentially profitable within +10%, or have user live overrides
          const isCandidate = options.includeMarginal
            ? highProfitPercent > 0
            : profitPercent > 0

          if (!isCandidate && liveLegsCount === 0) continue

          const bottleneckVolume = Math.min(
            leg1Edge.minLegVolume,
            leg2Edge.minLegVolume,
            leg3Edge.minLegVolume,
          )

          const sortedTriangleIds = [u, v, w].sort().join('|')
          const legs: [ArbitrageLeg, ArbitrageLeg, ArbitrageLeg] = [
            buildLeg(leg1Edge),
            buildLeg(leg2Edge),
            buildLeg(leg3Edge),
          ]

          results.push({
            id: `${league}::${sortedTriangleIds}`,
            league,
            startItem: leg1Edge.fromItem,
            legs,
            multiplier,
            profitPercent,
            lowMultiplier,
            lowProfitPercent,
            highMultiplier,
            highProfitPercent,
            bottleneckVolume,
            liveLegsCount,
            isFullyLive: liveLegsCount === 3,
            isLowLiquidity: bottleneckVolume < 15 || profitPercent > 100,
          })
        }
      }
    }
  }

  results.sort((a, b) => {
    if (options.sortBy === 'liquidity') {
      if (b.bottleneckVolume !== a.bottleneckVolume) {
        return b.bottleneckVolume - a.bottleneckVolume
      }
      return b.profitPercent - a.profitPercent
    }
    if (b.profitPercent !== a.profitPercent) {
      return b.profitPercent - a.profitPercent
    }
    return b.bottleneckVolume - a.bottleneckVolume
  })

  return results.slice(0, maxResults)
}
