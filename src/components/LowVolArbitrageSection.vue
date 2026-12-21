<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import ItemTooltip from '@/components/ItemTooltip.vue'
import {
  fetchLowVolArbitrage,
  type LowVolAppearance,
  type LowVolArbitrageTrade,
  type LowVolSortBy,
} from '@/services/lowVolArbitrage'
import { ALL_LEAGUES, type LeagueSummary } from '@/stores/markets'
import type { EnrichedMarket } from '@/types/markets'
import {
  computeTransactionGoldFee,
  formatCompactNumber,
  formatGold,
  formatInteger,
  formatItemMetadata,
  formatLocalTime,
  formatRate,
  getItemGoldFee,
  isCurrentMainLeague,
} from '@/utils/itemFormatter'

const props = defineProps<{
  appLeagues: LeagueSummary[]
  selectedAppLeague: string
  markets: EnrichedMarket[]
}>()

const selectedLeague = ref<string>('')
const windowHours = ref<number>(24)
const sortBy = ref<LowVolSortBy>('return')

const trades = ref<LowVolArbitrageTrade[]>([])
const dbLeagues = ref<string[]>([])
const snapshotTimestamps = ref<number[]>([])
const totalSnapshots = ref(0)
const isLoading = ref(false)
const error = ref<string | null>(null)
const lastFetchedAt = ref<number | null>(null)

const hoveredSlot = ref<{ cycleKey: string; appearance: LowVolAppearance } | null>(null)

let activeController: AbortController | null = null

const availableLeagues = computed<string[]>(() => {
  const set = new Set<string>()
  for (const league of dbLeagues.value) set.add(league)
  for (const league of props.appLeagues) set.add(league.name)
  return Array.from(set).sort((a, b) => a.localeCompare(b))
})

const lastFetchedLabel = computed(() =>
  lastFetchedAt.value ? formatLocalTime(Math.floor(lastFetchedAt.value / 1000)) : '—',
)

interface FormattedLowVolTrade {
  raw: LowVolArbitrageTrade
  itemA: ReturnType<typeof formatItemMetadata>
  itemB: ReturnType<typeof formatItemMetadata>
  itemC: ReturnType<typeof formatItemMetadata>
  consistency: {
    label: string
    tone: 'consistent' | 'recurring' | 'repeated' | 'once'
  }
  appearanceByTs: Map<number, LowVolAppearance>
}

const formattedTrades = computed<FormattedLowVolTrade[]>(() => {
  return trades.value.map((trade) => {
    const appearanceByTs = new Map<number, LowVolAppearance>()
    for (const app of trade.appearances) {
      appearanceByTs.set(app.timestamp, app)
    }

    let consistency: FormattedLowVolTrade['consistency']
    if (trade.occurrences >= 3 && trade.frequency_percent >= 50) {
      consistency = { label: 'Consistent', tone: 'consistent' }
    } else if (trade.occurrences >= 3 || (trade.occurrences >= 2 && trade.frequency_percent >= 20)) {
      consistency = { label: 'Recurring', tone: 'recurring' }
    } else if (trade.occurrences === 2) {
      consistency = { label: 'Repeated (2×)', tone: 'repeated' }
    } else {
      consistency = { label: 'One-Time', tone: 'once' }
    }

    return {
      raw: trade,
      itemA: formatItemMetadata(trade.item_a),
      itemB: formatItemMetadata(trade.item_b),
      itemC: formatItemMetadata(trade.item_c),
      consistency,
      appearanceByTs,
    }
  })
})

function formatPercent(value: number): string {
  const sign = value > 0 ? '+' : ''
  if (Math.abs(value) >= 100) return `${sign}${value.toFixed(0)}%`
  return `${sign}${value.toFixed(1)}%`
}

function formatRatioPair(rate: number | null): string {
  if (rate === null || !Number.isFinite(rate) || rate <= 0) return '—'
  if (rate >= 1) return `1 : ${formatRate(rate)}`
  return `${formatRate(1 / rate)} : 1`
}

const currentPairVolumeMap = computed(() => {
  const map = new Map<string, number>()
  for (const m of props.markets) {
    const minVol = Math.min(m.baseVolume, m.quoteVolume)
    const a = m.baseItem.id
    const b = m.quoteItem.id
    const pairKey = a < b ? `${m.league}::${a}|${b}` : `${m.league}::${b}|${a}`
    map.set(pairKey, minVol)
  }
  return map
})

