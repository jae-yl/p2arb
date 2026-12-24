<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import ArbitrageSection from '@/components/ArbitrageSection.vue'
import CurrencyValueSection from '@/components/CurrencyValueSection.vue'
import EfficientExchangeSection from '@/components/EfficientExchangeSection.vue'
import LVAdjustedSection from '@/components/LVAdjustedSection.vue'
import LowVolArbitrageSection from '@/components/LowVolArbitrageSection.vue'
import MarketControls from '@/components/MarketControls.vue'
import MarketsTable from '@/components/MarketsTable.vue'
import PriceHistorySection from '@/components/PriceHistorySection.vue'
import RefreshTimer from '@/components/RefreshTimer.vue'
import { ALL_LEAGUES, useMarketsStore } from '@/stores/markets'
import { formatInteger, formatUtcHourWindow } from '@/utils/itemFormatter'

const store = useMarketsStore()
const activeTab = ref<
  | 'currency-value'
  | 'efficient-exchange'
  | 'arbitrage'
  | 'lv-adjusted'
  | 'low-vol'
  | 'markets'
  | 'history'
>('currency-value')

const snapshotWindowLabel = computed(() => {
  if (store.snapshotTimestamp === null) return '—'
  return formatUtcHourWindow(store.snapshotTimestamp)
})

const activeLeagueLabel = computed(() =>
  store.selectedLeague === ALL_LEAGUES ? 'All Leagues' : store.selectedLeague,
)

onMounted(() => {
  void store.loadMarkets()
})
</script>

