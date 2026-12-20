<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import ItemTooltip from '@/components/ItemTooltip.vue'
import type { LegOverrideInput } from '@/stores/markets'
import type { ArbitrageLeg, ArbitrageOpportunity } from '@/types/markets'
import { STALE_DRIFT_FACTOR } from '@/utils/arbitrageFinder'
import {
  computeTransactionGoldFee,
  formatCompactNumber,
  formatGold,
  formatRate,
  getItemGoldFee,
} from '@/utils/itemFormatter'

const props = defineProps<{
  opportunity: ArbitrageOpportunity
  showLeagueBadge: boolean
  rank: number
}>()

const emit = defineEmits<{
  'apply-overrides': [updates: LegOverrideInput[]]
}>()

interface LegDraft {
  give: string
  get: string
  dirty: boolean
}

function makeInitialDrafts(legs: [ArbitrageLeg, ArbitrageLeg, ArbitrageLeg]): [LegDraft, LegDraft, LegDraft] {
  return [
    { give: String(legs[0].defaultGive), get: String(legs[0].defaultGet), dirty: false },
    { give: String(legs[1].defaultGive), get: String(legs[1].defaultGet), dirty: false },
    { give: String(legs[2].defaultGive), get: String(legs[2].defaultGet), dirty: false },
  ]
}

const drafts = ref<[LegDraft, LegDraft, LegDraft]>(makeInitialDrafts(props.opportunity.legs))
const justSaved = ref(false)
let savedTimeout: number | null = null

// Keep untouched inputs synced if the underlying market is updated elsewhere (or after saving)
watch(
  () => props.opportunity.legs,
  (newLegs, oldLegs) => {
    const cycleChanged =
      !oldLegs ||
      newLegs[0].marketKey !== oldLegs[0].marketKey ||
      newLegs[1].marketKey !== oldLegs[1].marketKey ||
      newLegs[2].marketKey !== oldLegs[2].marketKey ||
      newLegs[0].fromItem.id !== oldLegs[0].fromItem.id

    if (cycleChanged) {
      drafts.value = makeInitialDrafts(newLegs)
      return
    }

    for (let i = 0; i < 3; i++) {
      const draft = drafts.value[i]!
      const leg = newLegs[i]!
      if (!draft.dirty) {
        draft.give = String(leg.defaultGive)
        draft.get = String(leg.defaultGet)
      }
    }
  },
  { deep: false },
)

function parsePositive(raw: string): number | null {
  const n = Number(raw)
  if (!Number.isFinite(n) || n <= 0) return null
  return n
}

const parsedLegs = computed(() => {
  return props.opportunity.legs.map((leg, idx) => {
    const draft = drafts.value[idx]!
    const give = parsePositive(draft.give)
    const get = parsePositive(draft.get)
    const valid = give !== null && get !== null
    const liveRate = valid ? get / give : null
    const isVerifiedOrDirty = leg.isLiveOverride || draft.dirty
    const baseGoldFee = getItemGoldFee(leg.toItem.id)
    const txGoldFee = valid ? computeTransactionGoldFee(leg.toItem.id, get!) : null
    return {
      leg,
      draft,
      give,
      get,
      valid,
      liveRate,
      isVerifiedOrDirty,
      baseGoldFee,
      txGoldFee,
    }
  })
})

const allInputsValid = computed(() => parsedLegs.value.every((l) => l.valid))
const dirtyCount = computed(() => drafts.value.filter((d) => d.dirty).length)
const verifiedCount = computed(() => parsedLegs.value.filter((l) => l.isVerifiedOrDirty).length)

