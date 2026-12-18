const ALLOWED_ORIGINS = new Set([
  'https://jae-yl.github.io',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
])

const UPSTREAM_HOST = 'https://web.poecdn.com'
const PROXY_PREFIX = '/api/currency-exchange/poe2'
const HOUR_SECONDS = 3600
const RATE_LIMIT_PER_HOUR = 100

/**
 * Tracked PoE2 currencies (item metadata ID -> short key).
 * Any market pair where BOTH items are in this map is stored in both directions.
 */
const TRACKED_CURRENCIES = {
  'Metadata/Items/Currency/CurrencyAddModToRare': 'exalted',
  'Metadata/Items/Currency/CurrencyModValues': 'divine',
  'Metadata/Items/Currency/CurrencyRerollRare': 'chaos',
  'Metadata/Items/Currency/CurrencyUpgradeMagicToRare': 'regal',
  'Metadata/Items/Currency/CurrencyUpgradeToRare': 'alchemy',
  'Metadata/Items/Currency/CurrencyUpgradeRandomly': 'chance',
}

const VALID_CURRENCY_KEYS = new Set(Object.values(TRACKED_CURRENCIES))

function corsHeaders(request) {
  const origin = request.headers.get('Origin') ?? ''
  const allowOrigin = ALLOWED_ORIGINS.has(origin) ? origin : 'https://jae-yl.github.io'
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept',
    Vary: 'Origin',
  }
}

function getCurrentHourFloorUnix(nowMs = Date.now()) {
  return Math.floor(nowMs / 1000 / HOUR_SECONDS) * HOUR_SECONDS
}

async function checkRateLimit(request, env) {
  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown'
  const hourBucket = getCurrentHourFloorUnix()
  const resetAt = hourBucket + HOUR_SECONDS

  const row = await env.poe2_prices
    .prepare(
      `INSERT INTO rate_limits (ip, hour_bucket, count)
       VALUES (?, ?, 1)
       ON CONFLICT (ip, hour_bucket)
       DO UPDATE SET count = count + 1
       RETURNING count`,
    )
    .bind(ip, hourBucket)
    .first()

  const count = row?.count ?? 1
  const remaining = Math.max(0, RATE_LIMIT_PER_HOUR - count)
  const retryAfter = Math.max(1, resetAt - Math.floor(Date.now() / 1000))

  return {
    allowed: count <= RATE_LIMIT_PER_HOUR,
    headers: {
      'X-RateLimit-Limit': String(RATE_LIMIT_PER_HOUR),
      'X-RateLimit-Remaining': String(remaining),
      'X-RateLimit-Reset': String(resetAt),
      ...(count > RATE_LIMIT_PER_HOUR ? { 'Retry-After': String(retryAfter) } : {}),
    },
  }
}

function safeDiv(numerator, denominator) {
  if (!numerator || !denominator || numerator <= 0 || denominator <= 0) return null
  return numerator / denominator
}

async function fetchPoESnapshot(timestamp) {
  const url = `${UPSTREAM_HOST}${PROXY_PREFIX}/${timestamp}`
  const res = await fetch(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'p2arb-pages-proxy/1.0',
    },
  })
  if (!res.ok) return null
  const data = await res.json()
  if (!Array.isArray(data?.markets) || data.markets.length === 0) return null
  return data
}