function resolveLegVolume(
  storedVol: number | null | undefined,
  league: string,
  fromId: string,
  toId: string,
): number | null {
  if (typeof storedVol === 'number' && Number.isFinite(storedVol)) {
    return storedVol
  }
  const pairKey = fromId < toId ? `${league}::${fromId}|${toId}` : `${league}::${toId}|${fromId}`
  const fallback = currentPairVolumeMap.value.get(pairKey)
  return fallback !== undefined ? fallback : null
}

function legUnitGoldLabel(receivedItemId: string, rate: number | null): string {
  const base = getItemGoldFee(receivedItemId)
  if (base === null) return ''
  if (rate === null || !Number.isFinite(rate) || rate <= 0) return `${formatGold(base)}/u`
  const unitsReceived = rate >= 1 ? rate : 1
  const txGold = computeTransactionGoldFee(receivedItemId, unitsReceived)
  return txGold !== null ? `${formatGold(txGold)} (${formatGold(base)}/u)` : `${formatGold(base)}/u`
}

function formatTimestampShort(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

async function loadLowVol(leagueOverride?: string) {
  if (activeController) {
    activeController.abort()
  }
  const controller = new AbortController()
  activeController = controller

  isLoading.value = true
  error.value = null

  const leagueToQuery = leagueOverride ?? (selectedLeague.value || undefined)

  try {
    const data = await fetchLowVolArbitrage({
      league: leagueToQuery,
      hours: windowHours.value,
      sort: sortBy.value,
      limit: 10,
      signal: controller.signal,
    })

    if (controller.signal.aborted) return

    dbLeagues.value = (data.leagues ?? []).filter((l) => isCurrentMainLeague(l))
    snapshotTimestamps.value = data.snapshotTimestamps ?? []
    totalSnapshots.value = data.totalSnapshots ?? 0
    trades.value = data.trades ?? []
    lastFetchedAt.value = Date.now()

    if (!selectedLeague.value && data.league) {
      selectedLeague.value = data.league
    }
  } catch (err) {
    if (controller.signal.aborted) return
    error.value = err instanceof Error ? err.message : 'Failed to load low-volume arbitrage data.'
  } finally {
    if (activeController === controller) {
      isLoading.value = false
      activeController = null
    }
  }
}

function onLeagueChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  selectedLeague.value = value
  void loadLowVol(value || undefined)
}

watch([windowHours, sortBy], () => {
  void loadLowVol(selectedLeague.value || undefined)
})

watch(
  () => props.selectedAppLeague,
  (newLeague) => {
    if (newLeague && newLeague !== ALL_LEAGUES && !selectedLeague.value) {
      selectedLeague.value = newLeague
      void loadLowVol(newLeague)
    }
  },
)

onMounted(() => {
  if (props.selectedAppLeague && props.selectedAppLeague !== ALL_LEAGUES) {
    selectedLeague.value = props.selectedAppLeague
  }
  void loadLowVol(selectedLeague.value || undefined)
})

onBeforeUnmount(() => {
  activeController?.abort()
})
</script>

