<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import ItemTooltip from '@/components/ItemTooltip.vue'
import { ALL_LEAGUES, type LeagueSummary } from '@/stores/markets'
import type { EnrichedMarket, FormattedItem } from '@/types/markets'
import {
  COMMON_CURRENCY_IDS,
  findEfficientExchanges,
  type EfficientExchangeSortBy,
} from '@/utils/efficientExchange'
import {
  formatCompactNumber,
  formatGold,
  formatInteger,
  formatRate,
} from '@/utils/itemFormatter'

const DEFAULT_FROM_ID = 'Metadata/Items/Currency/CurrencyAddModToRare' // Exalted Orb
const DEFAULT_TO_ID = 'Metadata/Items/Currency/CurrencyModValues' // Divine Orb

const props = defineProps<{
  markets: EnrichedMarket[]
  leagues: LeagueSummary[]
  selectedAppLeague: string
  isLoading: boolean
}>()

const selectedLeague = ref<string>(
  props.selectedAppLeague !== ALL_LEAGUES
    ? props.selectedAppLeague
    : props.leagues[0]?.name ?? '',
)
const fromItemId = ref<string>(DEFAULT_FROM_ID)
const toItemId = ref<string>(DEFAULT_TO_ID)
const targetAmount = ref<number>(1)
const minVolume = ref<number>(10)
const sortBy = ref<EfficientExchangeSortBy>('savings')
const onlyBetterThanDirect = ref<boolean>(true)
const visibleLimit = ref<number>(12)

watch(
  [() => props.selectedAppLeague, () => props.leagues],
  ([appLeague, leagueList]) => {
    if (!selectedLeague.value) {
      selectedLeague.value =
        appLeague !== ALL_LEAGUES ? appLeague : leagueList[0]?.name ?? ''
    } else if (
      leagueList.length > 0 &&
      !leagueList.some((l) => l.name === selectedLeague.value)
    ) {
      selectedLeague.value = leagueList[0]?.name ?? ''
    }
  },
  { immediate: true },
)

watch(
  [selectedLeague, fromItemId, toItemId, minVolume, sortBy, onlyBetterThanDirect],
  () => {
    visibleLimit.value = 12
  },
)

const leagueMarkets = computed(() =>
  props.markets.filter((m) => m.league === selectedLeague.value && m.hasTrades),
)

const currencyOptions = computed<{ common: FormattedItem[]; other: FormattedItem[] }>(() => {
  const volumeByItem = new Map<string, { item: FormattedItem; volume: number }>()

  for (const m of leagueMarkets.value) {
    const b = volumeByItem.get(m.baseItem.id)
    if (b) b.volume += m.baseVolume
    else volumeByItem.set(m.baseItem.id, { item: m.baseItem, volume: m.baseVolume })

    const q = volumeByItem.get(m.quoteItem.id)
    if (q) q.volume += m.quoteVolume
    else volumeByItem.set(m.quoteItem.id, { item: m.quoteItem, volume: m.quoteVolume })
  }

  const commonSet = new Set(COMMON_CURRENCY_IDS)
  const common: FormattedItem[] = []
  for (const id of COMMON_CURRENCY_IDS) {
    const entry = volumeByItem.get(id)
    if (entry) common.push(entry.item)
  }

  const other = Array.from(volumeByItem.values())
    .filter((entry) => !commonSet.has(entry.item.id))
    .sort((a, b) => b.volume - a.volume)
    .slice(0, 60)
    .map((entry) => entry.item)

  return { common, other }
})

const selectedFromItem = computed<FormattedItem | null>(() => {
  const all = [...currencyOptions.value.common, ...currencyOptions.value.other]
  return all.find((i) => i.id === fromItemId.value) ?? null
})

const selectedToItem = computed<FormattedItem | null>(() => {
  const all = [...currencyOptions.value.common, ...currencyOptions.value.other]
  return all.find((i) => i.id === toItemId.value) ?? null
})

const safeTargetAmount = computed(() => {
  const n = Number(targetAmount.value)
  return Number.isFinite(n) && n > 0 ? n : 1
})

const exchangeResult = computed(() =>
  findEfficientExchanges(props.markets, {
    league: selectedLeague.value,
    fromItemId: fromItemId.value,
    toItemId: toItemId.value,
    targetAmount: safeTargetAmount.value,
    minVolume: minVolume.value,
    sortBy: sortBy.value,
    onlyBetterThanDirect: onlyBetterThanDirect.value,
    maxResults: 50,
  }),
)

