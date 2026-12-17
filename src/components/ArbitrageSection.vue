<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import ArbitrageCard from '@/components/ArbitrageCard.vue'
import { ALL_LEAGUES, type LeagueSummary, type LegOverrideInput } from '@/stores/markets'
import type { ArbitrageOpportunity, ArbitrageSortBy, FormattedItem } from '@/types/markets'
import { formatInteger } from '@/utils/itemFormatter'

const props = defineProps<{
  opportunities: ArbitrageOpportunity[]
  leagues: LeagueSummary[]
  totalAllLeagues: number
  selectedLeague: string
  anchorCurrencies: FormattedItem[]
  startItemId: string | null
  minVolume: number
  includeMarginal: boolean
  sortBy: ArbitrageSortBy
  liveOverrideCount: number
  isLoading: boolean
}>()

const emit = defineEmits<{
  'update:selectedLeague': [value: string]
  'update:startItemId': [value: string | null]
  'update:minVolume': [value: number]
  'update:includeMarginal': [value: boolean]
  'update:sortBy': [value: ArbitrageSortBy]
  'apply-overrides': [updates: LegOverrideInput[]]
  'clear-overrides': []
}>()

const visibleLimit = ref(12)

watch(
  [() => props.selectedLeague, () => props.startItemId, () => props.minVolume, () => props.sortBy],
  () => {
    visibleLimit.value = 12
  },
)

const visibleOpportunities = computed(() => props.opportunities.slice(0, visibleLimit.value))
const hasMore = computed(() => props.opportunities.length > visibleLimit.value)
const showLeagueBadge = computed(() => props.selectedLeague === ALL_LEAGUES)
</script>

<template>
  <section class="arb-section" aria-label="Suggested currency arbitrage opportunities">
    <!-- Info Callout -->
    <div class="callout-bar">
      <div class="callout-content">
        <strong class="callout-title">1-Hour Delayed Data · ±10% Theoretical Range</strong>
        <p class="callout-desc">
          Suggested triangular routes (<code>A → B → C → A</code>) are calculated from the most
          recently completed hourly snapshot and shown with a <strong>±10%</strong> drift band.
          Verify live ratios in-game under any sequence below — applying live ratios checks
          profitability and updates the hour-old market data across the entire app.
        </p>
      </div>

      <button
        v-if="liveOverrideCount > 0"
        type="button"
        class="clear-overrides-btn"
        @click="emit('clear-overrides')"
      >
        Reset {{ liveOverrideCount }} Live Update{{ liveOverrideCount > 1 ? 's' : '' }}
      </button>
    </div>

    <!-- Filter Controls -->
    <div class="arb-controls">
      <label class="field">
        <span class="field-label">League</span>
        <select
          class="select-input"
          :value="selectedLeague"
          @change="emit('update:selectedLeague', ($event.target as HTMLSelectElement).value)"
        >
          <option v-for="league in leagues" :key="league.name" :value="league.name">
            {{ league.name }} ({{ formatInteger(league.active) }} active)
          </option>
          <option :value="ALL_LEAGUES">
            All Leagues ({{ formatInteger(totalAllLeagues) }})
          </option>
        </select>
      </label>

      <label class="field">
        <span class="field-label">Start / End Currency</span>
        <select
          class="select-input"
          :value="startItemId ?? ''"
          @change="
            emit('update:startItemId', ($event.target as HTMLSelectElement).value || null)
          "
        >
          <option value="">Any Anchor Currency</option>
          <option v-for="item in anchorCurrencies" :key="item.id" :value="item.id">
            {{ item.name }}
          </option>
        </select>
      </label>

      <label class="field">
        <span class="field-label">Min Volume / Leg</span>
        <select
          class="select-input"
          :value="minVolume"
          @change="emit('update:minVolume', Number(($event.target as HTMLSelectElement).value))"
        >
          <option :value="1">Any (&ge; 1 trade)</option>
          <option :value="5">Low (&ge; 5)</option>
          <option :value="10">Standard (&ge; 10)</option>
          <option :value="25">Medium (&ge; 25)</option>
          <option :value="100">High Liquidity (&ge; 100)</option>
        </select>
      </label>

      <label class="field">
        <span class="field-label">Sort By</span>
        <select
          class="select-input"
          :value="sortBy"
          @change="
            emit('update:sortBy', ($event.target as HTMLSelectElement).value as ArbitrageSortBy)
          "
        >
          <option value="profit">Highest Est. Return %</option>
          <option value="liquidity">Highest Liquidity (Vol)</option>
        </select>
      </label>

      <label class="toggle-chip" :class="{ active: includeMarginal }">
        <input
          type="checkbox"
          :checked="includeMarginal"
          @change="emit('update:includeMarginal', ($event.target as HTMLInputElement).checked)"
        />
        <span>Include marginal (within +10%)</span>
      </label>
    </div>

    <!-- Loading / Empty / Cards -->
    <div v-if="isLoading && opportunities.length === 0" class="state-card">
      <p class="state-title">Scanning hourly markets for triangular arbitrage…</p>
    </div>

    <div v-else-if="opportunities.length === 0" class="state-card">
      <p class="state-title">No arbitrage sequences matched these filters</p>
      <p class="state-desc">
        Try lowering the minimum leg volume, selecting "Any Anchor Currency", or enabling marginal
        (+10%) candidates.
      </p>
    </div>

    <div v-else class="cards-list">
      <ArbitrageCard
        v-for="(opp, idx) in visibleOpportunities"
        :key="opp.id"
        :opportunity="opp"
        :rank="idx + 1"
        :show-league-badge="showLeagueBadge"
        @apply-overrides="emit('apply-overrides', $event)"
      />

      <div v-if="hasMore" class="load-more-wrap">
        <button type="button" class="load-more-btn" @click="visibleLimit += 12">
          Show More Suggestions ({{ opportunities.length - visibleLimit }} remaining)
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.arb-section {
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
  border-radius: var(--radius-lg);
  background: linear-gradient(135deg, rgba(217, 174, 91, 0.1), rgba(88, 185, 230, 0.06));
  border: 1px solid rgba(217, 174, 91, 0.28);
}

