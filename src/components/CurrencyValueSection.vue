<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import CurrencyValueChart from '@/components/CurrencyValueChart.vue'
import ItemTooltip from '@/components/ItemTooltip.vue'
import {
  fetchPriceHistory,
  ONE_WEEK_HOURS,
  type PriceHistoryRow,
} from '@/services/priceHistory'
import { ALL_LEAGUES, type LeagueSummary } from '@/stores/markets'
import { analyzeCurrencyValues } from '@/utils/currencyValueAnalyzer'
import { formatLocalTime, isCurrentMainLeague } from '@/utils/itemFormatter'

const props = defineProps<{
  appLeagues: LeagueSummary[]
  selectedAppLeague: string
}>()

const selectedLeague = ref<string>('')
const windowHours = ref<number>(ONE_WEEK_HOURS)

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

const leagueScopedRows = computed(() => {
  if (!selectedLeague.value) return rows.value
  return rows.value.filter((r) => r.league === selectedLeague.value)
})

const report = computed(() => analyzeCurrencyValues(leagueScopedRows.value))

const lastFetchedLabel = computed(() =>
  lastFetchedAt.value ? formatLocalTime(Math.floor(lastFetchedAt.value / 1000)) : '—',
)

function formatSignedPercent(val: number | null, decimals = 1): string {
  if (val === null || !Number.isFinite(val)) return '—'
  const sign = val > 0 ? '+' : ''
  return `${sign}${val.toFixed(decimals)}%`
}

async function loadData(leagueOverride?: string) {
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
      hours: windowHours.value,
      signal: controller.signal,
    })

    if (controller.signal.aborted) return

    const leaguesFromDb = (
      data.leagues && data.leagues.length > 0
        ? data.leagues
        : Array.from(new Set(data.rows.map((r) => r.league))).sort()
    ).filter((l) => isCurrentMainLeague(l))

    dbLeagues.value = leaguesFromDb
    rows.value = data.rows
    lastFetchedAt.value = Date.now()

    if (!selectedLeague.value) {
      const preferred =
        props.selectedAppLeague !== ALL_LEAGUES && leaguesFromDb.includes(props.selectedAppLeague)
          ? props.selectedAppLeague
          : leaguesFromDb[0] ??
            (props.selectedAppLeague !== ALL_LEAGUES ? props.selectedAppLeague : '')

      if (preferred) {
        selectedLeague.value = preferred
        if (!leagueToQuery && leaguesFromDb.length > 1) {
          void loadData(preferred)
        }
      }
    }
  } catch (err) {
    if (controller.signal.aborted) return
    error.value = err instanceof Error ? err.message : 'Failed to load currency value history.'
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
  void loadData(value || undefined)
}

watch(windowHours, () => {
  void loadData(selectedLeague.value || undefined)
})

watch(
  () => props.selectedAppLeague,
  (newLeague) => {
    if (newLeague && newLeague !== ALL_LEAGUES && !selectedLeague.value) {
      selectedLeague.value = newLeague
      void loadData(newLeague)
    }
  },
)

onMounted(() => {
  if (props.selectedAppLeague && props.selectedAppLeague !== ALL_LEAGUES) {
    selectedLeague.value = props.selectedAppLeague
  }
  void loadData(selectedLeague.value || undefined)
})

onBeforeUnmount(() => {
  activeController?.abort()
})
</script>