const visibleRoutes = computed(() => exchangeResult.value.routes.slice(0, visibleLimit.value))
const hasMore = computed(() => exchangeResult.value.routes.length > visibleLimit.value)

function swapCurrencies() {
  const prevFrom = fromItemId.value
  fromItemId.value = toItemId.value
  toItemId.value = prevFrom
}

function formatRatio(rate: number): string {
  if (!Number.isFinite(rate) || rate <= 0) return '—'
  if (rate >= 1) return `1 : ${formatRate(rate)}`
  return `${formatRate(1 / rate)} : 1`
}

function formatAmount(value: number): string {
  if (!Number.isFinite(value)) return '—'
  if (value >= 1000) return formatRate(value)
  if (value >= 10) return value.toFixed(1)
  if (value >= 1) return value.toFixed(2)
  return formatRate(value)
}

function formatSignedGoldDelta(delta: number): string {
  const sign = delta > 0 ? '+' : ''
  return `${sign}${formatGold(delta)}`
}
</script>

<template>
  <section class="exchange-section" aria-label="Efficient 2-step currency exchange finder">
    <!-- Info Callout -->
    <div class="callout-bar">
      <div class="callout-content">
        <strong class="callout-title">Efficient Exchange · 2-Step Bridge Routes (X → Y → Z)</strong>
        <p class="callout-desc">
          Pick the currency you want to <strong>spend (X)</strong> and the currency you want to
          <strong>receive (Z)</strong>. Compares the direct <code>X → Z</code> market rate against
          every 2-step path <code>X → Y → Z</code> in the same league to highlight routes that save
          currency—along with their 1h liquidity and expected gold cost.
        </p>
      </div>

      <div class="callout-stats">
        <span
          class="stat-pill mono tabular-nums"
          :class="{ positive: exchangeResult.betterCount > 0 }"
        >
          {{ formatInteger(exchangeResult.betterCount) }} route{{
            exchangeResult.betterCount === 1 ? '' : 's'
          }}
          cheaper than direct
        </span>
      </div>
    </div>

    <!-- Controls Card -->
    <div class="controls-card">
      <div class="pair-picker-row">
        <label class="field">
          <span class="field-label">League</span>
          <select v-model="selectedLeague" class="select-input">
            <option v-if="leagues.length === 0" value="">Loading leagues…</option>
            <option v-for="league in leagues" :key="league.name" :value="league.name">
              {{ league.name }} ({{ formatInteger(league.active) }} active)
            </option>
          </select>
        </label>

        <label class="field currency-field">
          <span class="field-label">From Currency (Spend X)</span>
          <select v-model="fromItemId" class="select-input">
            <optgroup label="Common Currencies">
              <option v-for="item in currencyOptions.common" :key="item.id" :value="item.id">
                {{ item.name }}
              </option>
            </optgroup>
            <optgroup v-if="currencyOptions.other.length > 0" label="Other Active Items">
              <option v-for="item in currencyOptions.other" :key="item.id" :value="item.id">
                {{ item.name }}
              </option>
            </optgroup>
          </select>
        </label>

        <button
          type="button"
          class="swap-btn"
          title="Swap From and To currencies"
          aria-label="Swap From and To currencies"
          @click="swapCurrencies"
        >
          ⇄
        </button>

        <label class="field currency-field">
          <span class="field-label">To Currency (Receive Z)</span>
          <select v-model="toItemId" class="select-input">
            <optgroup label="Common Currencies">
              <option v-for="item in currencyOptions.common" :key="item.id" :value="item.id">
                {{ item.name }}
              </option>
            </optgroup>
            <optgroup v-if="currencyOptions.other.length > 0" label="Other Active Items">
              <option v-for="item in currencyOptions.other" :key="item.id" :value="item.id">
                {{ item.name }}
              </option>
            </optgroup>
          </select>
        </label>

        <div class="field target-field">
          <span class="field-label">
            Target ({{ selectedToItem?.shortName ?? 'Z' }})
          </span>
          <div class="target-input-group">
            <input
              v-model.number="targetAmount"
              type="number"
              min="1"
              step="any"
              class="number-input mono tabular-nums"
            />
            <div class="preset-btns">
              <button
                v-for="preset in [1, 5, 10, 50]"
                :key="preset"
                type="button"
                class="preset-btn mono"
                :class="{ active: safeTargetAmount === preset }"
                @click="targetAmount = preset"
              >
                {{ preset }}
              </button>
            </div>
          </div>
        </div>
      </div>

      <div class="filters-row">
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
            <option value="savings">Most Savings (Lowest Cost)</option>
            <option value="liquidity">Highest Liquidity (Vol)</option>
            <option value="gold">Lowest Total Gold Cost</option>
          </select>
        </label>

        <label class="toggle-chip" :class="{ active: onlyBetterThanDirect }">
          <input v-model="onlyBetterThanDirect" type="checkbox" />
          <span>Only show routes cheaper than direct</span>
        </label>

        <span class="routes-summary mono tabular-nums">
          {{ formatInteger(exchangeResult.routes.length) }} /
          {{ formatInteger(exchangeResult.totalCandidates) }} bridge routes shown
        </span>
      </div>
    </div>

    <!-- Direct Trade Benchmark -->
    <div v-if="fromItemId === toItemId" class="state-card">
      <p class="state-title">Select two different currencies to compare exchange routes</p>
    </div>

    <template v-else>
      <div class="direct-card">
        <div class="direct-label-col">
          <span class="direct-eyebrow">Direct Trade Benchmark (X → Z)</span>
          <div v-if="exchangeResult.direct" class="direct-headline">
            <span class="mono tabular-nums direct-cost">
              {{ formatAmount(exchangeResult.direct.costX) }}
            </span>
            <ItemTooltip :item-id="exchangeResult.direct.leg.fromItem.id">
              <strong>{{ exchangeResult.direct.leg.fromItem.name }}</strong>
            </ItemTooltip>
            <span class="direct-arrow">→</span>
            <span class="mono tabular-nums direct-target">
              {{ formatAmount(safeTargetAmount) }}
            </span>
            <ItemTooltip :item-id="exchangeResult.direct.leg.toItem.id">
              <strong>{{ exchangeResult.direct.leg.toItem.name }}</strong>
            </ItemTooltip>
          </div>
          <div v-else class="direct-missing">
            No direct 1h market between
            <strong>{{ selectedFromItem?.name ?? 'X' }}</strong> and
            <strong>{{ selectedToItem?.name ?? 'Z' }}</strong> — showing available 2-step bridge
            routes.
          </div>
        </div>

        <div v-if="exchangeResult.direct" class="direct-metrics mono tabular-nums">
          <span class="metric-chip">
            Ratio: {{ formatRatio(exchangeResult.direct.leg.rate) }}
          </span>
          <span class="metric-chip">
            1h Vol: {{ formatCompactNumber(exchangeResult.direct.leg.minLegVolume) }}
          </span>
          <span
            v-if="exchangeResult.direct.totalGold !== null"
            class="metric-chip gold"
          >
            Gold: {{ formatGold(exchangeResult.direct.totalGold) }}
          </span>
        </div>
      </div>

      <!-- Loading / Empty / Route Cards -->
      <div v-if="isLoading && markets.length === 0" class="state-card">
        <p class="state-title">Scanning hourly markets for efficient exchange routes…</p>
      </div>

      <div v-else-if="visibleRoutes.length === 0" class="state-card">
        <p class="state-title">
          {{
            exchangeResult.direct && onlyBetterThanDirect
              ? 'Direct trade is already the cheapest route under these volume filters'
              : 'No 2-step bridge routes found between these currencies'
          }}
        </p>
        <p class="state-desc">
          Try lowering <strong>Min Volume / Leg</strong> or unchecking "Only show routes cheaper
          than direct" to inspect the closest bridge options.
        </p>
      </div>

      <div v-else class="routes-list">
        <article
          v-for="(route, idx) in visibleRoutes"
          :key="route.id"
          class="route-card"
          :class="{ cheaper: route.isBetterThanDirect && exchangeResult.direct }"
        >
          <header class="route-header">
            <div class="route-path">
              <span class="rank-badge mono tabular-nums">#{{ idx + 1 }}</span>

              <div class="route-chain">
                <ItemTooltip :item-id="route.fromItem.id">
                  <span class="node anchor">{{ route.fromItem.name }}</span>
                </ItemTooltip>
                <span class="arrow">→</span>
                <ItemTooltip :item-id="route.midItem.id">
                  <span class="node mid">{{ route.midItem.name }}</span>
                </ItemTooltip>
                <span class="arrow">→</span>
                <ItemTooltip :item-id="route.toItem.id">
                  <span class="node anchor">{{ route.toItem.name }}</span>
                </ItemTooltip>
              </div>
            </div>

            <div class="savings-cluster mono tabular-nums">
              <template v-if="route.savedX !== null && route.savingsPercent !== null">
                <span
                  class="savings-pill"
                  :class="route.savedX > 0 ? 'positive' : 'negative'"
                >
                  <template v-if="route.savedX > 0">
                    Saves {{ formatAmount(route.savedX) }} {{ route.fromItem.shortName }}
                    ({{ route.savingsPercent.toFixed(2) }}% cheaper)
                  </template>
                  <template v-else>
                    Costs {{ formatAmount(Math.abs(route.savedX)) }} more
                    ({{ Math.abs(route.savingsPercent).toFixed(2) }}% worse)
                  </template>
                </span>
              </template>
              <span v-else class="savings-pill neutral">
                Total: {{ formatAmount(route.costX) }} {{ route.fromItem.shortName }}
              </span>
            </div>
          </header>

          <!-- 2 Steps -->
          <div class="steps-grid">
            <div class="step-box">
              <div class="step-top">
                <span class="step-tag">Step 1</span>
                <span class="step-ratio mono tabular-nums">
                  Ratio {{ formatRatio(route.leg1.rate) }}
                </span>
              </div>
              <div class="step-trade mono tabular-nums">
                <span class="spend">
                  {{ formatAmount(route.leg1.spendAmount) }} {{ route.leg1.fromItem.shortName }}
                </span>
                <span class="arrow">→</span>
                <span class="receive">
                  <strong>{{ formatAmount(route.leg1.receiveAmount) }}</strong>
                  {{ route.leg1.toItem.shortName }}
                </span>
              </div>
              <div class="step-meta mono tabular-nums">
                <span>
                  1h Vol: {{ formatCompactNumber(route.leg1.fromVolume) }} →
                  {{ formatCompactNumber(route.leg1.toVolume) }}
                  (Min {{ formatCompactNumber(route.leg1.minLegVolume) }})
                </span>
                <span v-if="route.leg1.legGoldFee !== null" class="gold-text">
                  Gold: {{ formatGold(route.leg1.legGoldFee) }}
                </span>
              </div>
            </div>

            <div class="step-box">
              <div class="step-top">
                <span class="step-tag">Step 2</span>
                <span class="step-ratio mono tabular-nums">
                  Ratio {{ formatRatio(route.leg2.rate) }}
                </span>
              </div>
              <div class="step-trade mono tabular-nums">
                <span class="spend">
                  {{ formatAmount(route.leg2.spendAmount) }} {{ route.leg2.fromItem.shortName }}
                </span>
                <span class="arrow">→</span>
                <span class="receive">
                  <strong>{{ formatAmount(route.leg2.receiveAmount) }}</strong>
                  {{ route.leg2.toItem.shortName }}
                </span>
              </div>
              <div class="step-meta mono tabular-nums">
                <span>
                  1h Vol: {{ formatCompactNumber(route.leg2.fromVolume) }} →
                  {{ formatCompactNumber(route.leg2.toVolume) }}
                  (Min {{ formatCompactNumber(route.leg2.minLegVolume) }})
                </span>
                <span v-if="route.leg2.legGoldFee !== null" class="gold-text">
                  Gold: {{ formatGold(route.leg2.legGoldFee) }}
                </span>
              </div>
            </div>
          </div>

          <!-- Summary Footer -->
          <footer class="route-footer mono tabular-nums">
            <span class="footer-item">
              Total Spend:
              <strong>{{ formatAmount(route.costX) }} {{ route.fromItem.shortName }}</strong>
              <template v-if="exchangeResult.direct">
                <span class="muted">
                  (vs {{ formatAmount(exchangeResult.direct.costX) }} direct)
                </span>
              </template>
            </span>

            <div class="footer-right">
              <span class="footer-chip">
                Min Leg Vol: {{ formatCompactNumber(route.bottleneckVolume) }}
              </span>
              <span v-if="route.totalGold !== null" class="footer-chip gold">
                Total Gold: {{ formatGold(route.totalGold) }}
                <template v-if="route.extraGoldVsDirect !== null">
                  <span class="gold-delta">
                    ({{ formatSignedGoldDelta(route.extraGoldVsDirect) }} vs direct)
                  </span>
                </template>
              </span>
            </div>
          </footer>
        </article>

        <div v-if="hasMore" class="load-more-wrap">
          <button type="button" class="load-more-btn" @click="visibleLimit += 12">
            Show More Routes ({{ exchangeResult.routes.length - visibleLimit }} remaining)
          </button>
        </div>
      </div>
    </template>
  </section>
