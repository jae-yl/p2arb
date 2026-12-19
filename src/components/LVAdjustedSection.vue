<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import LVAdjustedCard from '@/components/LVAdjustedCard.vue'
import { ALL_LEAGUES, type LeagueSummary } from '@/stores/markets'
import type { ArbitrageSortBy, EnrichedMarket, FormattedItem } from '@/types/markets'
import { findTriangularArbitrage } from '@/utils/arbitrageFinder'
import {
  buildLVAdjustedOpportunity,
  type LVAdjustedOpportunity,
  type RoundingMode,
} from '@/utils/lvAdjustedArbitrage'
import { formatInteger } from '@/utils/itemFormatter'

const props = defineProps<{
  markets: EnrichedMarket[]
  leagues: LeagueSummary[]
  selectedAppLeague: string
  isLoading: boolean
}>()

// Strictly local observational filter state — never mutates global Pinia store
const localLeague = ref<string>(props.selectedAppLeague)
const startItemId = ref<string | null>(null)
const minVolume = ref<number>(10)
const sortBy = ref<ArbitrageSortBy>('profit')
const roundingMode = ref<RoundingMode>('strict-unit')
const maxLotGive = ref<number>(9)
const startBudget = ref<number>(10)
const profitableOnly = ref<boolean>(false)
const visibleLimit = ref<number>(12)

watch(
  () => props.selectedAppLeague,
  (newLeague) => {
    if (!localLeague.value || localLeague.value === ALL_LEAGUES) {
      localLeague.value = newLeague
    }
  },
)

watch(
  [localLeague, startItemId, minVolume, sortBy, roundingMode, maxLotGive, profitableOnly],
  () => {
    visibleLimit.value = 12
  },
)

/**
 * Purely observational snapshot of raw hourly market rates (ignores any live overrides
 * so this sandbox never couples to or alters other tabs' data).
 */
const scopedMarkets = computed<EnrichedMarket[]>(() => {
  const inLeague =
    localLeague.value === ALL_LEAGUES
      ? props.markets
      : props.markets.filter((m) => m.league === localLeague.value)

  return inLeague.map((m) => ({
    ...m,
    avgQuotePerBase: m.originalAvgQuotePerBase ?? m.avgQuotePerBase,
    isLiveOverride: false,
    liveBaseAmount: null,
    liveQuoteAmount: null,
  }))
})

const anchorCurrencies = computed<FormattedItem[]>(() => {
  const counts = new Map<string, { item: FormattedItem; degree: number }>()
  for (const m of scopedMarkets.value) {
    if (!m.hasTrades) continue
    const b = counts.get(m.baseItem.id)
    if (b) b.degree += 1
    else counts.set(m.baseItem.id, { item: m.baseItem, degree: 1 })

    const q = counts.get(m.quoteItem.id)
    if (q) q.degree += 1
    else counts.set(m.quoteItem.id, { item: m.quoteItem, degree: 1 })
  }

  return Array.from(counts.values())
    .filter((entry) => entry.degree >= 2)
    .sort((a, b) => b.degree - a.degree)
    .slice(0, 20)
    .map((entry) => entry.item)
})

const allAdjusted = computed<LVAdjustedOpportunity[]>(() => {
  const rawCandidates = findTriangularArbitrage(scopedMarkets.value, {
    minVolume: minVolume.value,
    startItemId: startItemId.value,
    includeMarginal: false,
    sortBy: sortBy.value,
    maxResults: 150,
  })

  const safeLotCap = Math.max(1, Math.min(200, Math.floor(maxLotGive.value || 9)))
  const safeBudget = Math.max(1, Math.floor(startBudget.value || 10))

  return rawCandidates
    .map((opp) => buildLVAdjustedOpportunity(opp, roundingMode.value, safeLotCap, safeBudget))
    .sort((a, b) => {
      if (sortBy.value === 'liquidity') {
        if (b.opportunity.bottleneckVolume !== a.opportunity.bottleneckVolume) {
          return b.opportunity.bottleneckVolume - a.opportunity.bottleneckVolume
        }
        return b.adjustedProfitPercent - a.adjustedProfitPercent
      }
      if (b.adjustedProfitPercent !== a.adjustedProfitPercent) {
        return b.adjustedProfitPercent - a.adjustedProfitPercent
      }
      return b.opportunity.bottleneckVolume - a.opportunity.bottleneckVolume
    })
})