<template>
  <section class="lowvol-section" aria-label="Low-volume high-return arbitrage tracker">
    <!-- Info Callout -->
    <div class="callout-bar">
      <div class="callout-content">
        <strong class="callout-title">
          Top 10 High-Return Low-Volume (&lt; 2,000) Arbitrage Tracker
        </strong>
        <p class="callout-desc">
          Recorded hourly in D1 so you can see whether high-return, low-volume cycles appear
          <strong>consistently throughout the day</strong> or are just one-time outliers. Hover any
          highlighted bar on a trade's timeline to inspect that hour's return and volume.
        </p>
      </div>

      <div class="callout-actions">
        <span class="snapshot-pill mono tabular-nums">
          {{ totalSnapshots }} snapshot{{ totalSnapshots === 1 ? '' : 's' }} · Updated
          {{ lastFetchedLabel }}
        </span>
        <button
          type="button"
          class="refresh-btn"
          :disabled="isLoading"
          @click="loadLowVol(selectedLeague || undefined)"
        >
          {{ isLoading ? 'Loading…' : 'Refresh' }}
        </button>
      </div>
    </div>

    <div v-if="error" class="error-banner" role="alert">
      <div><strong>Failed to load low-volume tracker:</strong> {{ error }}</div>
      <button type="button" class="retry-btn" @click="loadLowVol(selectedLeague || undefined)">
        Retry
      </button>
    </div>

    <!-- Filter Controls -->
    <div class="controls-bar">
      <label class="field">
        <span class="field-label">League</span>
        <select class="select-input" :value="selectedLeague" @change="onLeagueChange">
          <option v-if="availableLeagues.length === 0" value="">Loading leagues…</option>
          <option v-for="league in availableLeagues" :key="league" :value="league">
            {{ league }}
          </option>
        </select>
      </label>

      <label class="field">
        <span class="field-label">Lookback Window</span>
        <select v-model.number="windowHours" class="select-input">
          <option :value="24">Last 24 Hours (1 day)</option>
          <option :value="72">Last 72 Hours (3 days)</option>
          <option :value="168">Last 168 Hours (7 days)</option>
        </select>
      </label>

      <label class="field">
        <span class="field-label">Rank Top 10 By</span>
        <select v-model="sortBy" class="select-input">
          <option value="return">Highest Avg Return %</option>
          <option value="frequency">Most Frequent (Appearances)</option>
          <option value="peak">Highest Peak Return %</option>
        </select>
      </label>
    </div>

    <!-- States -->
    <div v-if="isLoading && formattedTrades.length === 0" class="state-card">
      <p class="state-title">Loading recorded low-volume arbitrage trades from D1…</p>
    </div>

    <div v-else-if="formattedTrades.length === 0" class="state-card">
      <p class="state-title">No low-volume arbitrage snapshots recorded yet for this window</p>
      <p class="state-desc">
        Once your Cloudflare Worker's hourly cron runs after applying migration
        <code>0002_low_vol_arbitrage.sql</code>, qualifying &lt; 2,000 volume trades will appear
        here automatically.
      </p>
    </div>

    <!-- Top 10 Cards -->
    <div v-else class="trades-list">
      <article
        v-for="(entry, idx) in formattedTrades"
        :key="entry.raw.cycle_key"
        class="trade-card"
      >
        <header class="card-header">
          <div class="route-row">
            <span class="rank-badge mono tabular-nums">#{{ idx + 1 }}</span>

            <div class="route-chain">
              <ItemTooltip :item-id="entry.itemA.id">
                <span class="route-node anchor">{{ entry.itemA.shortName }}</span>
              </ItemTooltip>
              <span class="route-arrow">→</span>
              <ItemTooltip :item-id="entry.itemB.id">
                <span class="route-node">{{ entry.itemB.shortName }}</span>
              </ItemTooltip>
              <span class="route-arrow">→</span>
              <ItemTooltip :item-id="entry.itemC.id">
                <span class="route-node">{{ entry.itemC.shortName }}</span>
              </ItemTooltip>
              <span class="route-arrow">→</span>
              <ItemTooltip :item-id="entry.itemA.id">
                <span class="route-node anchor">{{ entry.itemA.shortName }}</span>
              </ItemTooltip>
            </div>
          </div>

          <div class="freq-badges">
            <span class="consistency-pill" :class="entry.consistency.tone">
              {{ entry.consistency.label }}
            </span>
            <span class="freq-pill mono tabular-nums">
              Shown {{ entry.raw.occurrences }} / {{ Math.max(totalSnapshots, entry.raw.occurrences) }}
              hr{{ Math.max(totalSnapshots, entry.raw.occurrences) === 1 ? '' : 's' }}
              ({{ entry.raw.frequency_percent.toFixed(0) }}%)
            </span>
          </div>
        </header>

        <!-- Metrics Strip -->
        <div class="metrics-grid">
          <div class="metric-tile">
            <span class="metric-label">Avg Return</span>
            <span class="metric-value gold mono tabular-nums">
              {{ formatPercent(entry.raw.avg_profit_percent) }}
            </span>
          </div>

          <div class="metric-tile">
            <span class="metric-label">Peak / Latest Return</span>
            <span class="metric-value mono tabular-nums">
              {{ formatPercent(entry.raw.max_profit_percent) }}
              <span class="metric-sub">/ {{ formatPercent(entry.raw.latest_profit_percent) }}</span>
            </span>
          </div>

          <div class="metric-tile">
            <span class="metric-label">Bottleneck Vol (&lt; 2,000)</span>
            <span class="metric-value mono tabular-nums">
              Avg {{ formatCompactNumber(Math.round(entry.raw.avg_volume)) }}
              <span class="metric-sub">
                ({{ formatInteger(entry.raw.min_volume) }}–{{ formatInteger(entry.raw.max_volume) }})
              </span>
            </span>
          </div>

          <div class="metric-tile">
            <span class="metric-label">Last Seen</span>
            <span class="metric-value mono tabular-nums">
              {{ formatTimestampShort(entry.raw.latest_timestamp) }}
            </span>
          </div>
        </div>

        <!-- Hourly Appearance Timeline -->
        <div v-if="snapshotTimestamps.length > 0" class="timeline-block">
          <div class="timeline-header">
            <span class="timeline-label">
              Hourly Appearances ({{ formatTimestampShort(snapshotTimestamps[0]!) }} →
              {{ formatTimestampShort(snapshotTimestamps[snapshotTimestamps.length - 1]!) }})
            </span>
            <span
              v-if="hoveredSlot && hoveredSlot.cycleKey === entry.raw.cycle_key"
              class="timeline-hover mono tabular-nums"
            >
              {{ formatTimestampShort(hoveredSlot.appearance.timestamp) }} ·
              <strong>{{ formatPercent(hoveredSlot.appearance.profit_percent) }}</strong> · Vol
              {{ formatInteger(hoveredSlot.appearance.bottleneck_volume) }}
            </span>
            <span v-else class="timeline-hint">Hover gold bars for hourly details</span>
          </div>

          <div class="timeline-strip" @mouseleave="hoveredSlot = null">
            <div
              v-for="ts in snapshotTimestamps"
              :key="ts"
              class="timeline-bar"
              :class="{
                present: entry.appearanceByTs.has(ts),
                active:
                  hoveredSlot?.cycleKey === entry.raw.cycle_key &&
                  hoveredSlot?.appearance.timestamp === ts,
              }"
              :title="
                entry.appearanceByTs.has(ts)
                  ? `${formatTimestampShort(ts)} — ${formatPercent(entry.appearanceByTs.get(ts)!.profit_percent)} (Vol ${entry.appearanceByTs.get(ts)!.bottleneck_volume})`
                  : `${formatTimestampShort(ts)} — Not present`
              "
              @mouseenter="
                entry.appearanceByTs.has(ts)
                  ? (hoveredSlot = {
                      cycleKey: entry.raw.cycle_key,
                      appearance: entry.appearanceByTs.get(ts)!,
                    })
                  : (hoveredSlot = null)
              "
            />
          </div>
        </div>

        <!-- Latest Leg Ratios -->
        <footer class="legs-footer">
          <div class="leg-chip">
            <div class="leg-chip-row">
              <span class="leg-pair">
                <ItemTooltip :item-id="entry.itemA.id">{{ entry.itemA.name }}</ItemTooltip>
                <span> → </span>
                <ItemTooltip :item-id="entry.itemB.id">{{ entry.itemB.name }}</ItemTooltip>
              </span>
              <span class="leg-rate mono tabular-nums">
                {{ formatRatioPair(entry.raw.latest_rate_ab) }}
              </span>
            </div>
            <div class="leg-meta-row mono tabular-nums">
              <span
                v-if="legUnitGoldLabel(entry.itemB.id, entry.raw.latest_rate_ab)"
                class="leg-gold-line"
              >
                Gold: {{ legUnitGoldLabel(entry.itemB.id, entry.raw.latest_rate_ab) }}
              </span>
              <span
                v-if="
                  resolveLegVolume(
                    entry.raw.latest_vol_ab,
                    entry.raw.league,
                    entry.itemA.id,
                    entry.itemB.id,
                  ) !== null
                "
                class="leg-vol-line"
              >
                Vol:
                {{
                  formatCompactNumber(
                    resolveLegVolume(
                      entry.raw.latest_vol_ab,
                      entry.raw.league,
                      entry.itemA.id,
                      entry.itemB.id,
                    )!,
                  )
                }}
              </span>
            </div>
          </div>
          <div class="leg-chip">
            <div class="leg-chip-row">
              <span class="leg-pair">
                <ItemTooltip :item-id="entry.itemB.id">{{ entry.itemB.name }}</ItemTooltip>
                <span> → </span>
                <ItemTooltip :item-id="entry.itemC.id">{{ entry.itemC.name }}</ItemTooltip>
              </span>
              <span class="leg-rate mono tabular-nums">
                {{ formatRatioPair(entry.raw.latest_rate_bc) }}
              </span>
            </div>
            <div class="leg-meta-row mono tabular-nums">
              <span
                v-if="legUnitGoldLabel(entry.itemC.id, entry.raw.latest_rate_bc)"
                class="leg-gold-line"
              >
                Gold: {{ legUnitGoldLabel(entry.itemC.id, entry.raw.latest_rate_bc) }}
              </span>
              <span
                v-if="
                  resolveLegVolume(
                    entry.raw.latest_vol_bc,
                    entry.raw.league,
                    entry.itemB.id,
                    entry.itemC.id,
                  ) !== null
                "
                class="leg-vol-line"
              >
                Vol:
                {{
                  formatCompactNumber(
                    resolveLegVolume(
                      entry.raw.latest_vol_bc,
                      entry.raw.league,
                      entry.itemB.id,
                      entry.itemC.id,
                    )!,
                  )
                }}
              </span>
            </div>
          </div>
          <div class="leg-chip">
            <div class="leg-chip-row">
              <span class="leg-pair">
                <ItemTooltip :item-id="entry.itemC.id">{{ entry.itemC.name }}</ItemTooltip>
                <span> → </span>
                <ItemTooltip :item-id="entry.itemA.id">{{ entry.itemA.name }}</ItemTooltip>
              </span>
              <span class="leg-rate mono tabular-nums">
                {{ formatRatioPair(entry.raw.latest_rate_ca) }}
              </span>
            </div>
            <div class="leg-meta-row mono tabular-nums">
              <span
                v-if="legUnitGoldLabel(entry.itemA.id, entry.raw.latest_rate_ca)"
                class="leg-gold-line"
              >
                Gold: {{ legUnitGoldLabel(entry.itemA.id, entry.raw.latest_rate_ca) }}
              </span>
              <span
                v-if="
                  resolveLegVolume(
                    entry.raw.latest_vol_ca,
                    entry.raw.league,
                    entry.itemC.id,
                    entry.itemA.id,
                  ) !== null
                "
                class="leg-vol-line"
              >
                Vol:
                {{
                  formatCompactNumber(
                    resolveLegVolume(
                      entry.raw.latest_vol_ca,
                      entry.raw.league,
                      entry.itemC.id,
                      entry.itemA.id,
                    )!,
                  )
                }}
              </span>
            </div>
          </div>
        </footer>
      </article>
    </div>
  </section>