</template>

<style scoped>
.exchange-section {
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

.controls-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px 16px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
}

.pair-picker-row,
.filters-row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 10px;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 170px;
}

.currency-field {
  flex: 1 1 200px;
}

.target-field {
  min-width: 210px;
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

.swap-btn {
  height: 35px;
  padding: 0 12px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-strong);
  background: var(--accent-gold-soft);
  color: var(--accent-gold);
  font-size: 16px;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.15s ease;
}

.swap-btn:hover {
  background: rgba(217, 174, 91, 0.25);
}

.target-input-group {
  display: flex;
  align-items: center;
  gap: 6px;
}

.target-input-group .number-input {
  width: 82px;
}

.preset-btns {
  display: flex;
  gap: 4px;
}

.preset-btn {
  padding: 6px 8px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface-elevated);
  color: var(--text-secondary);
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
}

.preset-btn:hover,
.preset-btn.active {
  border-color: var(--border-strong);
  color: var(--accent-gold);
  background: var(--accent-gold-soft);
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

.routes-summary {
  margin-left: auto;
  align-self: center;
  font-size: 12px;
  color: var(--text-muted);
}

.direct-card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 13px 16px;
  border-radius: var(--radius-lg);
  background: linear-gradient(
      90deg,
      rgba(88, 185, 230, 0.08),
      rgba(217, 174, 91, 0.05) 60%,
      transparent
    ),
    var(--bg-surface);
  border: 1px solid var(--border-subtle);
}

