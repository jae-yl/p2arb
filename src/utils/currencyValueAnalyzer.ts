import {
  TRACKED_CURRENCIES,
  TRACKED_CURRENCY_MAP,
  type PriceHistoryRow,
  type TrackedCurrencyKey,
  type TrackedCurrencyMeta,
} from '@/services/priceHistory'

export type HoldVerdict = 'strong-hold' | 'hold' | 'neutral' | 'avoid'
export type ForecastConfidence = 'high' | 'medium' | 'low'

export type TrendPattern =
  | 'Steady Uptrend'
  | 'Accelerating Breakout'
  | 'Early Reversal'
  | 'Stable Store of Value'
  | 'Topping / Exhaustion'
  | 'Inflationary Bleed'
  | 'Insufficient History'

export interface CurrencyFundamentalProfile {
  key: TrackedCurrencyKey
  color: string
  sinkType: 'Infinite Sink' | 'Speculative Sink' | 'Capped Sink (6 Mods)' | 'One-Shot Sink'
  fundamentalScore: number
  /** Structural daily drift bias (%) reflecting PoE2 league-age demand dynamics */
  structuralDailyBiasPercent: number
  demandTrajectory: 'Rising' | 'Steady' | 'Declining'
  mechanicsSummary: string
}

export const CURRENCY_FUNDAMENTALS: Record<TrackedCurrencyKey, CurrencyFundamentalProfile> = {
  divine: {
    key: 'divine',
    color: '#d9ae5b', // Gold
    sinkType: 'Infinite Sink',
    fundamentalScore: 95,
    structuralDailyBiasPercent: 0.45,
    demandTrajectory: 'Rising',
    mechanicsSummary:
      'Rerolls numeric modifier values on rares and uniques with no cap per item. Scarce drop rate and unlimited endgame crafting demand make it the primary long-term store of value.',
  },
  chaos: {
    key: 'chaos',
    color: '#58b9e6', // Cyan
    sinkType: 'Infinite Sink',
    fundamentalScore: 88,
    structuralDailyBiasPercent: 0.35,
    demandTrajectory: 'Rising',
    mechanicsSummary:
      'Swaps a random modifier on any rare item an unlimited number of times at every stage of crafting. Persistent mid-to-late-league crafting sink supports appreciating purchasing power.',
  },
  chance: {
    key: 'chance',
    color: '#a78bfa', // Violet
    sinkType: 'Speculative Sink',
    fundamentalScore: 58,
    structuralDailyBiasPercent: 0.0,
    demandTrajectory: 'Steady',
    mechanicsSummary:
      'Repeatable sink on normal bases for chase uniques, giving steadier consumption than capped orbs, though demand is narrower and tied to meta unique prices.',
  },
  exalted: {
    key: 'exalted',
    color: '#fb923c', // Orange
    sinkType: 'Capped Sink (6 Mods)',
    fundamentalScore: 34,
    structuralDailyBiasPercent: -0.4,
    demandTrajectory: 'Declining',
    mechanicsSummary:
      'Adds modifiers to rares up to a hard cap of 6 mods. Once gear is filled out, crafters stop consuming Exalts while map drops keep flooding supply, driving steady devaluation.',
  },
  alchemy: {
    key: 'alchemy',
    color: '#4ade80', // Green
    sinkType: 'One-Shot Sink',
    fundamentalScore: 30,
    structuralDailyBiasPercent: -0.35,
    demandTrajectory: 'Declining',
    mechanicsSummary:
      'Single-use upgrade from normal to rare (4 mods). Useful early and for waystones, but cannot be spammed on existing rares, causing supply to outpace demand over time.',
  },
  regal: {
    key: 'regal',
    color: '#f87171', // Red
    sinkType: 'One-Shot Sink',
    fundamentalScore: 24,
    structuralDailyBiasPercent: -0.45,
    demandTrajectory: 'Declining',
    mechanicsSummary:
      'Single-use transition from magic (2 mods) to rare (3 mods). Only consumed once per crafting base with abundant shard/orb supply, making it weak to hold.',
  },
}

export interface BasketIndexPoint {
  timestamp: number
  /** Normalized relative value index (Base 100 at first observed hour) */
  index: number
  /** Raw log value relative to the 6-currency geometric mean */
  logValue: number
}

export interface PeerComparison {
  peerKey: TrackedCurrencyKey
  peerShortName: string
  /** Latest units of peer per 1 unit of this currency */
  latestRate: number | null
  /** % change of this currency priced in peer over the window */
  changePercent: number | null
}