const liveEvaluation = computed(() => {
  if (!allInputsValid.value) return null
  const r1 = parsedLegs.value[0]!.liveRate!
  const r2 = parsedLegs.value[1]!.liveRate!
  const r3 = parsedLegs.value[2]!.liveRate!

  const multiplier = r1 * r2 * r3
  if (!Number.isFinite(multiplier) || multiplier <= 0) return null

  const profitPercent = (multiplier - 1) * 100
  const lowMultiplier = multiplier * (1 - STALE_DRIFT_FACTOR)
  const highMultiplier = multiplier * (1 + STALE_DRIFT_FACTOR)
  const lowProfitPercent = (lowMultiplier - 1) * 100
  const highProfitPercent = (highMultiplier - 1) * 100

  // Sample walkthrough starting with 100 units (or 1 unit for very high-value anchors like Mirror)
  const sampleStart = props.opportunity.startItem.id.includes('CurrencyDuplicate') ? 1 : 100
  const afterStep1 = sampleStart * r1
  const afterStep2 = afterStep1 * r2
  const afterStep3 = afterStep2 * r3

  const step1Gold = computeTransactionGoldFee(props.opportunity.legs[0].toItem.id, afterStep1)
  const step2Gold = computeTransactionGoldFee(props.opportunity.legs[1].toItem.id, afterStep2)
  const step3Gold = computeTransactionGoldFee(props.opportunity.legs[2].toItem.id, afterStep3)
  const totalGold =
    step1Gold !== null && step2Gold !== null && step3Gold !== null
      ? step1Gold + step2Gold + step3Gold
      : null

  return {
    multiplier,
    profitPercent,
    lowProfitPercent,
    highProfitPercent,
    works: multiplier > 1,
    sampleStart,
    afterStep1,
    afterStep2,
    afterStep3,
    step1Gold,
    step2Gold,
    step3Gold,
    totalGold,
  }
})

function formatSignedPercent(value: number): string {
  const sign = value > 0 ? '+' : ''
  return `${sign}${value.toFixed(2)}%`
}

function formatLegRefRange(leg: ArbitrageLeg): string {
  if (leg.rate >= 1) {
    return `1 : ${formatRate(leg.rateLow)}–${formatRate(leg.rateHigh)}`
  }
  const invLow = 1 / leg.rateHigh
  const invHigh = 1 / leg.rateLow
  return `${formatRate(invLow)}–${formatRate(invHigh)} : 1`
}

function onInput(idx: number, field: 'give' | 'get', value: string) {
  const draft = drafts.value[idx]!
  draft[field] = value
  draft.dirty = true
  justSaved.value = false
}

function resetDrafts() {
  drafts.value = makeInitialDrafts(props.opportunity.legs)
  justSaved.value = false
}

function commitOverrides(onlyDirty: boolean) {
  if (!allInputsValid.value) return

  const updates: LegOverrideInput[] = []
  for (const item of parsedLegs.value) {
    if (onlyDirty && !item.draft.dirty) continue
    if (item.give === null || item.get === null) continue
    updates.push({
      league: item.leg.league,
      marketId: item.leg.marketId,
      isForward: item.leg.isForward,
      give: item.give,
      get: item.get,
    })
  }

  if (updates.length === 0) return

  emit('apply-overrides', updates)

  for (const draft of drafts.value) {
    draft.dirty = false
  }
  justSaved.value = true
  if (savedTimeout !== null) window.clearTimeout(savedTimeout)
  savedTimeout = window.setTimeout(() => {
    justSaved.value = false
  }, 3000)
}

const statusBadge = computed(() => {
  const opp = props.opportunity
  if (opp.isFullyLive) {
    return opp.multiplier > 1
      ? { label: 'Live Verified · Works', tone: 'green' }
      : { label: 'Live Verified · Unprofitable', tone: 'red' }
  }
  if (opp.lowProfitPercent > 0) {
    return { label: 'Strong (>0% even at -10%)', tone: 'green' }
  }
  if (opp.profitPercent > 0) {
    return { label: 'Likely Exploitable (Check Live)', tone: 'gold' }
  }
  return { label: 'Possible within +10%', tone: 'cyan' }
})