.direct-label-col {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.direct-eyebrow {
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--accent-cyan);
}

.direct-headline {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px;
  font-size: 15px;
  color: var(--text-primary);
}

.direct-cost {
  font-weight: 700;
  color: var(--accent-gold);
}

.direct-target {
  font-weight: 700;
  color: var(--accent-cyan);
}

.direct-arrow {
  color: var(--text-muted);
}

.direct-missing {
  font-size: 13px;
  color: var(--text-secondary);
}

.direct-metrics {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.metric-chip {
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--bg-surface-elevated);
  border: 1px solid var(--border-subtle);
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 600;
}

.metric-chip.gold {
  border-color: var(--border-strong);
  background: var(--accent-gold-soft);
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

.routes-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.route-card {
  display: flex;
  flex-direction: column;
  gap: 11px;
  padding: 15px 17px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  transition: border-color 0.15s ease;
}

.route-card.cheaper {
  border-color: rgba(74, 222, 128, 0.28);
}

.route-card:hover {
  border-color: var(--border-strong);
}

.route-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.route-path {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 9px;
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
  gap: 7px;
  font-size: 14.5px;
  font-weight: 600;
}

.node.anchor {
  color: var(--text-primary);
}

.node.mid {
  color: var(--accent-cyan);
}

.arrow {
  color: var(--text-muted);
  font-weight: 400;
}

.savings-pill {
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
}

.savings-pill.positive {
  background: var(--accent-green-soft);
  color: var(--accent-green);
}

.savings-pill.negative {
  background: var(--accent-red-soft);
  color: var(--accent-red);
}

.savings-pill.neutral {
  background: var(--accent-gold-soft);
  color: var(--accent-gold);
}

.steps-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.step-box {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px;
  border-radius: var(--radius-md);
  background: var(--bg-surface-elevated);
  border: 1px solid var(--border-subtle);
}

.step-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.step-tag {
  font-size: 10.5px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--accent-gold);
}

