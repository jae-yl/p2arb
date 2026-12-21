const ALLOWED_ORIGINS = new Set([
  'https://jae-yl.github.io',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
])

const UPSTREAM_HOST = 'https://web.poecdn.com'
const PROXY_PREFIX = '/api/currency-exchange/poe2'
const HOUR_SECONDS = 3600
const RATE_LIMIT_PER_HOUR = 100
const LOW_VOL_MAX_VOLUME = 2000
const LOW_VOL_TOP_PER_LEAGUE = 50
const LOW_VOL_RETENTION_SECONDS = 14 * 24 * HOUR_SECONDS

const ANCHOR_PRIORITY = {
  'Metadata/Items/Currency/CurrencyModValues': 100, // Divine Orb
  'Metadata/Items/Currency/CurrencyAddModToRare': 90, // Exalted Orb
  'Metadata/Items/Currency/CurrencyRerollRare': 80, // Chaos Orb
  'Metadata/Items/Currency/CurrencyUpgradeMagicToRare': 70, // Regal Orb
  'Metadata/Items/Currency/CurrencyCorrupt': 65, // Vaal Orb
  'Metadata/Items/Currency/CurrencyRemoveMod': 60, // Orb of Annulment
  'Metadata/Items/Currency/CurrencyUpgradeToRare': 55, // Orb of Alchemy
  'Metadata/Items/Currency/CurrencyDuplicate': 50, // Mirror of Kalandra
}

/**
 * Tracked PoE2 currencies (item metadata ID -> short key).
 * Each unordered pair is stored once in canonical order:
 * divine > chaos > exalted > chance > alchemy > regal (15 pairs total).
 */
const TRACKED_CURRENCIES = {
  'Metadata/Items/Currency/CurrencyModValues': 'divine',
  'Metadata/Items/Currency/CurrencyRerollRare': 'chaos',
  'Metadata/Items/Currency/CurrencyAddModToRare': 'exalted',
  'Metadata/Items/Currency/CurrencyUpgradeRandomly': 'chance',
  'Metadata/Items/Currency/CurrencyUpgradeToRare': 'alchemy',
  'Metadata/Items/Currency/CurrencyUpgradeMagicToRare': 'regal',
}

const CANONICAL_CURRENCY_ORDER = ['divine', 'chaos', 'exalted', 'chance', 'alchemy', 'regal']
const CURRENCY_RANK = Object.fromEntries(CANONICAL_CURRENCY_ORDER.map((k, idx) => [k, idx]))
const VALID_CURRENCY_KEYS = new Set(CANONICAL_CURRENCY_ORDER)

const PERMANENT_LEAGUES = new Set([
  'Standard',
  'HC Standard',
  'Early Access',
  'HC Early Access',
  'Hardcore',
])

function isCurrentMainLeague(league) {
  if (!league || typeof league !== 'string') return false
  if (PERMANENT_LEAGUES.has(league)) return false
  if (/\(PL\d+\)/i.test(league)) return false
  if (/^SSF\b/i.test(league)) return false
  return true
}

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

function chooseDeterministicStartIndex(nodes) {
  let bestIdx = 0
  let bestPriority = ANCHOR_PRIORITY[nodes[0]] ?? 0
  let bestId = nodes[0]

  for (let i = 1; i < 3; i++) {
    const id = nodes[i]
    const priority = ANCHOR_PRIORITY[id] ?? 0
    if (priority > bestPriority || (priority === bestPriority && id < bestId)) {
      bestIdx = i
      bestPriority = priority
      bestId = id
    }
  }
  return bestIdx
}