/** Visual marker position (0–100%) for 0% break-even inside [lowProfitPercent, highProfitPercent] */
const breakEvenPercent = computed(() => {
  const low = props.opportunity.lowProfitPercent
  const high = props.opportunity.highProfitPercent
  if (high <= low) return 50
  const pos = ((0 - low) / (high - low)) * 100
  return Math.max(0, Math.min(100, pos))
})
</script>

<template>
  <article class="arb-card" :class="{ 'fully-live': opportunity.isFullyLive }">
    <!-- Header: sequence flow + status badges -->
    <header class="card-header">
      <div class="sequence-flow">
        <span class="rank-pill mono tabular-nums">#{{ rank }}</span>
        <ItemTooltip class="node-chip anchor" :item-id="opportunity.legs[0].fromItem.id">
          {{ opportunity.legs[0].fromItem.name }}
        </ItemTooltip>
        <span class="flow-arrow" aria-hidden="true">→</span>
        <ItemTooltip class="node-chip" :item-id="opportunity.legs[1].fromItem.id">
          {{ opportunity.legs[1].fromItem.name }}
        </ItemTooltip>
        <span class="flow-arrow" aria-hidden="true">→</span>
        <ItemTooltip class="node-chip" :item-id="opportunity.legs[2].fromItem.id">
          {{ opportunity.legs[2].fromItem.name }}
        </ItemTooltip>
        <span class="flow-arrow" aria-hidden="true">→</span>
        <ItemTooltip class="node-chip anchor" :item-id="opportunity.legs[2].toItem.id">
          {{ opportunity.legs[2].toItem.name }}
        </ItemTooltip>
      </div>

      <div class="badge-group">
        <span v-if="showLeagueBadge" class="pill pill-league">{{ opportunity.league }}</span>
        <span v-if="opportunity.liveLegsCount > 0 && !opportunity.isFullyLive" class="pill pill-live">
          {{ opportunity.liveLegsCount }}/3 Live
        </span>
        <span v-if="opportunity.isLowLiquidity" class="pill pill-warn" title="Low 1h volume or extreme spread; verify stock in-game">
          Low Liquidity
        </span>
        <span class="pill" :class="`pill-${statusBadge.tone}`">{{ statusBadge.label }}</span>
      </div>
    </header>

    <!-- Theoretical ±10% Range Strip -->
    <div class="metrics-strip">
      <div class="metric-box">
        <span class="metric-label">Theoretical Low (-10%)</span>
        <span
          class="metric-val mono tabular-nums"
          :class="opportunity.lowProfitPercent > 0 ? 'text-green' : 'text-muted'"
        >
          {{ formatSignedPercent(opportunity.lowProfitPercent) }}
        </span>
        <span class="metric-sub mono tabular-nums">{{ opportunity.lowMultiplier.toFixed(4) }}×</span>
      </div>

      <div class="metric-box highlight-box">
        <span class="metric-label">
          {{ opportunity.isFullyLive ? 'Live Return' : 'Current Est. Return' }}
        </span>
        <span
          class="metric-val primary mono tabular-nums"
          :class="opportunity.profitPercent > 0 ? 'text-gold' : 'text-red'"
        >
          {{ formatSignedPercent(opportunity.profitPercent) }}
        </span>
        <span class="metric-sub mono tabular-nums">{{ opportunity.multiplier.toFixed(4) }}×</span>
      </div>

      <div class="metric-box">
        <span class="metric-label">Theoretical High (+10%)</span>
        <span
          class="metric-val mono tabular-nums"
          :class="opportunity.highProfitPercent > 0 ? 'text-green' : 'text-red'"
        >
          {{ formatSignedPercent(opportunity.highProfitPercent) }}
        </span>
        <span class="metric-sub mono tabular-nums">{{ opportunity.highMultiplier.toFixed(4) }}×</span>
      </div>

      <div class="metric-box range-box">
        <div class="range-head">
          <span class="metric-label">±10% Break-Even Visual</span>
          <span class="metric-sub tabular-nums">
            Min leg vol: <strong>{{ formatCompactNumber(opportunity.bottleneckVolume) }}</strong>
          </span>
        </div>
        <div class="range-track" aria-hidden="true">
          <div class="range-loss" :style="{ width: `${breakEvenPercent}%` }" />
          <div class="range-gain" :style="{ width: `${100 - breakEvenPercent}%` }" />
          <div class="range-zero" :style="{ left: `${breakEvenPercent}%` }" title="0% Break-even" />
        </div>
        <div class="range-labels mono tabular-nums">
          <span>{{ formatSignedPercent(opportunity.lowProfitPercent) }}</span>
          <span>0%</span>
          <span>{{ formatSignedPercent(opportunity.highProfitPercent) }}</span>
        </div>
      </div>
    </div>

    <!-- Real-Time Market Ratio Inputs -->
    <div class="verifier-section">
      <div class="verifier-heading">
        <span class="verifier-title">Check Real-Time Market Ratios</span>
        <span class="verifier-hint">
          Enter current in-game exchange ratios (Give → Get) to verify &amp; update hour-old market data
        </span>
      </div>

      <div class="legs-grid">
        <div
          v-for="(item, idx) in parsedLegs"
          :key="item.leg.marketKey + '-' + idx"
          class="leg-card"
          :class="{
            'is-dirty': item.draft.dirty,
            'is-live': item.leg.isLiveOverride && !item.draft.dirty,
            'is-invalid': !item.valid,
          }"
        >
          <div class="leg-top">
            <span class="leg-step">Step {{ idx + 1 }}</span>
            <span v-if="item.draft.dirty" class="leg-badge dirty">Edited</span>
            <span v-else-if="item.leg.isLiveOverride" class="leg-badge live">LIVE</span>
            <span v-else class="leg-badge stale">1h old</span>
          </div>

          <div class="leg-pair">
            <ItemTooltip class="leg-item" :item-id="item.leg.fromItem.id">
              {{ item.leg.fromItem.name }}
            </ItemTooltip>
            <span class="leg-arrow">→</span>
            <ItemTooltip class="leg-item" :item-id="item.leg.toItem.id">
              {{ item.leg.toItem.name }}
            </ItemTooltip>
          </div>

          <div class="ratio-inputs">
            <label class="ratio-field">
              <ItemTooltip class="ratio-unit" :item-id="item.leg.fromItem.id">
                {{ item.leg.fromItem.shortName }}
              </ItemTooltip>
              <input
                type="number"
                step="any"
                min="0"
                class="ratio-input mono tabular-nums"
                :value="item.draft.give"
                :aria-label="`Step ${idx + 1} give ${item.leg.fromItem.name}`"
                @input="onInput(idx, 'give', ($event.target as HTMLInputElement).value)"
              />
            </label>

            <span class="ratio-colon" aria-hidden="true">:</span>

            <label class="ratio-field">
              <ItemTooltip class="ratio-unit" :item-id="item.leg.toItem.id">
                {{ item.leg.toItem.shortName }}
              </ItemTooltip>
              <input
                type="number"
                step="any"
                min="0"
                class="ratio-input mono tabular-nums"
                :value="item.draft.get"
                :aria-label="`Step ${idx + 1} receive ${item.leg.toItem.name}`"
                @input="onInput(idx, 'get', ($event.target as HTMLInputElement).value)"
              />
            </label>
          </div>

          <div class="leg-meta tabular-nums">
            <span v-if="!item.valid" class="invalid-msg">Enter positive numbers</span>
            <template v-else>
              <span class="meta-ref">±10% band: <span class="mono">{{ formatLegRefRange(item.leg) }}</span></span>
              <span class="meta-vol">Vol: {{ formatCompactNumber(item.leg.minLegVolume) }}</span>
            </template>
          </div>

          <div v-if="item.valid && item.baseGoldFee !== null" class="leg-gold mono tabular-nums">
            <span>Gold fee: <strong>{{ formatGold(item.txGoldFee ?? 0) }}</strong></span>
            <span class="gold-unit">{{ formatGold(item.baseGoldFee) }}/unit</span>
          </div>
        </div>
      </div>

      <!-- Live Arbitrage Check Result & Apply Button -->
      <div
        class="check-bar"
        :class="{
          'verdict-works': liveEvaluation?.works === true,
          'verdict-fails': liveEvaluation?.works === false,
        }"
      >
        <div v-if="liveEvaluation" class="verdict-info">
          <div class="verdict-headline">
            <span class="verdict-icon" aria-hidden="true">
              {{ liveEvaluation.works ? '✓' : '✕' }}
            </span>
            <strong class="verdict-text">
              {{ liveEvaluation.works ? 'Arbitrage Works' : 'Arbitrage Does Not Work' }}
            </strong>
            <span class="verdict-pct mono tabular-nums">
              {{ formatSignedPercent(liveEvaluation.profitPercent) }}
              ({{ liveEvaluation.multiplier.toFixed(4) }}×)
            </span>
            <span v-if="verifiedCount < 3" class="verdict-band mono tabular-nums">
              · ±10% range: {{ formatSignedPercent(liveEvaluation.lowProfitPercent) }} to
              {{ formatSignedPercent(liveEvaluation.highProfitPercent) }}
            </span>
            <span v-else class="verdict-exact">· All 3 exchanges verified</span>
          </div>

          <div class="walkthrough mono tabular-nums">
            {{ formatRate(liveEvaluation.sampleStart) }} {{ opportunity.legs[0].fromItem.shortName }}
            → {{ formatRate(liveEvaluation.afterStep1) }} {{ opportunity.legs[1].fromItem.shortName }}
            → {{ formatRate(liveEvaluation.afterStep2) }} {{ opportunity.legs[2].fromItem.shortName }}
            → <strong>{{ formatRate(liveEvaluation.afterStep3) }} {{ opportunity.legs[2].toItem.shortName }}</strong>
          </div>

          <div v-if="liveEvaluation.totalGold !== null" class="gold-walkthrough mono tabular-nums">
            <span class="gold-total">
              Est. Gold ({{ formatRate(liveEvaluation.sampleStart) }}
              {{ opportunity.legs[0].fromItem.shortName }}):
              <strong>{{ formatGold(liveEvaluation.totalGold) }}</strong>
            </span>
            <span class="gold-breakdown">
              ({{ formatGold(liveEvaluation.step1Gold!) }} + {{ formatGold(liveEvaluation.step2Gold!) }}
              + {{ formatGold(liveEvaluation.step3Gold!) }})
            </span>
          </div>
        </div>

        <div v-else class="verdict-info">
          <strong class="verdict-text">Enter valid positive ratios for all 3 steps to check arbitrage.</strong>
        </div>

        <div class="check-actions">
          <span v-if="justSaved" class="saved-toast">Hour-old data updated!</span>

          <button
            v-if="dirtyCount > 0"
            type="button"
            class="btn-ghost"
            @click="resetDrafts"
          >
            Reset
          </button>

          <button
            v-if="dirtyCount > 0 && dirtyCount < 3"
            type="button"
            class="btn-secondary"
            :disabled="!allInputsValid"
            @click="commitOverrides(false)"
          >
            Mark All 3 Live
          </button>

          <button
            type="button"
            class="btn-primary"
            :disabled="!allInputsValid"
            @click="commitOverrides(dirtyCount > 0 && dirtyCount < 3)"
          >
            {{
              dirtyCount > 0 && dirtyCount < 3
                ? `Update ${dirtyCount} Modified Exchange${dirtyCount > 1 ? 's' : ''}`
                : 'Update Market Data'
            }}
          </button>
        </div>
      </div>
    </div>
  </article>