</template>

<style scoped>
.lowvol-section {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.callout-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 14px 16px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
}

.callout-content {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-width: 760px;
}

.callout-title {
  font-size: 13.5px;
  color: var(--accent-gold);
}

.callout-desc {
  margin: 0;
  font-size: 12.5px;
  color: var(--text-secondary);
}

.callout-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.snapshot-pill {
  padding: 5px 10px;
  border-radius: 999px;
  background: rgba(148, 163, 184, 0.1);
  color: var(--text-secondary);
  font-size: 11.5px;
}

.refresh-btn {
  padding: 7px 14px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-strong);
  background: var(--accent-gold-soft);
  color: var(--accent-gold);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s ease;
}

.refresh-btn:hover:not(:disabled) {
  background: rgba(217, 174, 91, 0.24);
}

.refresh-btn:disabled {
  opacity: 0.6;
  cursor: wait;
}

.error-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-radius: var(--radius-md);
  background: var(--accent-red-soft);
  border: 1px solid rgba(248, 113, 113, 0.35);
  color: #fecaca;
  font-size: 13px;
}

.retry-btn {
  padding: 5px 12px;
  border-radius: var(--radius-sm);
  border: 1px solid rgba(254, 202, 202, 0.35);
  background: transparent;
  color: inherit;
  font-weight: 600;
  cursor: pointer;
}