export interface CurrencyValueAnalysis {
  meta: TrackedCurrencyMeta
  fundamental: CurrencyFundamentalProfile
  rank: number
  verdict: HoldVerdict
  verdictLabel: string
  compositeScore: number
  trendScore: number
  fundamentalScore: number
  pattern: TrendPattern
  confidence: ForecastConfidence
  /** % change in basket-relative purchasing power over the observed window */
  windowChangePercent: number | null
  /** Linear regression daily slope (% per 24h) across the full observed window */
  fullDailySlopePercent: number | null
  /** Recent momentum daily slope (% per 24h) over the last 24–48h */
  recentDailySlopePercent: number | null
  /** Trend linearity R² (0..1) */
  rSquared: number
  /** EMA short vs long spread (%) */
  emaSpreadPercent: number | null
  /** Daily realized volatility (%) */
  dailyVolatilityPercent: number | null
  /** Damped 48-hour projected relative value change (%) */
  predicted48hPercent: number
  /** How many of the other 5 currencies this currency outperformed */
  peersBeaten: number
  peersCompared: number
  peerComparisons: PeerComparison[]
  series: BasketIndexPoint[]
  dataHours: number
  /** Plain-English takeaway combining trend pattern + PoE2 fundamentals */
  reasoning: string
}

export interface CurrencyValueReport {
  analyses: CurrencyValueAnalysis[]
  timestamps: number[]
  totalHours: number
  windowSpanHours: number
  topPick: CurrencyValueAnalysis | null
  runnerUp: CurrencyValueAnalysis | null
  weakestCurrency: CurrencyValueAnalysis | null
  headline: string
  summary: string
}

interface PairObservation {
  i: number
  j: number
  /** ln(rate_ij) where rate_ij = units of j per 1 unit of i => ln(V_i) - ln(V_j) = ln(rate_ij) */
  logRate: number
  weight: number
}

const KEYS: TrackedCurrencyKey[] = TRACKED_CURRENCIES.map((c) => c.key)
const KEY_TO_IDX = Object.fromEntries(KEYS.map((k, idx) => [k, idx])) as Record<
  TrackedCurrencyKey,
  number
>

/**
 * Solves weighted least squares for log relative values `v[0..5]` at a single hour `t`
 * such that `v[i] - v[j] ≈ logRate_ij` and `mean(v) = 0` over connected currencies.
 */
function solveHourlyLogValues(observations: PairObservation[]): (number | null)[] {
  const n = KEYS.length
  if (observations.length === 0) return Array.from<number | null>({ length: n }).fill(null)

  const adj: { neighbor: number; logRate: number; weight: number }[][] = Array.from(
    { length: n },
    () => [],
  )

  for (const obs of observations) {
    // v[i] - v[j] = logRate  =>  v[i] = v[j] + logRate,  v[j] = v[i] - logRate
    adj[obs.i]!.push({ neighbor: obs.j, logRate: obs.logRate, weight: obs.weight })
    adj[obs.j]!.push({ neighbor: obs.i, logRate: -obs.logRate, weight: obs.weight })
  }

  // Find connected component containing the highest-degree node (usually all 6 currencies)
  const visited = Array.from<boolean>({ length: n }).fill(false)
  let bestComponent: number[] = []

  for (let start = 0; start < n; start++) {
    if (visited[start] || adj[start]!.length === 0) continue
    const comp: number[] = []
    const queue = [start]
    visited[start] = true
    while (queue.length > 0) {
      const curr = queue.shift()!
      comp.push(curr)
      for (const edge of adj[curr]!) {
        if (!visited[edge.neighbor]) {
          visited[edge.neighbor] = true
          queue.push(edge.neighbor)
        }
      }
    }
    if (comp.length > bestComponent.length) {
      bestComponent = comp
    }
  }

  if (bestComponent.length < 2) {
    return Array.from<number | null>({ length: n }).fill(null)
  }

  // Weighted Gauss-Seidel relaxation (converges to machine precision in < 40 sweeps on 6 nodes)
  const v = Array.from<number>({ length: n }).fill(0)
  for (let iter = 0; iter < 60; iter++) {
    let mean = 0
    for (const node of bestComponent) {
      let num = 0
      let den = 0
      for (const edge of adj[node]!) {
        num += edge.weight * (v[edge.neighbor]! + edge.logRate)
        den += edge.weight
      }
      if (den > 0) {
        v[node] = num / den
      }
      mean += v[node]!
    }
    mean /= bestComponent.length
    for (const node of bestComponent) {
      v[node] = v[node]! - mean
    }
  }

  const compSet = new Set(bestComponent)
  return v.map((val, idx) => (compSet.has(idx) ? val : null))
}