</template>

<style scoped>
.arb-card {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 16px 18px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
}

.arb-card.fully-live {
  border-color: rgba(74, 222, 128, 0.35);
}

.card-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.sequence-flow {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
}

.rank-pill {
  padding: 2px 7px;
  border-radius: var(--radius-sm);
  background: rgba(148, 163, 184, 0.12);
  color: var(--text-secondary);
  font-size: 11.5px;
  font-weight: 600;
}

.node-chip {
  padding: 4px 10px;
  border-radius: var(--radius-sm);
  background: var(--bg-surface-elevated);
  border: 1px solid var(--border-subtle);
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
}

.node-chip.anchor {
  border-color: rgba(217, 174, 91, 0.35);
  background: rgba(217, 174, 91, 0.08);
  color: var(--accent-gold);
}

.flow-arrow {
  color: var(--text-muted);
  font-weight: 700;
}

.badge-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.pill {
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
}

.pill-green {
  background: var(--accent-green-soft);
  color: var(--accent-green);
}

.pill-gold {
  background: var(--accent-gold-soft);
  color: var(--accent-gold);
}

.pill-cyan {
  background: var(--accent-cyan-soft);
  color: var(--accent-cyan);
}

.pill-red {
  background: var(--accent-red-soft);
  color: var(--accent-red);
}

