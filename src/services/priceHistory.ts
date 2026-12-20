export type TrackedCurrencyKey = 'divine' | 'exalted' | 'chaos' | 'regal' | 'alchemy' | 'chance'

export interface TrackedCurrencyMeta {
  key: TrackedCurrencyKey
  metadataId: string
  name: string
  shortName: string
}

export const TRACKED_CURRENCIES: TrackedCurrencyMeta[] = [
  {
    key: 'divine',
    metadataId: 'Metadata/Items/Currency/CurrencyModValues',
    name: 'Divine Orb',
    shortName: 'Divine',
  },
  {
    key: 'chaos',
    metadataId: 'Metadata/Items/Currency/CurrencyRerollRare',
    name: 'Chaos Orb',
    shortName: 'Chaos',
  },
  {
    key: 'exalted',
    metadataId: 'Metadata/Items/Currency/CurrencyAddModToRare',
    name: 'Exalted Orb',
    shortName: 'Exalted',
  },
  {
    key: 'chance',
    metadataId: 'Metadata/Items/Currency/CurrencyUpgradeRandomly',
    name: 'Orb of Chance',
    shortName: 'Chance',
  },
  {
    key: 'alchemy',
    metadataId: 'Metadata/Items/Currency/CurrencyUpgradeToRare',
    name: 'Orb of Alchemy',
    shortName: 'Alchemy',
  },
  {
    key: 'regal',
    metadataId: 'Metadata/Items/Currency/CurrencyUpgradeMagicToRare',
    name: 'Regal Orb',
    shortName: 'Regal',
  },
]

export const TRACKED_CURRENCY_MAP: Record<TrackedCurrencyKey, TrackedCurrencyMeta> =
  Object.fromEntries(TRACKED_CURRENCIES.map((c) => [c.key, c])) as Record<
    TrackedCurrencyKey,
    TrackedCurrencyMeta
  >

export interface PriceHistoryRow {
  timestamp: number
  league: string
  from_currency: TrackedCurrencyKey
  to_currency: TrackedCurrencyKey
  avg_rate: number | null
  lowest_rate: number | null
  highest_rate: number | null
  from_volume: number
  to_volume: number
}

export interface PriceHistoryApiResponse {
  currencies: TrackedCurrencyKey[]
  leagues?: string[]
  since: number
  count: number
  rows: PriceHistoryRow[]
}

export const HISTORY_API_BASE =
  import.meta.env.VITE_HISTORY_API_BASE || 'https://poe2-proxy.jaelee4578.workers.dev/api/history'

export const ONE_WEEK_HOURS = 168

export async function fetchPriceHistory(
  options: { league?: string; hours?: number; signal?: AbortSignal } = {},
): Promise<PriceHistoryApiResponse> {
  const params = new URLSearchParams()
  params.set('hours', String(options.hours ?? ONE_WEEK_HOURS))
  if (options.league) {
    params.set('league', options.league)
  }

  const url = `${HISTORY_API_BASE}?${params.toString()}`
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
    },
    cache: 'no-store',
    signal: options.signal,
  })

  if (!response.ok) {
    let message = `History API request failed with HTTP ${response.status}`
    try {
      const errBody = (await response.json()) as { error?: string }
      if (errBody?.error) message = errBody.error
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(message)
  }

  return (await response.json()) as PriceHistoryApiResponse
}