function olsRegression(xs: number[], ys: number[]): { slope: number; rSquared: number } | null {
  const n = xs.length
  if (n < 2) return null

  let sumX = 0
  let sumY = 0
  for (let i = 0; i < n; i++) {
    sumX += xs[i]!
    sumY += ys[i]!
  }
  const meanX = sumX / n
  const meanY = sumY / n

  let sxx = 0
  let sxy = 0
  let syy = 0
  for (let i = 0; i < n; i++) {
    const dx = xs[i]! - meanX
    const dy = ys[i]! - meanY
    sxx += dx * dx
    sxy += dx * dy
    syy += dy * dy
  }

  if (sxx <= 1e-12) return null
  const slope = sxy / sxx
  const rSquared = syy <= 1e-12 ? 0 : Math.max(0, Math.min(1, (sxy * sxy) / (sxx * syy)))
  return { slope, rSquared }
}

function computeEma(values: number[], period: number): number {
  if (values.length === 0) return 0
  const alpha = 2 / (period + 1)
  let ema = values[0]!
  for (let i = 1; i < values.length; i++) {
    ema = alpha * values[i]! + (1 - alpha) * ema
  }
  return ema
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val))
}

function detectTrendPattern(params: {
  dataHours: number
  fullDailySlope: number | null
  recentDailySlope: number | null
  rSquared: number
  emaSpread: number | null
  peersBeaten: number
  peersCompared: number
}): TrendPattern {
  const {
    dataHours,
    fullDailySlope,
    recentDailySlope,
    rSquared,
    emaSpread,
    peersBeaten,
    peersCompared,
  } = params

  if (dataHours < 3 || fullDailySlope === null) {
    return 'Insufficient History'
  }

  const recent = recentDailySlope ?? fullDailySlope
  const ema = emaSpread ?? 0
  const peerRatio = peersCompared > 0 ? peersBeaten / peersCompared : 0.5

  if (fullDailySlope > 0.6 && recent > fullDailySlope * 1.25 && ema > 0.3) {
    return 'Accelerating Breakout'
  }
  if (fullDailySlope > 0.35 && rSquared >= 0.25 && ema >= -0.25 && peerRatio >= 0.5) {
    return 'Steady Uptrend'
  }
  if (fullDailySlope < -0.4 && recent > 0.4 && ema > 0.15) {
    return 'Early Reversal'
  }
  if (fullDailySlope > 0.5 && recent < -0.35 && ema < -0.15) {
    return 'Topping / Exhaustion'
  }
  if (fullDailySlope < -0.35 && recent <= 0.15 && peerRatio <= 0.45) {
    return 'Inflationary Bleed'
  }
  if (Math.abs(fullDailySlope) <= 0.5 && Math.abs(recent) <= 0.7) {
    return 'Stable Store of Value'
  }
  return fullDailySlope >= 0 ? 'Steady Uptrend' : 'Inflationary Bleed'
}

function verdictFromScore(score: number): { verdict: HoldVerdict; label: string } {
  if (score >= 74) return { verdict: 'strong-hold', label: 'Strong Hold' }
  if (score >= 58) return { verdict: 'hold', label: 'Hold / Accumulate' }
  if (score >= 44) return { verdict: 'neutral', label: 'Neutral / Watch' }
  return { verdict: 'avoid', label: 'Avoid Holding' }
}