.pill-warn {
  background: rgba(251, 191, 36, 0.14);
  color: var(--accent-amber);
}

.pill-live {
  background: var(--accent-green-soft);
  color: var(--accent-green);
}

.pill-league {
  background: rgba(148, 163, 184, 0.14);
  color: var(--text-secondary);
}

/* Metrics Strip */
.metrics-strip {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr)) minmax(220px, 1.4fr);
  gap: 10px;
}

.metric-box {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 12px;
  border-radius: var(--radius-md);
  background: rgba(11, 13, 18, 0.55);
  border: 1px solid var(--border-subtle);
}

.metric-box.highlight-box {
  border-color: rgba(217, 174, 91, 0.25);
  background: rgba(217, 174, 91, 0.05);
}

.metric-label {
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--text-muted);
}

.metric-val {
  font-size: 17px;
  font-weight: 700;
  line-height: 1.25;
}

.metric-val.primary {
  font-size: 19px;
}

.metric-sub {
  font-size: 11.5px;
  color: var(--text-muted);
}

.text-green {
  color: var(--accent-green);
}

.text-gold {
  color: var(--accent-gold);
}

.text-red {
  color: var(--accent-red);
}

.text-muted {
  color: var(--text-secondary);
}

.range-box {
  justify-content: space-between;
  gap: 6px;
}

