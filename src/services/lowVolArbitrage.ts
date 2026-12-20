export type LowVolSortBy = 'return' | 'frequency' | 'peak'

export interface LowVolAppearance {
  timestamp: number
  profit_percent: number
  bottleneck_volume: number
}

export interface LowVolArbitrageTrade {
  cycle_key: string
  league: string
  item_a: string
  item_b: string
  item_c: string
  occurrences: number
  frequency_percent: number
  avg_profit_percent: number
  max_profit_percent: number
  min_profit_percent: number
  latest_profit_percent: number
  avg_volume: number
  min_volume: number
  max_volume: number
  latest_volume: number
  first_timestamp: number
  latest_timestamp: number
  latest_rate_ab: number | null
  latest_rate_bc: number | null
  latest_rate_ca: number | null
  latest_vol_ab?: number | null
  latest_vol_bc?: number | null
  latest_vol_ca?: number | null
  appearances: LowVolAppearance[]
}

export interface LowVolArbitrageApiResponse {
  league: string | null
  leagues: string[]
  hours: number
  since: number
  maxVolume: number
  totalSnapshots: number
  snapshotTimestamps: number[]
  trades: LowVolArbitrageTrade[]
}

export const LOW_VOL_API_BASE =
  import.meta.env.VITE_LOW_VOL_API_BASE ||
  'https://poe2-proxy.jaelee4578.workers.dev/api/low-vol-arbitrage'

export async function fetchLowVolArbitrage(
  options: {
    league?: string
    hours?: number
    sort?: LowVolSortBy
    limit?: number
    signal?: AbortSignal
  } = {},
): Promise<LowVolArbitrageApiResponse> {
  const params = new URLSearchParams()
  params.set('hours', String(options.hours ?? 24))
  params.set('sort', options.sort ?? 'return')
  params.set('limit', String(options.limit ?? 10))
  if (options.league) {
    params.set('league', options.league)
  }

  const url = `${LOW_VOL_API_BASE}?${params.toString()}`
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
    },
    cache: 'no-store',
    signal: options.signal,
  })

  if (!response.ok) {
    let message = `Low-volume arbitrage API failed with HTTP ${response.status}`
    try {
      const errBody = (await response.json()) as { error?: string }
      if (errBody?.error) message = errBody.error
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(message)
  }

  return (await response.json()) as LowVolArbitrageApiResponse
}