.callout-content {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-width: 920px;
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

.callout-desc code {
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(11, 13, 18, 0.55);
  color: var(--text-primary);
  font-family: var(--font-mono);
  font-size: 11.5px;
}

.clear-overrides-btn {
  padding: 8px 13px;
  border-radius: var(--radius-md);
  border: 1px solid rgba(248, 113, 113, 0.4);
  background: var(--accent-red-soft);
  color: #fecaca;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}

.clear-overrides-btn:hover {
  border-color: rgba(248, 113, 113, 0.7);
}

.arb-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 12px;
  padding: 14px 16px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
}

.field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 175px;
  flex: 1 1 175px;
}

.field-label {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--text-muted);
}

.select-input {
  height: 38px;
  padding: 0 11px;
  border-radius: var(--radius-md);
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface-elevated);
  color: var(--text-primary);
  font-size: 13px;
  outline: none;
}

.select-input:focus {
  border-color: var(--accent-gold);
}

.toggle-chip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 38px;
  padding: 0 13px;
  border-radius: var(--radius-md);
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface-elevated);
  color: var(--text-secondary);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  user-select: none;
  white-space: nowrap;
}

.toggle-chip input {
  accent-color: var(--accent-gold);
  cursor: pointer;
}

.toggle-chip.active {
  border-color: var(--border-strong);
  background: var(--accent-gold-soft);
  color: var(--accent-gold);
}

.cards-list {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.state-card {
  padding: 44px 20px;
  text-align: center;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
}

.state-title {
  margin: 0 0 6px;
  font-size: 15px;
  font-weight: 600;
  color: var(--text-primary);
}

.state-desc {
  margin: 0;
  font-size: 13px;
  color: var(--text-muted);
}

.load-more-wrap {
  display: flex;
  justify-content: center;
  padding-top: 4px;
}

.load-more-btn {
  padding: 10px 18px;
  border-radius: var(--radius-md);
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface);
  color: var(--text-primary);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.load-more-btn:hover {
  border-color: var(--border-strong);
  color: var(--accent-gold);
}
</style>