.range-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.range-track {
  position: relative;
  display: flex;
  height: 8px;
  border-radius: 999px;
  overflow: hidden;
  background: rgba(148, 163, 184, 0.14);
}

.range-loss {
  background: rgba(248, 113, 113, 0.45);
}

.range-gain {
  background: rgba(74, 222, 128, 0.55);
}

.range-zero {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 2px;
  background: #ffffff;
  transform: translateX(-1px);
}

.range-labels {
  display: flex;
  justify-content: space-between;
  font-size: 10.5px;
  color: var(--text-muted);
}

/* Verifier Section */
.verifier-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-top: 12px;
  border-top: 1px solid var(--border-subtle);
}

.verifier-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.verifier-title {
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--text-secondary);
}

.verifier-hint {
  font-size: 12px;
  color: var(--text-muted);
}

.legs-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}

.leg-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 11px 12px;
  border-radius: var(--radius-md);
  background: var(--bg-surface-elevated);
  border: 1px solid var(--border-subtle);
  transition: border-color 0.15s ease;
}

.leg-card.is-dirty {
  border-color: rgba(217, 174, 91, 0.55);
}

.leg-card.is-live {
  border-color: rgba(74, 222, 128, 0.4);
}

.leg-card.is-invalid {
  border-color: rgba(248, 113, 113, 0.65);
}

.leg-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.leg-step {
  font-size: 10.5px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--text-muted);
}

.leg-badge {
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 600;
}