<template>
  <section class="value-section" aria-label="Currency value trends and holding recommendations">
    <!-- Hero Recommendation Card -->
    <div class="hero-card">
      <div class="hero-main">
        <div class="hero-eyebrow">48-Hour Store-of-Value Outlook · Trend + PoE2 Sink Model</div>
        <h2 class="hero-headline">{{ report.headline }}</h2>
        <p class="hero-summary">{{ report.summary }}</p>
      </div>

      <div class="hero-side">
        <div class="controls-inline">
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
            <span class="field-label">Trend Window</span>
            <select v-model.number="windowHours" class="select-input">
              <option :value="48">Last 48 Hours (2d)</option>
              <option :value="72">Last 72 Hours (3d)</option>
              <option :value="168">Last 7 Days (168h)</option>
            </select>
          </label>

          <button
            type="button"
            class="refresh-btn"
            :disabled="isLoading"
            @click="loadData(selectedLeague || undefined)"
          >
            {{ isLoading ? 'Analyzing…' : 'Refresh' }}
          </button>
        </div>

        <div class="hero-meta mono tabular-nums">
          <span>{{ report.totalHours }} hourly snapshots analyzed</span>
          <span>·</span>
          <span>Updated {{ lastFetchedLabel }}</span>
        </div>
      </div>
    </div>

    <div v-if="error" class="error-banner" role="alert">
      <div><strong>Failed to analyze currency values:</strong> {{ error }}</div>
      <button type="button" class="retry-btn" @click="loadData(selectedLeague || undefined)">
        Retry
      </button>
    </div>

    <!-- Relative Value Comparison Chart -->
    <CurrencyValueChart :analyses="report.analyses" :timestamps="report.timestamps" />

    <!-- Ranked Currency Breakdown Cards -->
    <div v-if="isLoading && rows.length === 0" class="state-card">
      <p class="state-title">Calculating relative purchasing power &amp; trend forecasts…</p>
    </div>

    <div v-else class="cards-grid">
      <article v-for="item in report.analyses" :key="item.meta.key" class="currency-card">
        <header class="card-header">
          <div class="currency-title-row">
            <span class="rank-badge mono tabular-nums">#{{ item.rank }}</span>
            <span class="currency-dot" :style="{ backgroundColor: item.fundamental.color }" />
            <div>
              <h3 class="currency-name">
                <ItemTooltip :item-id="item.meta.metadataId">{{ item.meta.name }}</ItemTooltip>
              </h3>
              <span class="sink-subtitle">
                {{ item.fundamental.sinkType }} · Demand: {{ item.fundamental.demandTrajectory }}
              </span>
            </div>
          </div>

          <div class="score-cluster">
            <span class="verdict-pill" :class="item.verdict">{{ item.verdictLabel }}</span>
            <span class="score-value mono tabular-nums">
              {{ item.compositeScore }}<span class="score-max">/100</span>
            </span>
          </div>
        </header>

        <!-- Pattern + 48h Prediction Bar -->
        <div class="forecast-strip">
          <div class="forecast-item">
            <span class="strip-label">Detected Pattern</span>
            <span class="pattern-badge">{{ item.pattern }}</span>
          </div>

          <div class="forecast-item right">
            <span class="strip-label">
              48h Projection
              <span class="confidence-tag" :class="item.confidence">{{ item.confidence }}</span>
            </span>
            <span
              class="forecast-value mono tabular-nums"
              :class="{
                positive: item.predicted48hPercent > 0.3,
                negative: item.predicted48hPercent < -0.3,
              }"
            >
              {{ formatSignedPercent(item.predicted48hPercent) }} vs basket
            </span>
          </div>
        </div>

        <!-- Market Stats -->
        <div class="stats-grid">
          <div class="stat-tile">
            <span class="stat-label">Window vs Basket</span>
            <span
              class="stat-value mono tabular-nums"
              :class="{
                positive: (item.windowChangePercent ?? 0) > 0.3,
                negative: (item.windowChangePercent ?? 0) < -0.3,
              }"
            >
              {{ formatSignedPercent(item.windowChangePercent) }}
            </span>
          </div>

          <div class="stat-tile">
            <span class="stat-label">Recent Momentum</span>
            <span
              class="stat-value mono tabular-nums"
              :class="{
                positive: (item.recentDailySlopePercent ?? 0) > 0.2,
                negative: (item.recentDailySlopePercent ?? 0) < -0.2,
              }"
            >
              {{
                item.recentDailySlopePercent !== null
                  ? `${formatSignedPercent(item.recentDailySlopePercent)}/d`
                  : '—'
              }}
            </span>
          </div>

          <div class="stat-tile">
            <span class="stat-label">Peers Outperformed</span>
            <span class="stat-value mono tabular-nums">
              {{ item.peersBeaten }} / {{ item.peersCompared || 5 }}
            </span>
          </div>

          <div class="stat-tile">
            <span class="stat-label">Daily Volatility</span>
            <span class="stat-value mono tabular-nums">
              {{
                item.dailyVolatilityPercent !== null
                  ? `${item.dailyVolatilityPercent.toFixed(1)}%`
                  : '—'
              }}
            </span>
          </div>
        </div>

        <!-- Dual Score Bars (Trend vs PoE2 Fundamentals) -->
        <div class="pillars-block">
          <div class="pillar-row">
            <div class="pillar-labels">
              <span>Market Trend &amp; Momentum</span>
              <span class="mono tabular-nums">{{ item.trendScore }} / 100</span>
            </div>
            <div class="bar-track">
              <div
                class="bar-fill trend"
                :style="{ width: `${item.trendScore}%` }"
              />
            </div>
          </div>

          <div class="pillar-row">
            <div class="pillar-labels">
              <span>PoE2 Crafting Sink &amp; Demand</span>
              <span class="mono tabular-nums">{{ item.fundamentalScore }} / 100</span>
            </div>
            <div class="bar-track">
              <div
                class="bar-fill fundamental"
                :style="{ width: `${item.fundamentalScore}%` }"
              />
            </div>
          </div>
        </div>

        <!-- Peer Relative Moves -->
        <div class="peers-row">
          <span
            v-for="peer in item.peerComparisons"
            :key="peer.peerKey"
            class="peer-chip mono tabular-nums"
            :class="{
              positive: (peer.changePercent ?? 0) > 0.5,
              negative: (peer.changePercent ?? 0) < -0.5,
            }"
          >
            vs {{ peer.peerShortName }}: {{ formatSignedPercent(peer.changePercent) }}
          </span>
        </div>

        <!-- Reasoning & Crafting Mechanics -->
        <div class="thesis-box">
          <p class="thesis-summary">{{ item.reasoning }}</p>
          <p class="thesis-mechanics">{{ item.fundamental.mechanicsSummary }}</p>
        </div>
      </article>
    </div>
  </section>