.controls-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 12px;
  padding: 13px 16px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
}

.field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 190px;
}

.field-label {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--text-muted);
}

.select-input {
  padding: 7px 10px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface-elevated);
  color: var(--text-primary);
  font-size: 13px;
  outline: none;
}

.select-input:focus {
  border-color: var(--border-strong);
}

.state-card {
  padding: 36px 20px;
  text-align: center;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
}

.state-title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--text-primary);
}

.state-desc {
  margin: 6px 0 0;
  font-size: 13px;
  color: var(--text-secondary);
}

.trades-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.trade-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 15px 17px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  transition: border-color 0.15s ease;
}

.trade-card:hover {
  border-color: var(--border-strong);
}

.card-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.route-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.rank-badge {
  padding: 3px 8px;
  border-radius: var(--radius-sm);
  background: var(--accent-gold-soft);
  color: var(--accent-gold);
  font-size: 12px;
  font-weight: 700;
}

.route-chain {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  font-weight: 600;
}

.route-node {
  color: var(--text-primary);
}

.route-node.anchor {
  color: var(--accent-gold);
}

.route-arrow {
  color: var(--text-muted);
  font-weight: 400;
}

.freq-badges {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.consistency-pill {
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 700;
}

.consistency-pill.consistent {
  background: var(--accent-green-soft);
  color: var(--accent-green);
}

.consistency-pill.recurring {
  background: var(--accent-cyan-soft);
  color: var(--accent-cyan);
}

.consistency-pill.repeated {
  background: var(--accent-gold-soft);
  color: var(--accent-gold);
}

.consistency-pill.once {
  background: rgba(148, 163, 184, 0.14);
  color: var(--text-secondary);
}

.freq-pill {
  padding: 3px 10px;
  border-radius: 999px;
  background: var(--bg-surface-elevated);
  border: 1px solid var(--border-subtle);
  color: var(--text-primary);
  font-size: 12px;
  font-weight: 600;
}

.metrics-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}