.leg-badge.live {
  background: var(--accent-green-soft);
  color: var(--accent-green);
}

.leg-badge.dirty {
  background: var(--accent-gold-soft);
  color: var(--accent-gold);
}

.leg-badge.stale {
  background: rgba(148, 163, 184, 0.12);
  color: var(--text-muted);
}

.leg-pair {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
}

.leg-item {
  overflow: hidden;
  text-overflow: ellipsis;
}

.leg-arrow {
  color: var(--accent-gold);
  flex-shrink: 0;
}

.ratio-inputs {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: end;
  gap: 6px;
}

.ratio-field {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.ratio-unit {
  font-size: 10.5px;
  color: var(--text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ratio-input {
  width: 100%;
  height: 34px;
  padding: 0 8px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-subtle);
  background: var(--bg-canvas);
  color: var(--text-primary);
  font-size: 13px;
  font-weight: 600;
  outline: none;
}

.ratio-input:focus {
  border-color: var(--accent-gold);
}

.ratio-colon {
  padding-bottom: 6px;
  font-weight: 700;
  color: var(--text-muted);
}

.leg-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 11px;
  color: var(--text-muted);
}

.leg-gold {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding-top: 4px;
  border-top: 1px solid rgba(148, 163, 184, 0.08);
  font-size: 11px;
  color: var(--accent-gold);
}

.gold-unit {
  color: var(--text-muted);
}

.gold-walkthrough {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px;
  font-size: 11.5px;
  color: var(--accent-gold);
}

.gold-breakdown {
  font-size: 11px;
  color: var(--text-muted);
}

.invalid-msg {
  color: var(--accent-red);
  font-weight: 500;
}

/* Live Check Bar */
.check-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 11px 14px;
  border-radius: var(--radius-md);
  background: rgba(11, 13, 18, 0.6);
  border: 1px solid var(--border-subtle);
}

.check-bar.verdict-works {
  border-color: rgba(74, 222, 128, 0.35);
  background: rgba(74, 222, 128, 0.06);
}

.check-bar.verdict-fails {
  border-color: rgba(248, 113, 113, 0.35);
  background: rgba(248, 113, 113, 0.06);
}

.verdict-info {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.verdict-headline {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 7px;
  font-size: 13px;
}

.verdict-works .verdict-icon,
.verdict-works .verdict-text,
.verdict-works .verdict-pct {
  color: var(--accent-green);
}

.verdict-fails .verdict-icon,
.verdict-fails .verdict-text,
.verdict-fails .verdict-pct {
  color: var(--accent-red);
}

.verdict-pct {
  font-weight: 700;
}

.verdict-band,
.verdict-exact {
  font-size: 11.5px;
  color: var(--text-secondary);
}

.walkthrough {
  font-size: 11.5px;
  color: var(--text-secondary);
}

.walkthrough strong {
  color: var(--text-primary);
}

.check-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.saved-toast {
  font-size: 12px;
  font-weight: 600;
  color: var(--accent-green);
}

.btn-primary,
.btn-secondary,
.btn-ghost {
  height: 34px;
  padding: 0 13px;
  border-radius: var(--radius-sm);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.15s ease;
}

.btn-primary {
  border: 1px solid var(--accent-gold);
  background: var(--accent-gold);
  color: #12100b;
}

.btn-primary:hover:not(:disabled) {
  background: var(--accent-gold-hover);
  border-color: var(--accent-gold-hover);
}

.btn-primary:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.btn-secondary {
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface-elevated);
  color: var(--text-primary);
}

.btn-secondary:hover:not(:disabled) {
  border-color: var(--border-strong);
  color: var(--accent-gold);
}

.btn-ghost {
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-secondary);
}

.btn-ghost:hover {
  color: var(--text-primary);
  background: rgba(148, 163, 184, 0.1);
}

@media (max-width: 980px) {
  .metrics-strip {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .legs-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 560px) {
  .metrics-strip {
    grid-template-columns: 1fr;
  }
}
</style>