function findLowVolumeArbitrageByLeague(markets) {
  const byLeague = new Map()

  for (const market of markets) {
    if (!isCurrentMainLeague(market.league)) continue
    const [baseId, quoteId] = market.market_pair ?? []
    if (!baseId || !quoteId || baseId === quoteId) continue

    const baseVol = market.volume_traded?.[baseId] ?? 0
    const quoteVol = market.volume_traded?.[quoteId] ?? 0
    if (baseVol <= 0 || quoteVol <= 0) continue

    let list = byLeague.get(market.league)
    if (!list) {
      list = []
      byLeague.set(market.league, list)
    }
    list.push({
      baseId,
      quoteId,
      rate: quoteVol / baseVol,
      minLegVolume: Math.min(baseVol, quoteVol),
    })
  }

  const resultsByLeague = new Map()

  for (const [league, leagueMarkets] of byLeague.entries()) {
    const adj = new Map()

    const addEdge = (fromId, toId, rate, minLegVolume) => {
      let neighbors = adj.get(fromId)
      if (!neighbors) {
        neighbors = new Map()
        adj.set(fromId, neighbors)
      }
      neighbors.set(toId, { rate, minLegVolume })
    }

    for (const m of leagueMarkets) {
      addEdge(m.baseId, m.quoteId, m.rate, m.minLegVolume)
      addEdge(m.quoteId, m.baseId, 1 / m.rate, m.minLegVolume)
    }

    const nodes = Array.from(adj.keys()).sort(
      (a, b) => (adj.get(a)?.size ?? 0) - (adj.get(b)?.size ?? 0),
    )
    const rank = new Map()
    nodes.forEach((id, idx) => rank.set(id, idx))

    const leagueCycles = []

    for (const u of nodes) {
      const uRank = rank.get(u)
      const uNeighbors = adj.get(u)

      for (const v of uNeighbors.keys()) {
        const vRank = rank.get(v)
        if (vRank <= uRank) continue

        const vNeighbors = adj.get(v)
        const [smaller, larger] =
          uNeighbors.size <= vNeighbors.size ? [uNeighbors, vNeighbors] : [vNeighbors, uNeighbors]

        for (const w of smaller.keys()) {
          const wRank = rank.get(w)
          if (wRank <= vRank) continue
          if (!larger.has(w)) continue

          const eUV = uNeighbors.get(v)
          const eVW = vNeighbors.get(w)
          const eWU = adj.get(w).get(u)

          const bottleneckVolume = Math.min(
            eUV.minLegVolume,
            eVW.minLegVolume,
            eWU.minLegVolume,
          )
          if (bottleneckVolume < 1 || bottleneckVolume >= LOW_VOL_MAX_VOLUME) continue

          const fwdMultiplier = eUV.rate * eVW.rate * eWU.rate
          if (!Number.isFinite(fwdMultiplier) || fwdMultiplier <= 0) continue

          const revMultiplier = 1 / fwdMultiplier
          const useForward = fwdMultiplier >= revMultiplier
          const ordered = useForward ? [u, v, w] : [u, w, v]
          const startIdx = chooseDeterministicStartIndex(ordered)

          const a = ordered[startIdx]
          const b = ordered[(startIdx + 1) % 3]
          const c = ordered[(startIdx + 2) % 3]

          const leg1 = adj.get(a).get(b)
          const leg2 = adj.get(b).get(c)
          const leg3 = adj.get(c).get(a)
          const multiplier = leg1.rate * leg2.rate * leg3.rate
          const profitPercent = (multiplier - 1) * 100

          if (!Number.isFinite(profitPercent) || profitPercent <= 0) continue

          leagueCycles.push({
            league,
            cycleKey: `${a}|${b}|${c}`,
            itemA: a,
            itemB: b,
            itemC: c,
            profitPercent,
            bottleneckVolume: Math.floor(bottleneckVolume),
            rateAB: leg1.rate,
            rateBC: leg2.rate,
            rateCA: leg3.rate,
            volAB: Math.floor(leg1.minLegVolume),
            volBC: Math.floor(leg2.minLegVolume),
            volCA: Math.floor(leg3.minLegVolume),
          })
        }
      }
    }

    leagueCycles.sort((x, y) => {
      if (y.profitPercent !== x.profitPercent) return y.profitPercent - x.profitPercent
      return y.bottleneckVolume - x.bottleneckVolume
    })

    resultsByLeague.set(league, leagueCycles.slice(0, LOW_VOL_TOP_PER_LEAGUE))
  }

  return resultsByLeague
}

