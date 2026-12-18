<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import PriceHistoryChart from '@/components/PriceHistoryChart.vue'
import {
  fetchPriceHistory,
  ONE_WEEK_HOURS,
  TRACKED_CURRENCIES,
  type PriceHistoryRow,
  type TrackedCurrencyKey,
  type TrackedCurrencyMeta,
} from '@/services/priceHistory'
import { ALL_LEAGUES, type LeagueSummary } from '@/stores/markets'
import { formatLocalTime } from '@/utils/itemFormatter'

const props = defineProps<{
  appLeagues: LeagueSummary[]
  selectedAppLeague: string
}>()

const selectedLeague = ref<string>('')
const fromFilter = ref<'all' | TrackedCurrencyKey>('all')
const toFilter = ref<'all' | TrackedCurrencyKey>('all')
const hideEmptyPairs = ref(false)

const rows = ref<PriceHistoryRow[]>([])
const dbLeagues = ref<string[]>([])
const isLoading = ref(false)
const error = ref<string | null>(null)
const lastFetchedAt = ref<number | null>(null)

let activeController: AbortController | null = null

const availableLeagues = computed<string[]>(() => {
  const set = new Set<string>()
  for (const league of dbLeagues.value) set.add(league)
  for (const league of props.appLeagues) set.add(league.name)
  return Array.from(set).sort((a, b) => a.localeCompare(b))
})

interface DirectedPairSeries {
  id: string
  from: TrackedCurrencyMeta
  to: TrackedCurrencyMeta
  points: PriceHistoryRow[]
}

const groupedByPair = computed(() => {
  const map = new Map<string, PriceHistoryRow[]>()
  for (const row of rows.value) {
    if (selectedLeague.value && row.league !== selectedLeague.value) continue
    const key = `${row.from_currency}->${row.to_currency}`
    let list = map.get(key)
    if (!list) {
      list = []
      map.set(key, list)
    }
    list.push(row)
  }
  return map
})

const pairSeriesList = computed<DirectedPairSeries[]>(() => {
  const list: DirectedPairSeries[] = []
  for (const from of TRACKED_CURRENCIES) {
    if (fromFilter.value !== 'all' && from.key !== fromFilter.value) continue
    for (const to of TRACKED_CURRENCIES) {
      if (from.key === to.key) continue
      if (toFilter.value !== 'all' && to.key !== toFilter.value) continue
      const id = `${from.key}->${to.key}`
      const points = groupedByPair.value.get(id) ?? []
      if (hideEmptyPairs.value && points.length === 0) continue
      list.push({ id, from, to, points })
    }
  }
  return list
})

const distinctHoursCount = computed(() => {
  const timestamps = new Set<number>()
  for (const row of rows.value) {
    if (!selectedLeague.value || row.league === selectedLeague.value) {
      timestamps.add(row.timestamp)
    }
  }
  return timestamps.size
})

const lastFetchedLabel = computed(() =>
  lastFetchedAt.value ? formatLocalTime(Math.floor(lastFetchedAt.value / 1000)) : '—',
)

async function loadHistory(leagueOverride?: string) {
  if (activeController) {
    activeController.abort()
  }
  const controller = new AbortController()
  activeController = controller

  isLoading.value = true
  error.value = null

  const leagueToQuery = leagueOverride ?? (selectedLeague.value || undefined)

  try {
    const data = await fetchPriceHistory({
      league: leagueToQuery,
      hours: ONE_WEEK_HOURS,
      signal: controller.signal,
    })

    if (controller.signal.aborted) return

    const leaguesFromDb =
      data.leagues && data.leagues.length > 0
        ? data.leagues
        : Array.from(new Set(data.rows.map((r) => r.league))).sort()

    dbLeagues.value = leaguesFromDb
    rows.value = data.rows
    lastFetchedAt.value = Date.now()

    // Ensure a concrete league is selected so charts never mix multiple leagues
    if (!selectedLeague.value) {
      const preferred =
        props.selectedAppLeague !== ALL_LEAGUES && leaguesFromDb.includes(props.selectedAppLeague)
          ? props.selectedAppLeague
          : leaguesFromDb[0] ?? (props.selectedAppLeague !== ALL_LEAGUES ? props.selectedAppLeague : '')

      if (preferred) {
        selectedLeague.value = preferred
        // If we originally queried without a league filter and got multiple leagues, re-query scoped
        if (!leagueToQuery && leaguesFromDb.length > 1) {
          void loadHistory(preferred)
        }
      }
    }
  } catch (err) {
    if (controller.signal.aborted) return
    error.value = err instanceof Error ? err.message : 'Failed to load price history.'
  } finally {
    if (activeController === controller) {
      isLoading.value = false
      activeController = null
    }
  }
}