export function analyzeCurrencyValues(rows: PriceHistoryRow[]): CurrencyValueReport {
  // Group rows by timestamp
  const byTimestamp = new Map<number, PriceHistoryRow[]>()
  for (const row of rows) {
    if (typeof row.avg_rate !== 'number' || !Number.isFinite(row.avg_rate) || row.avg_rate <= 0) {
      continue
    }
    let list = byTimestamp.get(row.timestamp)
    if (!list) {
      list = []
      byTimestamp.set(row.timestamp, list)
    }
    list.push(row)
  }

  const timestamps = Array.from(byTimestamp.keys()).sort((a, b) => a - b)
  const totalHours = timestamps.length
  const windowSpanHours =
    totalHours >= 2 ? (timestamps[totalHours - 1]! - timestamps[0]!) / 3600 : 0

  // Solve basket-relative log values at every timestamp
  const rawSeriesByKey = new Map<TrackedCurrencyKey, { timestamp: number; logValue: number }[]>()
  for (const key of KEYS) rawSeriesByKey.set(key, [])

  // Track pairwise earliest & latest rates for direct peer comparisons
  const pairHistory = new Map<string, { firstRate: number; latestRate: number }>()

  for (const ts of timestamps) {
    const hourRows = byTimestamp.get(ts)!
    const observations: PairObservation[] = []

    for (const row of hourRows) {
      const i = KEY_TO_IDX[row.from_currency]
      const j = KEY_TO_IDX[row.to_currency]
      if (i === undefined || j === undefined || i === j) continue

      const rate = row.avg_rate!
      const volWeight = Math.log1p(Math.max(1, row.from_volume + row.to_volume))
      observations.push({
        i,
        j,
        logRate: Math.log(rate),
        weight: volWeight,
      })

      // Record both directed pair perspectives for peer comparison readout
      const fwdKey = `${row.from_currency}->${row.to_currency}`
      const revKey = `${row.to_currency}->${row.from_currency}`
      const existingFwd = pairHistory.get(fwdKey)
      if (!existingFwd) {
        pairHistory.set(fwdKey, { firstRate: rate, latestRate: rate })
      } else {
        existingFwd.latestRate = rate
      }

      const invRate = 1 / rate
      const existingRev = pairHistory.get(revKey)
      if (!existingRev) {
        pairHistory.set(revKey, { firstRate: invRate, latestRate: invRate })
      } else {
        existingRev.latestRate = invRate
      }
    }

    const logValues = solveHourlyLogValues(observations)
    for (let idx = 0; idx < KEYS.length; idx++) {
      const lv = logValues[idx]
      if (lv !== null && lv !== undefined && Number.isFinite(lv)) {
        rawSeriesByKey.get(KEYS[idx]!)!.push({ timestamp: ts, logValue: lv })
      }
    }
  }

  // Analyze each currency
  const unsortedAnalyses: CurrencyValueAnalysis[] = KEYS.map((key) => {
    const meta = TRACKED_CURRENCY_MAP[key]
    const fundamental = CURRENCY_FUNDAMENTALS[key]
    const rawSeries = rawSeriesByKey.get(key) ?? []
    const dataHours = rawSeries.length

    const baseLog = dataHours > 0 ? rawSeries[0]!.logValue : 0
    const series: BasketIndexPoint[] = rawSeries.map((pt) => ({
      timestamp: pt.timestamp,
      logValue: pt.logValue,
      index: 100 * Math.exp(pt.logValue - baseLog),
    }))

    // Peer comparisons
    const peerComparisons: PeerComparison[] = []
    let peersBeaten = 0
    let peersCompared = 0

    for (const peerKey of KEYS) {
      if (peerKey === key) continue
      const peerMeta = TRACKED_CURRENCY_MAP[peerKey]
      const hist = pairHistory.get(`${key}->${peerKey}`)
      if (hist && hist.firstRate > 0) {
        const changePct = ((hist.latestRate - hist.firstRate) / hist.firstRate) * 100
        peersCompared += 1
        if (changePct > 0.25) peersBeaten += 1
        peerComparisons.push({
          peerKey,
          peerShortName: peerMeta.shortName,
          latestRate: hist.latestRate,
          changePercent: changePct,
        })
      } else {
        peerComparisons.push({
          peerKey,
          peerShortName: peerMeta.shortName,
          latestRate: null,
          changePercent: null,
        })
      }
    }

    const windowChangePercent =
      series.length >= 2 ? series[series.length - 1]!.index - 100 : null

    // OLS regression in hours (converted to %/day)
    let fullDailySlopePercent: number | null = null
    let rSquared = 0
    let recentDailySlopePercent: number | null = null
    let emaSpreadPercent: number | null = null
    let dailyVolatilityPercent: number | null = null

    if (series.length >= 2) {
      const t0 = series[0]!.timestamp
      const xs = series.map((p) => (p.timestamp - t0) / 3600)
      const ys = series.map((p) => p.logValue)

      const fullReg = olsRegression(xs, ys)
      if (fullReg) {
        fullDailySlopePercent = (Math.exp(fullReg.slope * 24) - 1) * 100
        rSquared = fullReg.rSquared
      }

      // Recent window: last 36 hours (or last 40% of points if history is shorter)
      const latestTs = series[series.length - 1]!.timestamp
      const recentCutoff = latestTs - 36 * 3600
      const recentPts = series.filter((p) => p.timestamp >= recentCutoff)
      const recentSlice =
        recentPts.length >= 3 ? recentPts : series.slice(-Math.max(2, Math.ceil(series.length * 0.45)))

      if (recentSlice.length >= 2) {
        const rt0 = recentSlice[0]!.timestamp
        const rxs = recentSlice.map((p) => (p.timestamp - rt0) / 3600)
        const rys = recentSlice.map((p) => p.logValue)
        const recentReg = olsRegression(rxs, rys)
        if (recentReg) {
          recentDailySlopePercent = (Math.exp(recentReg.slope * 24) - 1) * 100
        }
      }

      // EMA crossover (adaptive periods for short histories)
      const indexVals = series.map((p) => p.index)
      const shortPeriod = Math.min(6, Math.max(2, Math.floor(indexVals.length / 4)))
      const longPeriod = Math.min(24, Math.max(shortPeriod + 1, Math.floor(indexVals.length / 2)))
      const emaShort = computeEma(indexVals, shortPeriod)
      const emaLong = computeEma(indexVals, longPeriod)
      if (emaLong > 0) {
        emaSpreadPercent = ((emaShort - emaLong) / emaLong) * 100
      }

      // Realized daily volatility from hourly log returns
      const hourlyReturns: number[] = []
      for (let i = 1; i < series.length; i++) {
        const dtHours = (series[i]!.timestamp - series[i - 1]!.timestamp) / 3600
        if (dtHours > 0 && dtHours <= 6) {
          const r = (series[i]!.logValue - series[i - 1]!.logValue) / Math.sqrt(dtHours)
          hourlyReturns.push(r)
        }
      }
      if (hourlyReturns.length >= 2) {
        const meanR = hourlyReturns.reduce((a, b) => a + b, 0) / hourlyReturns.length
        const variance =
          hourlyReturns.reduce((acc, r) => acc + (r - meanR) * (r - meanR), 0) /
          (hourlyReturns.length - 1)
        dailyVolatilityPercent = Math.sqrt(variance * 24) * 100
      }
    }

    const pattern = detectTrendPattern({
      dataHours,
      fullDailySlope: fullDailySlopePercent,
      recentDailySlope: recentDailySlopePercent,
      rSquared,
      emaSpread: emaSpreadPercent,
      peersBeaten,
      peersCompared,
    })

    // Compute Market Trend Score (0..100)
    let trendScore = 50
    if (dataHours >= 2) {
      const changeComponent = clamp((windowChangePercent ?? 0) * 1.4, -22, 22)
      const slopeComponent = clamp((fullDailySlopePercent ?? 0) * 4.2, -16, 16)
      const momentumComponent = clamp(
        ((recentDailySlopePercent ?? 0) * 2.2) + ((emaSpreadPercent ?? 0) * 3.0),
        -12,
        12,
      )
      const peerRatio = peersCompared > 0 ? peersBeaten / peersCompared : 0.5
      const peerComponent = (peerRatio - 0.5) * 18 // -9 .. +9
      const volPenalty = dailyVolatilityPercent !== null ? clamp((dailyVolatilityPercent - 6) * 0.6, 0, 8) : 0

      trendScore = clamp(
        Math.round(50 + changeComponent + slopeComponent + momentumComponent + peerComponent - volPenalty),
        0,
        100,
      )
    }

    // Dynamic weight: blend smoothly up to 62% market trend / 38% PoE2 fundamentals once >= 24h collected.
    // With very early history (< 24h), lean more on PoE2 fundamentals so noisy 2h swings don't dominate.
    const dataMaturity = clamp(dataHours / 24, 0, 1)
    const trendWeight = 0.25 + 0.37 * dataMaturity // 25% -> 62%
    const fundamentalWeight = 1 - trendWeight // 75% -> 38%

    const compositeScore = clamp(
      Math.round(trendScore * trendWeight + fundamental.fundamentalScore * fundamentalWeight),
      0,
      100,
    )

    // Damped 48-hour forecast (% relative value change over next 2 days)
    const empiricalDailyDrift =
      fullDailySlopePercent !== null
        ? 0.55 * (recentDailySlopePercent ?? fullDailySlopePercent) + 0.45 * fullDailySlopePercent
        : 0
    const trendDamping = 0.35 + 0.45 * Math.sqrt(rSquared) // stronger R² => less damping
    const blendedDailyDrift =
      empiricalDailyDrift * trendDamping * dataMaturity +
      fundamental.structuralDailyBiasPercent * (1 - 0.35 * dataMaturity)
    const predicted48hPercent = clamp(blendedDailyDrift * 2, -25, 25)

    // Confidence rating
    let confidence: ForecastConfidence = 'low'
    if (dataHours >= 36 && rSquared >= 0.35) {
      confidence = 'high'
    } else if (dataHours >= 12) {
      confidence = 'medium'
    }

    const { verdict, label: verdictLabel } = verdictFromScore(compositeScore)

    // Concise human-readable reasoning
    const trendPhrase =
      windowChangePercent === null
        ? 'Limited market history so far; scored primarily on PoE2 crafting sink fundamentals.'
        : windowChangePercent >= 2
          ? `Appreciated +${windowChangePercent.toFixed(1)}% vs the 6-currency basket (outperformed ${peersBeaten}/${peersCompared} peers).`
          : windowChangePercent <= -2
            ? `Lost ${Math.abs(windowChangePercent).toFixed(1)}% vs the 6-currency basket (outperformed only ${peersBeaten}/${peersCompared} peers).`
            : `Held steady (${windowChangePercent >= 0 ? '+' : ''}${windowChangePercent.toFixed(1)}%) relative to the 6-currency basket.`

    const sinkPhrase =
      fundamental.demandTrajectory === 'Rising'
        ? `Backed by an ${fundamental.sinkType.toLowerCase()} with rising endgame demand.`
        : fundamental.demandTrajectory === 'Steady'
          ? `Supported by a ${fundamental.sinkType.toLowerCase()} with moderate chase-item demand.`
          : `Weighed down by a ${fundamental.sinkType.toLowerCase()} whose crafting demand fades as gear saturates.`

    return {
      meta,
      fundamental,
      rank: 0,
      verdict,
      verdictLabel,
      compositeScore,
      trendScore,
      fundamentalScore: fundamental.fundamentalScore,
      pattern,
      confidence,
      windowChangePercent,
      fullDailySlopePercent,
      recentDailySlopePercent,
      rSquared,
      emaSpreadPercent,
      dailyVolatilityPercent,
      predicted48hPercent,
      peersBeaten,
      peersCompared,
      peerComparisons,
      series,
      dataHours,
      reasoning: `${trendPhrase} ${sinkPhrase}`,
    }
  })

  // Sort by composite score descending, then 48h forecast descending
  unsortedAnalyses.sort((a, b) => {
    if (b.compositeScore !== a.compositeScore) return b.compositeScore - a.compositeScore
    return b.predicted48hPercent - a.predicted48hPercent
  })

  const analyses = unsortedAnalyses.map((item, idx) => ({
    ...item,
    rank: idx + 1,
  }))

  const topPick = analyses[0] ?? null
  const runnerUp = analyses[1] ?? null
  const weakestCurrency = analyses[analyses.length - 1] ?? null

  let headline = 'Collecting hourly snapshots to rank currency strength…'
  let summary =
    'As hourly D1 snapshots accumulate, this model blends relative basket momentum with PoE2 crafting sink mechanics.'

  if (topPick && runnerUp && weakestCurrency) {
    const strongHolds = analyses.filter(
      (a) => a.verdict === 'strong-hold' || a.verdict === 'hold',
    )
    const holdNames =
      strongHolds.length >= 2
        ? `${strongHolds[0]!.meta.name} & ${strongHolds[1]!.meta.name}`
        : topPick.meta.name

    headline = `Best to Hold: ${holdNames}`

    const weakMove =
      weakestCurrency.windowChangePercent !== null
        ? ` (${weakestCurrency.windowChangePercent >= 0 ? '+' : ''}${weakestCurrency.windowChangePercent.toFixed(1)}% vs basket)`
        : ''
    const topForecast = `${topPick.predicted48hPercent >= 0 ? '+' : ''}${topPick.predicted48hPercent.toFixed(1)}%`

    summary = `${topPick.meta.name} leads with a ${topPick.compositeScore}/100 hold score (${topPick.pattern}, projected ${topForecast} over the next 48h) backed by its ${topPick.fundamental.sinkType.toLowerCase()}. Consider converting idle ${weakestCurrency.meta.name}${weakMove} into ${topPick.meta.shortName} or ${runnerUp.meta.shortName}.`
  }

  return {
    analyses,
    timestamps,
    totalHours,
    windowSpanHours,
    topPick,
    runnerUp,
    weakestCurrency,
    headline,
    summary,
  }
}