async function execBatched(db, statements, chunkSize = 100) {
  for (let i = 0; i < statements.length; i += chunkSize) {
    await db.batch(statements.slice(i, i + chunkSize))
  }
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
    if (!isCurrentMainLeague(market.league)) continue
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

    // Store only the single canonical direction where CURRENCY_RANK[from] < CURRENCY_RANK[to]
    if (CURRENCY_RANK[baseKey] < CURRENCY_RANK[quoteKey]) {
      statements.push(
        insertStmt.bind(
          snapshotTimestamp,
          market.league,
          baseKey,
          quoteKey,
          safeDiv(quoteVol, baseVol),
          safeDiv(lowQuote, lowBase),
          safeDiv(highQuote, highBase),
          baseVol,
          quoteVol,
        ),
      )
    } else {
      statements.push(
        insertStmt.bind(
          snapshotTimestamp,
          market.league,
          quoteKey,
          baseKey,
          safeDiv(baseVol, quoteVol),
          safeDiv(highBase, highQuote),
          safeDiv(lowBase, lowQuote),
          quoteVol,
          baseVol,
        ),
      )
    }
  }

  // Collect high-return, low-volume (<2000) triangular arbitrage opportunities per league
  const lowVolByLeague = findLowVolumeArbitrageByLeague(snapshot.markets)
  const snapshotInsertStmt = env.poe2_prices.prepare(
    `INSERT OR IGNORE INTO low_vol_arbitrage_snapshots (timestamp, league) VALUES (?, ?)`,
  )
  const lowVolInsertStmt = env.poe2_prices.prepare(
    `INSERT OR REPLACE INTO low_vol_arbitrage
      (timestamp, league, cycle_key, item_a, item_b, item_c,
       profit_percent, bottleneck_volume, rate_ab, rate_bc, rate_ca,
       vol_ab, vol_bc, vol_ca)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )

  let lowVolCount = 0
  for (const [league, cycles] of lowVolByLeague.entries()) {
    statements.push(snapshotInsertStmt.bind(snapshotTimestamp, league))
    for (const cycle of cycles) {
      lowVolCount += 1
      statements.push(
        lowVolInsertStmt.bind(
          snapshotTimestamp,
          league,
          cycle.cycleKey,
          cycle.itemA,
          cycle.itemB,
          cycle.itemC,
          cycle.profitPercent,
          cycle.bottleneckVolume,
          cycle.rateAB,
          cycle.rateBC,
          cycle.rateCA,
          cycle.volAB,
          cycle.volBC,
          cycle.volCA,
        ),
      )
    }
  }

  // Prune expired rate-limit buckets and old low-vol arbitrage history (>14 days)
  const retentionCutoff = currentHour - LOW_VOL_RETENTION_SECONDS
  statements.push(
    env.poe2_prices.prepare('DELETE FROM rate_limits WHERE hour_bucket < ?').bind(currentHour),
    env.poe2_prices
      .prepare('DELETE FROM low_vol_arbitrage WHERE timestamp < ?')
      .bind(retentionCutoff),
    env.poe2_prices
      .prepare('DELETE FROM low_vol_arbitrage_snapshots WHERE timestamp < ?')
      .bind(retentionCutoff),
  )

  await execBatched(env.poe2_prices, statements)
  return { collected: statements.length, lowVolCount, timestamp: snapshotTimestamp }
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

  const leagues = (leaguesResult.results ?? [])
    .map((row) => row.league)
    .filter((l) => isCurrentMainLeague(l))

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

async function handleLowVolArbitrage(request, env, baseHeaders) {
  const url = new URL(request.url)
  const leagueParam = url.searchParams.get('league')
  const hoursRaw = Number(url.searchParams.get('hours') ?? 24)
  const hours = Number.isFinite(hoursRaw) ? Math.min(Math.max(1, Math.floor(hoursRaw)), 336) : 24
  const sortParam = url.searchParams.get('sort') ?? 'return'
  const limitRaw = Number(url.searchParams.get('limit') ?? 10)
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(1, Math.floor(limitRaw)), 25) : 10

  const since = getCurrentHourFloorUnix() - hours * HOUR_SECONDS

  const leaguesResult = await env.poe2_prices
    .prepare(
      `SELECT DISTINCT league
       FROM low_vol_arbitrage_snapshots
       WHERE timestamp >= ?
       ORDER BY league ASC`,
    )
    .bind(since)
    .all()

  const leagues = (leaguesResult.results ?? [])
    .map((row) => row.league)
    .filter((l) => isCurrentMainLeague(l))
  const activeLeague =
    (leagueParam && isCurrentMainLeague(leagueParam) ? leagueParam : null) || leagues[0] || null

  if (!activeLeague) {
    return new Response(
      JSON.stringify({
        league: null,
        leagues,
        hours,
        since,
        maxVolume: LOW_VOL_MAX_VOLUME,
        totalSnapshots: 0,
        snapshotTimestamps: [],
        trades: [],
      }),
      {
        status: 200,
        headers: { ...baseHeaders, 'Content-Type': 'application/json' },
      },
    )
  }

  let orderBy = 'avg_profit_percent DESC, occurrences DESC'
  if (sortParam === 'frequency') {
    orderBy = 'occurrences DESC, avg_profit_percent DESC'
  } else if (sortParam === 'peak') {
    orderBy = 'max_profit_percent DESC, occurrences DESC'
  }

  const [snapshotsResult, aggResult] = await Promise.all([
    env.poe2_prices
      .prepare(
        `SELECT timestamp
         FROM low_vol_arbitrage_snapshots
         WHERE league = ? AND timestamp >= ?
         ORDER BY timestamp ASC`,
      )
      .bind(activeLeague, since)
      .all(),
    env.poe2_prices
      .prepare(
        `SELECT
           cycle_key,
           league,
           item_a,
           item_b,
           item_c,
           COUNT(*) AS occurrences,
           AVG(profit_percent) AS avg_profit_percent,
           MAX(profit_percent) AS max_profit_percent,
           MIN(profit_percent) AS min_profit_percent,
           AVG(bottleneck_volume) AS avg_volume,
           MIN(bottleneck_volume) AS min_volume,
           MAX(bottleneck_volume) AS max_volume,
           MIN(timestamp) AS first_timestamp,
           MAX(timestamp) AS latest_timestamp
         FROM low_vol_arbitrage
         WHERE league = ? AND timestamp >= ? AND bottleneck_volume < ?
         GROUP BY cycle_key
         ORDER BY ${orderBy}
         LIMIT ?`,
      )
      .bind(activeLeague, since, LOW_VOL_MAX_VOLUME, limit)
      .all(),
  ])

  const snapshotTimestamps = (snapshotsResult.results ?? []).map((r) => r.timestamp)
  const totalSnapshots = snapshotTimestamps.length
  const aggRows = aggResult.results ?? []

  const appearancesByKey = new Map()
  if (aggRows.length > 0) {
    const keys = aggRows.map((r) => r.cycle_key)
    const placeholders = keys.map(() => '?').join(', ')
    const detailResult = await env.poe2_prices
      .prepare(
        `SELECT cycle_key, timestamp, profit_percent, bottleneck_volume,
                rate_ab, rate_bc, rate_ca, vol_ab, vol_bc, vol_ca
         FROM low_vol_arbitrage
         WHERE league = ? AND timestamp >= ? AND cycle_key IN (${placeholders})
         ORDER BY timestamp ASC`,
      )
      .bind(activeLeague, since, ...keys)
      .all()

    for (const row of detailResult.results ?? []) {
      let list = appearancesByKey.get(row.cycle_key)
      if (!list) {
        list = []
        appearancesByKey.set(row.cycle_key, list)
      }
      list.push(row)
    }
  }

  const trades = aggRows.map((row) => {
    const details = appearancesByKey.get(row.cycle_key) ?? []
    const latest = details[details.length - 1] ?? null
    const frequencyPercent = totalSnapshots > 0 ? (row.occurrences / totalSnapshots) * 100 : 0

    return {
      cycle_key: row.cycle_key,
      league: row.league,
      item_a: row.item_a,
      item_b: row.item_b,
      item_c: row.item_c,
      occurrences: row.occurrences,
      frequency_percent: frequencyPercent,
      avg_profit_percent: row.avg_profit_percent,
      max_profit_percent: row.max_profit_percent,
      min_profit_percent: row.min_profit_percent,
      latest_profit_percent: latest ? latest.profit_percent : row.avg_profit_percent,
      avg_volume: row.avg_volume,
      min_volume: row.min_volume,
      max_volume: row.max_volume,
      latest_volume: latest ? latest.bottleneck_volume : Math.round(row.avg_volume),
      first_timestamp: row.first_timestamp,
      latest_timestamp: row.latest_timestamp,
      latest_rate_ab: latest ? latest.rate_ab : null,
      latest_rate_bc: latest ? latest.rate_bc : null,
      latest_rate_ca: latest ? latest.rate_ca : null,
      latest_vol_ab: latest?.vol_ab ?? null,
      latest_vol_bc: latest?.vol_bc ?? null,
      latest_vol_ca: latest?.vol_ca ?? null,
      appearances: details.map((d) => ({
        timestamp: d.timestamp,
        profit_percent: d.profit_percent,
        bottleneck_volume: d.bottleneck_volume,
      })),
    }
  })

  return new Response(
    JSON.stringify({
      league: activeLeague,
      leagues,
      hours,
      since,
      maxVolume: LOW_VOL_MAX_VOLUME,
      totalSnapshots,
      snapshotTimestamps,
      trades,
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

    if (url.pathname === '/api/low-vol-arbitrage') {
      return handleLowVolArbitrage(request, env, responseHeaders)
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