<template>
  <div class="app-shell">
    <header class="app-header">
      <div class="brand-block">
        <div class="eyebrow">Path of Exile 2 · Public Currency Exchange</div>
        <h1 class="app-title">Currency Arbitrage &amp; Markets</h1>
        <p class="endpoint-line">
          <span class="endpoint-label">Source:</span>
          <code class="endpoint-code mono">{{ store.endpointUsed }}</code>
        </p>
      </div>

      <RefreshTimer
        :next-change-id="store.nextChangeId"
        :next-data-arrival-unix="store.nextDataArrivalUnix"
        :last-fetched-at="store.lastFetchedAt"
        :is-loading="store.isLoading"
        @refresh="store.loadMarkets()"
      />
    </header>

    <div v-if="store.error" class="banner error-banner" role="alert">
      <div class="banner-text">
        <strong>Failed to load markets:</strong> {{ store.error }}
      </div>
      <button type="button" class="banner-btn" @click="store.loadMarkets()">Retry</button>
    </div>

    <div v-else-if="store.notice" class="banner info-banner" role="status">
      <div class="banner-text">{{ store.notice }}</div>
    </div>

    <section class="summary-strip" aria-label="Snapshot summary">
      <div class="kpi-card">
        <span class="kpi-label">Snapshot Window</span>
        <span class="kpi-value mono tabular-nums">{{ snapshotWindowLabel }}</span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Active Pairs · {{ activeLeagueLabel }}</span>
        <span class="kpi-value mono tabular-nums">
          {{ formatInteger(store.activeInLeague) }}
          <span class="kpi-sub">/ {{ formatInteger(store.totalInLeague) }}</span>
        </span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Arbitrage Suggestions</span>
        <span class="kpi-value accent-gold mono tabular-nums">
          {{ formatInteger(store.arbitrageOpportunities.length) }}
        </span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Live Market Updates</span>
        <span
          class="kpi-value mono tabular-nums"
          :class="store.liveOverrideCount > 0 ? 'accent-green' : ''"
        >
          {{ formatInteger(store.liveOverrideCount) }}
        </span>
      </div>
    </section>

    <!-- View Tabs -->
    <nav class="tab-bar" aria-label="Primary sections">
      <button
        type="button"
        class="tab-btn"
        :class="{ active: activeTab === 'currency-value' }"
        @click="activeTab = 'currency-value'"
      >
        <span>Currency Value</span>
        <span class="tab-count mono tabular-nums">48h</span>
      </button>

      <button
        type="button"
        class="tab-btn"
        :class="{ active: activeTab === 'efficient-exchange' }"
        @click="activeTab = 'efficient-exchange'"
      >
        <span>Efficient Exchange</span>
        <span class="tab-count mono tabular-nums">X→Y→Z</span>
      </button>

      <button
        type="button"
        class="tab-btn"
        :class="{ active: activeTab === 'arbitrage' }"
        @click="activeTab = 'arbitrage'"
      >
        <span>Arbitrage Suggestions</span>
        <span class="tab-count mono tabular-nums">
          {{ formatInteger(store.arbitrageOpportunities.length) }}
        </span>
      </button>

      <button
        type="button"
        class="tab-btn"
        :class="{ active: activeTab === 'lv-adjusted' }"
        @click="activeTab = 'lv-adjusted'"
      >
        <span>LV Adjusted Arbitrage</span>
        <span class="tab-count mono tabular-nums">Int</span>
      </button>

      <button
        type="button"
        class="tab-btn"
        :class="{ active: activeTab === 'low-vol' }"
        @click="activeTab = 'low-vol'"
      >
        <span>Low-Vol Tracker</span>
        <span class="tab-count mono tabular-nums">Top 10</span>
      </button>

      <button
        type="button"
        class="tab-btn"
        :class="{ active: activeTab === 'markets' }"
        @click="activeTab = 'markets'"
      >
        <span>All Markets Data</span>
        <span class="tab-count mono tabular-nums">
          {{ formatInteger(store.filteredCount) }}
        </span>
        <span v-if="store.liveOverrideCount > 0" class="tab-live-badge mono tabular-nums">
          {{ store.liveOverrideCount }} Live
        </span>
      </button>

      <button
        type="button"
        class="tab-btn"
        :class="{ active: activeTab === 'history' }"
        @click="activeTab = 'history'"
      >
        <span>Price History</span>
        <span class="tab-count mono tabular-nums">7d · 15</span>
      </button>
    </nav>

    <main class="main-content">
      <CurrencyValueSection
        v-if="activeTab === 'currency-value'"
        :app-leagues="store.leagues"
        :selected-app-league="store.selectedLeague"
      />

      <EfficientExchangeSection
        v-else-if="activeTab === 'efficient-exchange'"
        :markets="store.markets"
        :leagues="store.leagues"
        :selected-app-league="store.selectedLeague"
        :is-loading="store.isLoading"
      />

      <ArbitrageSection
        v-else-if="activeTab === 'arbitrage'"
        :opportunities="store.arbitrageOpportunities"
        :leagues="store.leagues"
        :total-all-leagues="store.markets.length"
        :selected-league="store.selectedLeague"
        :anchor-currencies="store.anchorCurrencies"
        :start-item-id="store.arbStartItemId"
        :min-volume="store.arbMinVolume"
        :include-marginal="store.arbIncludeMarginal"
        :sort-by="store.arbSortBy"
        :live-override-count="store.liveOverrideCount"
        :is-loading="store.isLoading"
        @update:selected-league="store.selectedLeague = $event"
        @update:start-item-id="store.arbStartItemId = $event"
        @update:min-volume="store.arbMinVolume = $event"
        @update:include-marginal="store.arbIncludeMarginal = $event"
        @update:sort-by="store.arbSortBy = $event"
        @apply-overrides="store.applyLegOverrides($event)"
        @clear-overrides="store.clearAllOverrides()"
      />

      <LVAdjustedSection
        v-else-if="activeTab === 'lv-adjusted'"
        :markets="store.markets"
        :leagues="store.leagues"
        :selected-app-league="store.selectedLeague"
        :is-loading="store.isLoading"
      />

      <LowVolArbitrageSection
        v-else-if="activeTab === 'low-vol'"
        :app-leagues="store.leagues"
        :selected-app-league="store.selectedLeague"
        :markets="store.markets"
      />

      <template v-else-if="activeTab === 'markets'">
        <MarketControls
          :leagues="store.leagues"
          :total-all-leagues="store.markets.length"
          :selected-league="store.selectedLeague"
          :selected-category="store.selectedCategory"
          :search-query="store.searchQuery"
          :hide-zero-volume="store.hideZeroVolume"
          @update:selected-league="store.selectedLeague = $event"
          @update:selected-category="store.selectedCategory = $event"
          @update:search-query="store.searchQuery = $event"
          @update:hide-zero-volume="store.hideZeroVolume = $event"
          @reset="store.resetFilters()"
        />

        <MarketsTable
          :markets="store.paginatedMarkets"
          :total-filtered="store.filteredCount"
          :show-league-badge="store.selectedLeague === ALL_LEAGUES"
          :sort-field="store.sortField"
          :sort-direction="store.sortDirection"
          :current-page="store.currentPage"
          :total-pages="store.totalPages"
          :page-size="store.pageSize"
          :is-loading="store.isLoading"
          @sort="store.setSort($event)"
          @update:current-page="store.currentPage = $event"
          @update:page-size="store.pageSize = $event"
          @clear-override="store.clearMarketOverride"
        />
      </template>

      <PriceHistorySection
        v-else
        :app-leagues="store.leagues"
        :selected-app-league="store.selectedLeague"
      />
    </main>
  </div>