const survivingCount = computed(() => allAdjusted.value.filter((a) => a.survivesRounding).length)

const displayedList = computed(() => {
  const base = profitableOnly.value
    ? allAdjusted.value.filter((a) => a.survivesRounding)
    : allAdjusted.value
  return base
})

const visibleEntries = computed(() => displayedList.value.slice(0, visibleLimit.value))
const hasMore = computed(() => displayedList.value.length > visibleLimit.value)
const showLeagueBadge = computed(() => localLeague.value === ALL_LEAGUES)
const safeGlobalBudget = computed(() => Math.max(1, Math.floor(startBudget.value || 10)))
</script>

<template>
  <section class="lv-section" aria-label="Low-volume whole-number rounded arbitrage sandbox">
    <!-- Observational Notice -->
    <div class="callout-bar">
      <div class="callout-content">
        <strong class="callout-title">
          Observational Rounding Sandbox · Worst-Case Whole-Number Ratios
        </strong>
        <p class="callout-desc">
          Currencies cannot be split into decimals in-game. Every leg here is automatically rounded
          against you to whole numbers (e.g. <code>1 : 5.1 → 1 : 5</code>,
          <code>2.3 : 1 → 3 : 1</code>, or capped to small lots when you don't have enough capital
          for large ratios like <code>23 : 40</code>). Adjust any leg's <strong>Give : Get</strong>
          or <strong>Budget</strong> locally to test returns —
          <strong>edits here are purely observational and never alter tables or other tabs.</strong>
        </p>
      </div>

      <div class="callout-stats">
        <span class="stat-pill mono tabular-nums" :class="{ positive: survivingCount > 0 }">
          {{ formatInteger(survivingCount) }} / {{ formatInteger(allAdjusted.length) }} survive
          rounding
        </span>
      </div>
    </div>

    <!-- Controls -->
    <div class="controls-bar">
      <label class="field">
        <span class="field-label">League</span>
        <select v-model="localLeague" class="select-input">
          <option v-for="league in leagues" :key="league.name" :value="league.name">
            {{ league.name }} ({{ formatInteger(league.active) }} active)
          </option>
          <option :value="ALL_LEAGUES">
            All Leagues ({{ formatInteger(markets.length) }})
          </option>
        </select>
      </label>

      <label class="field">
        <span class="field-label">Start / End Currency</span>
        <select
          class="select-input"
          :value="startItemId ?? ''"
          @change="startItemId = ($event.target as HTMLSelectElement).value || null"
        >
          <option value="">Any Anchor Currency</option>
          <option v-for="item in anchorCurrencies" :key="item.id" :value="item.id">
            {{ item.name }}
          </option>
        </select>
      </label>

      <label class="field">
        <span class="field-label">Rounding Mode</span>
        <select v-model="roundingMode" class="select-input">
          <option value="strict-unit">Strict Unit (1:⌊r⌋ or ⌈1/r⌉:1)</option>
          <option value="small-lot">Small-Lot Cap (Best integer ≤ cap)</option>
        </select>
      </label>

      <label v-if="roundingMode === 'small-lot'" class="field compact">
        <span class="field-label">Max Lot Give</span>
        <input
          v-model.number="maxLotGive"
          type="number"
          min="1"
          max="200"
          step="1"
          class="number-input mono tabular-nums"
        />
      </label>

      <label class="field compact">
        <span class="field-label">Starting Budget</span>
        <input
          v-model.number="startBudget"
          type="number"
          min="1"
          step="1"
          class="number-input mono tabular-nums"
        />
      </label>

      <label class="field">
        <span class="field-label">Min Volume / Leg</span>
        <select v-model.number="minVolume" class="select-input">
          <option :value="1">Any (&ge; 1 trade)</option>
          <option :value="5">Low (&ge; 5)</option>
          <option :value="10">Standard (&ge; 10)</option>
          <option :value="25">Medium (&ge; 25)</option>
          <option :value="100">High Liquidity (&ge; 100)</option>
        </select>
      </label>

      <label class="field">
        <span class="field-label">Sort By</span>
        <select v-model="sortBy" class="select-input">
          <option value="profit">Highest Rounded Return %</option>
          <option value="liquidity">Highest Liquidity (Vol)</option>
        </select>
      </label>

      <label class="toggle-chip" :class="{ active: profitableOnly }">
        <input v-model="profitableOnly" type="checkbox" />
        <span>Profitable after rounding only</span>
      </label>
    </div>

    <!-- States & List -->
    <div v-if="isLoading && allAdjusted.length === 0" class="state-card">
      <p class="state-title">Calculating worst-case whole-number arbitrage routes…</p>
    </div>

    <div v-else-if="displayedList.length === 0" class="state-card">
      <p class="state-title">
        {{
          profitableOnly
            ? 'No routes stayed profitable under current worst-case integer rounding'
            : 'No arbitrage routes matched these filters'
        }}
      </p>
      <p class="state-desc">
        Try switching to <strong>Small-Lot Cap</strong> rounding, unchecking "Profitable after
        rounding only" to inspect how close each route is, or lowering Min Volume / Leg.
      </p>
    </div>

    <div v-else class="cards-list">
      <LVAdjustedCard
        v-for="(entry, idx) in visibleEntries"
        :key="entry.opportunity.id"
        :entry="entry"
        :rank="idx + 1"
        :show-league-badge="showLeagueBadge"
        :global-budget="safeGlobalBudget"
      />

      <div v-if="hasMore" class="load-more-wrap">
        <button type="button" class="load-more-btn" @click="visibleLimit += 12">
          Show More Routes ({{ displayedList.length - visibleLimit }} remaining)
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.lv-section {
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
  max-width: 820px;
}