watch(
  () => props.selectedAppLeague,
  (newLeague) => {
    if (newLeague && newLeague !== ALL_LEAGUES && !selectedLeague.value) {
      selectedLeague.value = newLeague
      void loadHistory(newLeague)
    }
  },
)

function onLeagueChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  selectedLeague.value = value
  void loadHistory(value || undefined)
}

onMounted(() => {
  if (props.selectedAppLeague && props.selectedAppLeague !== ALL_LEAGUES) {
    selectedLeague.value = props.selectedAppLeague
  }
  void loadHistory(selectedLeague.value || undefined)
})

onBeforeUnmount(() => {
  activeController?.abort()
})
</script>

<template>
  <section class="history-section" aria-label="7-day currency exchange price history">
    <div class="callout-bar">
      <div class="callout-content">
        <strong class="callout-title">7-Day Hourly Exchange Rate History (D1 Database)</strong>
        <p class="callout-desc">
          Tracks all 30 directed market ratios between
          <strong>Divine, Exalted, Chaos, Regal, Alchemy, and Chance</strong> over the past 168
          hours. The 7-day mean exchange rate is displayed at the top of each graph and plotted as
          a dashed reference line.
        </p>
      </div>

      <div class="callout-actions">
        <span class="snapshot-pill mono tabular-nums">
          {{ distinctHoursCount }}h recorded · Updated {{ lastFetchedLabel }}
        </span>
        <button
          type="button"
          class="refresh-btn"
          :disabled="isLoading"
          @click="loadHistory(selectedLeague || undefined)"
        >
          {{ isLoading ? 'Loading…' : 'Refresh' }}
        </button>
      </div>
    </div>

    <div v-if="error" class="error-banner" role="alert">
      <div><strong>Failed to load history:</strong> {{ error }}</div>
      <button type="button" class="retry-btn" @click="loadHistory(selectedLeague || undefined)">
        Retry
      </button>
    </div>

    <!-- Filter Controls -->
    <div class="history-controls">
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
        <span class="field-label">From Currency</span>
        <select v-model="fromFilter" class="select-input">
          <option value="all">All 6 Currencies</option>
          <option v-for="c in TRACKED_CURRENCIES" :key="c.key" :value="c.key">
            {{ c.name }}
          </option>
        </select>
      </label>

      <label class="field">
        <span class="field-label">To Currency</span>
        <select v-model="toFilter" class="select-input">
          <option value="all">All 6 Currencies</option>
          <option v-for="c in TRACKED_CURRENCIES" :key="c.key" :value="c.key">
            {{ c.name }}
          </option>
        </select>
      </label>

      <label class="toggle-chip" :class="{ active: hideEmptyPairs }">
        <input v-model="hideEmptyPairs" type="checkbox" />
        <span>Hide pairs with no data</span>
      </label>

      <span class="pair-count mono tabular-nums">
        Showing {{ pairSeriesList.length }} pair{{ pairSeriesList.length === 1 ? '' : 's' }}
      </span>
    </div>

    <div v-if="isLoading && rows.length === 0" class="state-card">
      <p class="state-title">Loading 7-day price history from D1…</p>
    </div>

    <div v-else-if="pairSeriesList.length === 0" class="state-card">
      <p class="state-title">No matching currency pairs to display</p>
      <p class="state-desc">
        Adjust the From / To currency filters or uncheck "Hide pairs with no data".
      </p>
    </div>

    <div v-else class="charts-grid">
      <PriceHistoryChart
        v-for="series in pairSeriesList"
        :key="series.id"
        :from-currency="series.from"
        :to-currency="series.to"
        :points="series.points"
      />
    </div>
  </section>
</template>

<style scoped>
.history-section {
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

.history-controls {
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
  min-width: 170px;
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

.toggle-chip {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 7px 12px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface-elevated);
  color: var(--text-secondary);
  font-size: 12.5px;
  cursor: pointer;
  user-select: none;
}

.toggle-chip.active {
  border-color: var(--border-strong);
  color: var(--accent-gold);
}

.pair-count {
  margin-left: auto;
  align-self: center;
  font-size: 12px;
  color: var(--text-muted);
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

.charts-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(360px, 1fr));
  gap: 14px;
}

@media (max-width: 560px) {
  .charts-grid {
    grid-template-columns: 1fr;
  }

  .field {
    flex: 1 1 100%;
  }

  .pair-count {
    margin-left: 0;
  }
}
</style>