</template>

<style scoped>
.app-shell {
  max-width: 1360px;
  margin: 0 auto;
  padding: 24px 20px 48px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.app-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 18px;
}

.brand-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.eyebrow {
  font-size: 11.5px;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--accent-gold);
}

.app-title {
  margin: 0;
  font-size: 28px;
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.15;
  color: var(--text-primary);
}

.endpoint-line {
  margin: 2px 0 0;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-muted);
}

.endpoint-code {
  padding: 2px 7px;
  border-radius: var(--radius-sm);
  background: rgba(148, 163, 184, 0.08);
  color: var(--text-secondary);
  word-break: break-all;
}

.banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-radius: var(--radius-md);
  font-size: 13px;
}

.error-banner {
  background: var(--accent-red-soft);
  border: 1px solid rgba(248, 113, 113, 0.35);
  color: #fecaca;
}

.info-banner {
  background: var(--accent-cyan-soft);
  border: 1px solid rgba(88, 185, 230, 0.35);
  color: #bae6fd;
}

.banner-btn {
  padding: 5px 12px;
  border-radius: var(--radius-sm);
  border: 1px solid rgba(254, 202, 202, 0.35);
  background: transparent;
  color: inherit;
  font-weight: 600;
  cursor: pointer;
}

.summary-strip {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}

.kpi-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 13px 16px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
}

.kpi-label {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--text-muted);
}

.kpi-value {
  font-size: 18px;
  font-weight: 700;
  color: var(--text-primary);
}

.kpi-sub {
  font-size: 13px;
  font-weight: 500;
  color: var(--text-muted);
}

.kpi-value.accent-green {
  color: var(--accent-green);
}

.kpi-value.accent-gold {
  color: var(--accent-gold);
}

/* Tab Bar */
.tab-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 5px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  width: fit-content;
}

.tab-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 9px 15px;
  border-radius: var(--radius-md);
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-secondary);
  font-size: 13.5px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.15s ease;
}

.tab-btn:hover {
  color: var(--text-primary);
}

.tab-btn.active {
  background: var(--bg-surface-elevated);
  border-color: var(--border-strong);
  color: var(--accent-gold);
}

.tab-count {
  padding: 1px 7px;
  border-radius: 999px;
  background: rgba(148, 163, 184, 0.12);
  color: var(--text-secondary);
  font-size: 11.5px;
}

.tab-btn.active .tab-count {
  background: var(--accent-gold-soft);
  color: var(--accent-gold);
}

.tab-live-badge {
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--accent-green-soft);
  color: var(--accent-green);
  font-size: 11px;
  font-weight: 700;
}

.main-content {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

@media (max-width: 960px) {
  .summary-strip {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 560px) {
  .app-shell {
    padding: 16px 12px 32px;
  }

  .summary-strip {
    grid-template-columns: 1fr;
  }

  .tab-bar {
    width: 100%;
  }

  .tab-btn {
    flex: 1 1 auto;
    justify-content: center;
  }
}
</style>