.callout-title {
  font-size: 13.5px;
  color: var(--accent-gold);
}

.callout-desc {
  margin: 0;
  font-size: 12.5px;
  color: var(--text-secondary);
  line-height: 1.5;
}

.callout-desc code {
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(148, 163, 184, 0.12);
  color: var(--text-primary);
  font-family: var(--font-mono);
  font-size: 11.5px;
}

.callout-stats {
  display: flex;
  align-items: center;
}

.stat-pill {
  padding: 6px 12px;
  border-radius: 999px;
  background: rgba(148, 163, 184, 0.12);
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 700;
}

.stat-pill.positive {
  background: var(--accent-green-soft);
  color: var(--accent-green);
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
  min-width: 170px;
}

.field.compact {
  min-width: 112px;
  max-width: 128px;
}

.field-label {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--text-muted);
}

.select-input,
.number-input {
  padding: 7px 10px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface-elevated);
  color: var(--text-primary);
  font-size: 13px;
  outline: none;
}

.select-input:focus,
.number-input:focus {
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

.cards-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.load-more-wrap {
  display: flex;
  justify-content: center;
  padding-top: 4px;
}

.load-more-btn {
  padding: 9px 18px;
  border-radius: var(--radius-md);
  border: 1px solid var(--border-strong);
  background: var(--accent-gold-soft);
  color: var(--accent-gold);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.load-more-btn:hover {
  background: rgba(217, 174, 91, 0.24);
}

@media (max-width: 560px) {
  .field,
  .field.compact {
    flex: 1 1 100%;
    max-width: none;
  }
}
</style>
