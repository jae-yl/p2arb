import type { CurrencyExchangeApiResponse } from '@/types/markets'

export const PUBLIC_ENDPOINT_DISPLAY = 'https://web.poecdn.com/api/currency-exchange/poe2'
const PROD_PROXY_BASE = 'https://poe2-proxy.jaelee4578.workers.dev/api/currency-exchange/poe2'
const API_PROXY_BASE = import.meta.env.DEV
  ? '/api/currency-exchange/poe2'
  : PROD_PROXY_BASE
const HOUR_SECONDS = 3600

export interface FetchSnapshotResult {
  data: CurrencyExchangeApiResponse
  requestedTimestamp: number | null
  endpointUsed: string
  isFallbackHour: boolean
  notice: string | null
}

function getCurrentHourFloorUnix(nowMs = Date.now()): number {
  return Math.floor(nowMs / 1000 / HOUR_SECONDS) * HOUR_SECONDS
}

async function fetchEndpointJson(
  path: string,
  signal?: AbortSignal,
): Promise<{ status: number; payload: CurrencyExchangeApiResponse }> {
  const response = await fetch(path, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
    },
    cache: 'no-store',
    signal,
  })

  const contentType = response.headers.get('content-type') ?? ''
  if (!contentType.includes('application/json')) {
    throw new Error(`Unexpected response (${response.status}) from ${path}`)
  }

  const payload = (await response.json()) as CurrencyExchangeApiResponse

  if (!response.ok && response.status !== 404) {
    throw new Error(`API request failed with HTTP ${response.status}`)
  }

  return { status: response.status, payload }
}

/**
 * Fetches the most recent completed hourly market snapshot.
 *
 * Note: Calling `/api/currency-exchange/poe2` without a timestamp returns the genesis
 * cursor (`next_change_id: 1733515200, markets: []`), whereas passing an hour-aligned unix
 * timestamp returns that completed hour's `markets` array plus the `next_change_id` cursor.
 * If the just-completed hour hasn't finished publishing yet (first ~15s past the hour),
 * this gracefully falls back one hour earlier.
 */
export async function fetchLatestHourlySnapshot(
  signal?: AbortSignal,
): Promise<FetchSnapshotResult> {
  const currentHourFloor = getCurrentHourFloorUnix()
  const latestCompletedHour = currentHourFloor - HOUR_SECONDS
  const previousCompletedHour = latestCompletedHour - HOUR_SECONDS

  const primaryPath = `${API_PROXY_BASE}/${latestCompletedHour}`
  const primary = await fetchEndpointJson(primaryPath, signal)

  if (primary.status === 200 && Array.isArray(primary.payload.markets) && primary.payload.markets.length > 0) {
    return {
      data: primary.payload,
      requestedTimestamp: latestCompletedHour,
      endpointUsed: `${PUBLIC_ENDPOINT_DISPLAY}/${latestCompletedHour}`,
      isFallbackHour: false,
      notice: null,
    }
  }

  const fallbackPath = `${API_PROXY_BASE}/${previousCompletedHour}`
  const fallback = await fetchEndpointJson(fallbackPath, signal)

  if (fallback.status === 200 && Array.isArray(fallback.payload.markets)) {
    return {
      data: fallback.payload,
      requestedTimestamp: previousCompletedHour,
      endpointUsed: `${PUBLIC_ENDPOINT_DISPLAY}/${previousCompletedHour}`,
      isFallbackHour: true,
      notice:
        'The newly completed hour is still publishing on PoE servers. Showing the previous hour — click Refresh again in a moment.',
    }
  }

  // Final fallback: hit the bare endpoint so the user still sees whatever the API returns
  const bare = await fetchEndpointJson(API_PROXY_BASE, signal)
  return {
    data: bare.payload,
    requestedTimestamp: null,
    endpointUsed: PUBLIC_ENDPOINT_DISPLAY,
    isFallbackHour: false,
    notice: 'Loaded base endpoint response (no markets returned for recent hourly buckets).',
  }
}

/**
 * Computes the unix timestamp (seconds) when the next hourly snapshot referenced by
 * `next_change_id` will complete and become available to fetch.
 */
export function getNextDataArrivalUnix(nextChangeId: number, nowUnixSec = Math.floor(Date.now() / 1000)): number {
  if (nextChangeId > nowUnixSec) {
    return nextChangeId
  }
  return nextChangeId + HOUR_SECONDS
}