</template>

<style scoped>
.value-section {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.hero-card {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 18px 20px;
  background:
    linear-gradient(135deg, rgba(217, 174, 91, 0.1), rgba(88, 185, 230, 0.05) 55%, transparent),
    var(--bg-surface);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-lg);
}

.hero-main {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-width: 720px;
}

.hero-eyebrow {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.07em;
  text-transform: uppercase;
  color: var(--accent-gold);
}

.hero-headline {
  margin: 0;
  font-size: 21px;
  font-weight: 700;
  color: var(--text-primary);
  line-height: 1.25;
}

.hero-summary {
  margin: 0;
  font-size: 13px;
  color: var(--text-secondary);
  line-height: 1.5;
}

.hero-side {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
}

.controls-inline {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 10px;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 155px;
}

.field-label {
  font-size: 10.5px;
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

.hero-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--text-muted);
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

.cards-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}

.currency-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px 18px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  transition: border-color 0.15s ease;
}

.currency-card:hover {
  border-color: var(--border-strong);
}

.card-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.currency-title-row {
  display: flex;
  align-items: center;
  gap: 9px;
}

.rank-badge {
  padding: 3px 7px;
  border-radius: var(--radius-sm);
  background: var(--accent-gold-soft);
  color: var(--accent-gold);
  font-size: 12px;
  font-weight: 700;
}