async function collectHourlyPrices(env) {
  const currentHour = getCurrentHourFloorUnix()
  const candidates = [currentHour - HOUR_SECONDS, currentHour - HOUR_SECONDS * 2]

  let snapshot = null
  let snapshotTimestamp = null

  for (const ts of candidates) {
    const data = await fetchPoESnapshot(ts)
    if (data) {
      snapshot = data
      snapshotTimestamp = ts
      break
    }
  }

  if (!snapshot || !snapshotTimestamp) {
    console.warn('No PoE2 snapshot available to collect.')
    return { collected: 0, timestamp: null }
  }

  const statements = []
  const insertStmt = env.poe2_prices.prepare(
    `INSERT OR REPLACE INTO price_history
      (timestamp, league, from_currency, to_currency, avg_rate, lowest_rate, highest_rate, from_volume, to_volume)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )

  for (const market of snapshot.markets) {
    const [baseId, quoteId] = market.market_pair ?? []
    const baseKey = TRACKED_CURRENCIES[baseId]
    const quoteKey = TRACKED_CURRENCIES[quoteId]
    if (!baseKey || !quoteKey || baseKey === quoteKey) continue

    const baseVol = market.volume_traded?.[baseId] ?? 0
    const quoteVol = market.volume_traded?.[quoteId] ?? 0

    const lowBase = market.lowest_ratio?.[baseId] ?? 0
    const lowQuote = market.lowest_ratio?.[quoteId] ?? 0
    const highBase = market.highest_ratio?.[baseId] ?? 0
    const highQuote = market.highest_ratio?.[quoteId] ?? 0

    // Forward direction: 1 baseKey -> X quoteKey
    const fwdAvg = safeDiv(quoteVol, baseVol)
    const fwdLow = safeDiv(lowQuote, lowBase)
    const fwdHigh = safeDiv(highQuote, highBase)

    // Reverse direction: 1 quoteKey -> X baseKey
    const revAvg = safeDiv(baseVol, quoteVol)
    const revLow = safeDiv(highBase, highQuote)
    const revHigh = safeDiv(lowBase, lowQuote)

    statements.push(
      insertStmt.bind(
        snapshotTimestamp,
        market.league,
        baseKey,
        quoteKey,
        fwdAvg,
        fwdLow,
        fwdHigh,
        baseVol,
        quoteVol,
      ),
      insertStmt.bind(
        snapshotTimestamp,
        market.league,
        quoteKey,
        baseKey,
        revAvg,
        revLow,
        revHigh,
        quoteVol,
        baseVol,
      ),
    )
  }

  // Prune expired rate-limit buckets alongside the hourly write
  statements.push(
    env.poe2_prices.prepare('DELETE FROM rate_limits WHERE hour_bucket < ?').bind(currentHour),
  )

  await env.poe2_prices.batch(statements)
  return { collected: statements.length - 1, timestamp: snapshotTimestamp }
}

async function handleHistory(request, env, baseHeaders) {
  const url = new URL(request.url)
  const league = url.searchParams.get('league')
  const from = url.searchParams.get('from')?.toLowerCase() ?? null
  const to = url.searchParams.get('to')?.toLowerCase() ?? null
  const hoursRaw = Number(url.searchParams.get('hours') ?? 168)
  const hours = Number.isFinite(hoursRaw) ? Math.min(Math.max(1, Math.floor(hoursRaw)), 720) : 168

  if ((from && !VALID_CURRENCY_KEYS.has(from)) || (to && !VALID_CURRENCY_KEYS.has(to))) {
    return new Response(
      JSON.stringify({
        error: 'Invalid currency parameter',
        validCurrencies: Array.from(VALID_CURRENCY_KEYS),
      }),
      {
        status: 400,
        headers: { ...baseHeaders, 'Content-Type': 'application/json' },
      },
    )
  }

  const since = getCurrentHourFloorUnix() - hours * HOUR_SECONDS
  const conditions = ['timestamp >= ?']
  const params = [since]

  if (league) {
    conditions.push('league = ?')
    params.push(league)
  }
  if (from) {
    conditions.push('from_currency = ?')
    params.push(from)
  }
  if (to) {
    conditions.push('to_currency = ?')
    params.push(to)
  }

  const sql = `
    SELECT timestamp, league, from_currency, to_currency,
           avg_rate, lowest_rate, highest_rate, from_volume, to_volume
    FROM price_history
    WHERE ${conditions.join(' AND ')}
    ORDER BY timestamp ASC
    LIMIT 20000
  `

  const [result, leaguesResult] = await Promise.all([
    env.poe2_prices.prepare(sql).bind(...params).all(),
    env.poe2_prices
      .prepare('SELECT DISTINCT league FROM price_history WHERE timestamp >= ? ORDER BY league ASC')
      .bind(since)
      .all(),
  ])

  const leagues = (leaguesResult.results ?? []).map((row) => row.league).filter(Boolean)

  return new Response(
    JSON.stringify({
      currencies: Array.from(VALID_CURRENCY_KEYS),
      leagues,
      since,
      count: result.results?.length ?? 0,
      rows: result.results ?? [],
    }),
    {
      status: 200,
      headers: { ...baseHeaders, 'Content-Type': 'application/json' },
    },
  )
}

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request)

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors })
    }

    if (request.method !== 'GET') {
      return new Response('Method not allowed', { status: 405, headers: cors })
    }

    const rateLimit = await checkRateLimit(request, env)
    const responseHeaders = { ...cors, ...rateLimit.headers }

    if (!rateLimit.allowed) {
      return new Response(
        JSON.stringify({ error: 'Rate limit exceeded (100 requests/hour). Please try again later.' }),
        {
          status: 429,
          headers: { ...responseHeaders, 'Content-Type': 'application/json' },
        },
      )
    }

    const url = new URL(request.url)

    if (url.pathname === '/api/history') {
      return handleHistory(request, env, responseHeaders)
    }

    if (url.pathname.startsWith(PROXY_PREFIX)) {
      const upstreamRes = await fetch(`${UPSTREAM_HOST}${url.pathname}${url.search}`, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'p2arb-pages-proxy/1.0',
        },
      })

      const headers = new Headers(upstreamRes.headers)
      for (const [k, v] of Object.entries(responseHeaders)) {
        headers.set(k, v)
      }

      return new Response(upstreamRes.body, {
        status: upstreamRes.status,
        headers,
      })
    }

    return new Response('Not found', { status: 404, headers: responseHeaders })
  },

  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(collectHourlyPrices(env))
  },
}