.metric-tile {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 9px 12px;
  border-radius: var(--radius-md);
  background: var(--bg-surface-elevated);
  border: 1px solid var(--border-subtle);
}

.metric-label {
  font-size: 10.5px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--text-muted);
}

.metric-value {
  font-size: 14px;
  font-weight: 700;
  color: var(--text-primary);
}

.metric-value.gold {
  color: var(--accent-gold);
}

.metric-sub {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-secondary);
}

.timeline-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.timeline-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11.5px;
}

.timeline-label {
  color: var(--text-muted);
}

.timeline-hint {
  color: var(--text-muted);
}

.timeline-hover {
  color: var(--accent-cyan);
}

.timeline-strip {
  display: flex;
  align-items: stretch;
  gap: 2px;
  height: 20px;
  padding: 3px;
  border-radius: var(--radius-sm);
  background: rgba(148, 163, 184, 0.06);
  border: 1px solid var(--border-subtle);
}

.timeline-bar {
  flex: 1 1 0;
  min-width: 3px;
  border-radius: 2px;
  background: rgba(148, 163, 184, 0.14);
  transition: transform 0.1s ease, background-color 0.1s ease;
}

.timeline-bar.present {
  background: var(--accent-gold);
  cursor: pointer;
}

.timeline-bar.active {
  background: var(--accent-cyan);
  transform: scaleY(1.18);
}

.legs-footer {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.leg-chip {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 7px 10px;
  border-radius: var(--radius-sm);
  background: rgba(148, 163, 184, 0.06);
  font-size: 12px;
}

.leg-chip-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.leg-meta-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 10.5px;
}

.leg-gold-line {
  color: var(--accent-gold);
}

.leg-vol-line {
  color: var(--text-secondary);
  font-weight: 600;
  white-space: nowrap;
}

.leg-pair {
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.leg-rate {
  color: var(--text-primary);
  font-weight: 600;
  white-space: nowrap;
}

@media (max-width: 900px) {
  .metrics-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .legs-footer {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 560px) {
  .metrics-grid {
    grid-template-columns: 1fr;
  }

  .field {
    flex: 1 1 100%;
  }
}
</style>