.currency-dot {
  width: 10px;
  height: 10px;
  border-radius: 999px;
  flex-shrink: 0;
}

.currency-name {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
  color: var(--text-primary);
  line-height: 1.2;
}

.sink-subtitle {
  font-size: 11.5px;
  color: var(--text-muted);
}

.score-cluster {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
}

.verdict-pill {
  padding: 2px 9px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
}

.verdict-pill.strong-hold {
  background: var(--accent-green-soft);
  color: var(--accent-green);
}

.verdict-pill.hold {
  background: var(--accent-cyan-soft);
  color: var(--accent-cyan);
}

.verdict-pill.neutral {
  background: var(--accent-gold-soft);
  color: var(--accent-gold);
}

.verdict-pill.avoid {
  background: var(--accent-red-soft);
  color: var(--accent-red);
}

.score-value {
  font-size: 15px;
  font-weight: 700;
  color: var(--text-primary);
}

.score-max {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-muted);
}

.forecast-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 9px 12px;
  border-radius: var(--radius-md);
  background: var(--bg-surface-elevated);
  border: 1px solid var(--border-subtle);
}

.forecast-item {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.forecast-item.right {
  align-items: flex-end;
  text-align: right;
}

.strip-label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 10.5px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--text-muted);
}

.pattern-badge {
  font-size: 13px;
  font-weight: 700;
  color: var(--text-primary);
}

.confidence-tag {
  padding: 0 5px;
  border-radius: 4px;
  font-size: 9.5px;
  text-transform: uppercase;
  background: rgba(148, 163, 184, 0.16);
  color: var(--text-secondary);
}

.confidence-tag.high {
  background: var(--accent-green-soft);
  color: var(--accent-green);
}

.confidence-tag.medium {
  background: var(--accent-gold-soft);
  color: var(--accent-gold);
}

.forecast-value {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--text-primary);
}

.forecast-value.positive,
.stat-value.positive {
  color: var(--accent-green);
}

.forecast-value.negative,
.stat-value.negative {
  color: var(--accent-red);
}

.stats-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.stat-tile {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 7px 9px;
  border-radius: var(--radius-sm);
  background: rgba(148, 163, 184, 0.06);
}

.stat-label {
  font-size: 10px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: var(--text-muted);
}

.stat-value {
  font-size: 13px;
  font-weight: 700;
  color: var(--text-primary);
}

.pillars-block {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.pillar-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.pillar-labels {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11.5px;
  color: var(--text-secondary);
}

.bar-track {
  height: 6px;
  border-radius: 999px;
  background: rgba(148, 163, 184, 0.14);
  overflow: hidden;
}

.bar-fill {
  height: 100%;
  border-radius: 999px;
  transition: width 0.25s ease;
}

.bar-fill.trend {
  background: var(--accent-cyan);
}

.bar-fill.fundamental {
  background: var(--accent-gold);
}

.peers-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.peer-chip {
  padding: 2px 7px;
  border-radius: var(--radius-sm);
  background: rgba(148, 163, 184, 0.08);
  color: var(--text-secondary);
  font-size: 11px;
}

.peer-chip.positive {
  background: var(--accent-green-soft);
  color: var(--accent-green);
}

.peer-chip.negative {
  background: var(--accent-red-soft);
  color: var(--accent-red);
}

.thesis-box {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-top: 8px;
  border-top: 1px solid var(--border-subtle);
}

.thesis-summary {
  margin: 0;
  font-size: 12.5px;
  color: var(--text-primary);
  line-height: 1.45;
}

.thesis-mechanics {
  margin: 0;
  font-size: 11.5px;
  color: var(--text-muted);
  line-height: 1.45;
}

@media (max-width: 980px) {
  .cards-grid {
    grid-template-columns: 1fr;
  }

  .hero-side {
    align-items: flex-start;
  }
}

@media (max-width: 560px) {
  .stats-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .field {
    flex: 1 1 100%;
  }
}
</style>