.step-ratio {
  font-size: 11.5px;
  color: var(--text-secondary);
}

.step-trade {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px;
  font-size: 13px;
  color: var(--text-primary);
}

.step-trade .spend {
  color: var(--text-secondary);
}

.step-trade .receive strong {
  color: var(--text-primary);
}

.step-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 5px;
  border-top: 1px solid rgba(148, 163, 184, 0.08);
  font-size: 11px;
  color: var(--text-muted);
}

.gold-text {
  color: var(--accent-gold);
  font-weight: 600;
}

.route-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 12px;
  border-radius: var(--radius-sm);
  background: rgba(148, 163, 184, 0.06);
  font-size: 12px;
}

.footer-item {
  color: var(--text-secondary);
}

.footer-item strong {
  color: var(--text-primary);
}

.footer-item .muted {
  margin-left: 5px;
  color: var(--text-muted);
}

.footer-right {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.footer-chip {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--bg-surface-elevated);
  border: 1px solid var(--border-subtle);
  color: var(--text-secondary);
  font-size: 11.5px;
  font-weight: 600;
}

.footer-chip.gold {
  border-color: var(--border-strong);
  background: var(--accent-gold-soft);
  color: var(--accent-gold);
}

.gold-delta {
  font-weight: 500;
  opacity: 0.9;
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

@media (max-width: 820px) {
  .steps-grid {
    grid-template-columns: 1fr;
  }

  .routes-summary {
    margin-left: 0;
  }
}

@media (max-width: 560px) {
  .field {
    flex: 1 1 100%;
  }
}
</style>
