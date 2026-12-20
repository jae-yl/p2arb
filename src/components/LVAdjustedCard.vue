<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import ItemTooltip from '@/components/ItemTooltip.vue'
import {
  simulateDiscreteCycle,
  type AdjustedLeg,
  type LVAdjustedOpportunity,
} from '@/utils/lvAdjustedArbitrage'
import {
  computeTransactionGoldFee,
  formatCompactNumber,
  formatGold,
  formatInteger,
  formatRate,
  getItemGoldFee,
} from '@/utils/itemFormatter'

const props = defineProps<{
  entry: LVAdjustedOpportunity
  rank: number
  showLeagueBadge: boolean
  globalBudget: number
}>()

interface LegDraft {
  give: string
  get: string
  dirty: boolean
}

function makeDrafts(legs: [AdjustedLeg, AdjustedLeg, AdjustedLeg]): [LegDraft, LegDraft, LegDraft] {
  return [
    { give: String(legs[0].rounded.give), get: String(legs[0].rounded.get), dirty: false },
    { give: String(legs[1].rounded.give), get: String(legs[1].rounded.get), dirty: false },
    { give: String(legs[2].rounded.give), get: String(legs[2].rounded.get), dirty: false },
  ]
}

const drafts = ref<[LegDraft, LegDraft, LegDraft]>(makeDrafts(props.entry.legs))
const localBudgetInput = ref<string>(String(props.globalBudget))
const budgetDirty = ref(false)

watch(
  () => [props.entry.opportunity.id, props.entry.legs[0].rounded.give, props.entry.legs[0].rounded.get, props.entry.legs[1].rounded.give, props.entry.legs[1].rounded.get, props.entry.legs[2].rounded.give, props.entry.legs[2].rounded.get],
  () => {
    drafts.value = makeDrafts(props.entry.legs)
  },
)

watch(
  () => props.globalBudget,
  (newBudget) => {
    if (!budgetDirty.value) {
      localBudgetInput.value = String(newBudget)
    }
  },
)

function parsePositiveInt(raw: string): number | null {
  const n = Math.floor(Number(raw))
  if (!Number.isFinite(n) || n < 1) return null
  return n
}

const parsedLegs = computed(() =>
  props.entry.legs.map((adjustedLeg, idx) => {
    const draft = drafts.value[idx]!
    const give = parsePositiveInt(draft.give)
    const get = parsePositiveInt(draft.get)
    const valid = give !== null && get !== null
    const effectiveRate = valid ? get / give : null
    const slippagePercent =
      effectiveRate !== null && adjustedLeg.leg.rate > 0
        ? ((effectiveRate - adjustedLeg.leg.rate) / adjustedLeg.leg.rate) * 100
        : null
    const baseGoldFee = getItemGoldFee(adjustedLeg.leg.toItem.id)
    const lotGoldFee = valid ? computeTransactionGoldFee(adjustedLeg.leg.toItem.id, get!) : null

    return {
      adjustedLeg,
      draft,
      give,
      get,
      valid,
      effectiveRate,
      slippagePercent,
      baseGoldFee,
      lotGoldFee,
    }
  }),
)

const isEdited = computed(() => drafts.value.some((d) => d.dirty) || budgetDirty.value)
const allValid = computed(() => parsedLegs.value.every((l) => l.valid))

const activeBudget = computed(() => parsePositiveInt(localBudgetInput.value) ?? props.globalBudget)

const evaluation = computed(() => {
  if (!allValid.value) return null
  const l0 = parsedLegs.value[0]!
  const l1 = parsedLegs.value[1]!
  const l2 = parsedLegs.value[2]!

  const multiplier = l0.effectiveRate! * l1.effectiveRate! * l2.effectiveRate!
  if (!Number.isFinite(multiplier) || multiplier <= 0) return null

  const profitPercent = (multiplier - 1) * 100
  const roundingDragPercent = profitPercent - props.entry.rawProfitPercent

  const sim = simulateDiscreteCycle(activeBudget.value, [
    { give: l0.give!, get: l0.get! },
    { give: l1.give!, get: l1.get! },
    { give: l2.give!, get: l2.get! },
  ])

  const gold1 = computeTransactionGoldFee(props.entry.opportunity.legs[0].toItem.id, sim.receivedB)
  const gold2 = computeTransactionGoldFee(props.entry.opportunity.legs[1].toItem.id, sim.receivedC)
  const gold3 = computeTransactionGoldFee(props.entry.opportunity.legs[2].toItem.id, sim.receivedA)
  const totalGold =
    gold1 !== null && gold2 !== null && gold3 !== null ? gold1 + gold2 + gold3 : null

  return {
    multiplier,
    profitPercent,
    roundingDragPercent,
    survives: profitPercent > 0,
    sim,
    gold1,
    gold2,
    gold3,
    totalGold,
  }
})

function formatRawRatio(rate: number): string {
  if (rate >= 1) return `1 : ${formatRate(rate)}`
  return `${formatRate(1 / rate)} : 1`
}

function formatSignedPercent(value: number): string {
  const sign = value > 0 ? '+' : ''
  if (Math.abs(value) >= 100) return `${sign}${value.toFixed(1)}%`
  return `${sign}${value.toFixed(2)}%`
}

function onLegInput(idx: number, field: 'give' | 'get', value: string) {
  const draft = drafts.value[idx]!
  draft[field] = value
  draft.dirty = true
}

function onBudgetInput(value: string) {
  localBudgetInput.value = value
  budgetDirty.value = true
}

function setMinFeasibleBudget(minUnits: number) {
  localBudgetInput.value = String(minUnits)
  budgetDirty.value = true
}

function resetLocalEdits() {
  drafts.value = makeDrafts(props.entry.legs)
  localBudgetInput.value = String(props.globalBudget)
  budgetDirty.value = false
}
</script>

<template>
  <article
    class="lv-card"
    :class="{
      profitable: evaluation?.survives,
      unprofitable: evaluation && !evaluation.survives,
    }"
  >
    <header class="card-header">
      <div class="route-group">
        <span class="rank-badge mono tabular-nums">#{{ rank }}</span>

        <div class="route-chain">
          <ItemTooltip :item-id="entry.opportunity.legs[0].fromItem.id">
            <span class="route-node anchor">{{ entry.opportunity.legs[0].fromItem.shortName }}</span>
          </ItemTooltip>
          <span class="route-arrow">→</span>
          <ItemTooltip :item-id="entry.opportunity.legs[0].toItem.id">
            <span class="route-node">{{ entry.opportunity.legs[0].toItem.shortName }}</span>
          </ItemTooltip>
          <span class="route-arrow">→</span>
          <ItemTooltip :item-id="entry.opportunity.legs[1].toItem.id">
            <span class="route-node">{{ entry.opportunity.legs[1].toItem.shortName }}</span>
          </ItemTooltip>
          <span class="route-arrow">→</span>
          <ItemTooltip :item-id="entry.opportunity.legs[0].fromItem.id">
            <span class="route-node anchor">{{ entry.opportunity.legs[0].fromItem.shortName }}</span>
          </ItemTooltip>
        </div>

        <span v-if="showLeagueBadge" class="league-pill">{{ entry.opportunity.league }}</span>
        <span class="vol-pill mono tabular-nums">
          Min Vol: {{ formatCompactNumber(entry.opportunity.bottleneckVolume) }}
        </span>
      </div>

      <div class="return-cluster">
        <button v-if="isEdited" type="button" class="reset-btn" @click="resetLocalEdits">
          Reset Sandbox
        </button>

        <div v-if="evaluation" class="return-pills">
          <span class="raw-pill mono tabular-nums" title="Original unrounded decimal return">
            Raw: {{ formatSignedPercent(entry.rawProfitPercent) }}
          </span>
          <span
            class="drag-pill mono tabular-nums"
            :class="{ negative: evaluation.roundingDragPercent < -0.05 }"
            title="Difference caused by whole-number rounding"
          >
            Δ {{ formatSignedPercent(evaluation.roundingDragPercent) }}
          </span>
          <span
            class="adjusted-pill mono tabular-nums"
            :class="evaluation.survives ? 'positive' : 'negative'"
          >
            Rounded: {{ formatSignedPercent(evaluation.profitPercent) }}
          </span>
        </div>
        <span v-else class="adjusted-pill invalid">Enter positive whole numbers</span>
      </div>
    </header>

    <!-- 3 Editable Whole-Number Legs -->
    <div class="legs-grid">
      <div v-for="(item, idx) in parsedLegs" :key="item.adjustedLeg.leg.marketKey + idx" class="leg-box">
        <div class="leg-top">
          <span class="leg-step">Leg {{ idx + 1 }}</span>
          <span class="leg-pair">
            <ItemTooltip :item-id="item.adjustedLeg.leg.fromItem.id">
              {{ item.adjustedLeg.leg.fromItem.name }}
            </ItemTooltip>
            <span> → </span>
            <ItemTooltip :item-id="item.adjustedLeg.leg.toItem.id">
              {{ item.adjustedLeg.leg.toItem.name }}
            </ItemTooltip>
          </span>
        </div>

        <div class="leg-raw mono tabular-nums">
          <span>Raw: {{ formatRawRatio(item.adjustedLeg.leg.rate) }}</span>
          <span
            v-if="item.slippagePercent !== null"
            class="slippage-tag"
            :class="{
              negative: item.slippagePercent < -0.05,
              positive: item.slippagePercent > 0.05,
            }"
          >
            {{ formatSignedPercent(item.slippagePercent) }}
          </span>
        </div>

        <div class="ratio-editor">
          <label class="ratio-field">
            <span class="ratio-label">Give ({{ item.adjustedLeg.leg.fromItem.shortName }})</span>
            <input
              type="number"
              min="1"
              step="1"
              inputmode="numeric"
              class="ratio-input mono tabular-nums"
              :class="{ dirty: item.draft.dirty }"
              :value="item.draft.give"
              @input="onLegInput(idx, 'give', ($event.target as HTMLInputElement).value)"
            />
          </label>

          <span class="ratio-colon">:</span>

          <label class="ratio-field">
            <span class="ratio-label">Get ({{ item.adjustedLeg.leg.toItem.shortName }})</span>
            <input
              type="number"
              min="1"
              step="1"
              inputmode="numeric"
              class="ratio-input mono tabular-nums"
              :class="{ dirty: item.draft.dirty }"
              :value="item.draft.get"
              @input="onLegInput(idx, 'get', ($event.target as HTMLInputElement).value)"
            />
          </label>
        </div>

        <div class="leg-meta mono tabular-nums">
          <span v-if="!item.valid" class="invalid-msg">Enter positive integers</span>
          <template v-else>
            <span class="meta-sides">
              1h: {{ formatCompactNumber(item.adjustedLeg.leg.fromVolume) }} →
              {{ formatCompactNumber(item.adjustedLeg.leg.toVolume) }}
            </span>
            <span class="meta-vol">
              Vol: {{ formatCompactNumber(item.adjustedLeg.leg.minLegVolume) }}
            </span>
          </template>
        </div>

        <div v-if="item.valid && item.baseGoldFee !== null" class="leg-gold mono tabular-nums">
          <span>Gold/lot: <strong>{{ formatGold(item.lotGoldFee ?? 0) }}</strong></span>
          <span class="gold-unit">{{ formatGold(item.baseGoldFee) }}/u</span>
        </div>
      </div>
    </div>

    <!-- Whole-Unit Discrete Budget Simulation -->
    <footer v-if="evaluation" class="sim-footer">
      <div class="budget-control">
        <label class="budget-label">
          <span>Budget ({{ entry.opportunity.startItem.shortName }})</span>
          <input
            type="number"
            min="1"
            step="1"
            inputmode="numeric"
            class="budget-input mono tabular-nums"
            :value="localBudgetInput"
            @input="onBudgetInput(($event.target as HTMLInputElement).value)"
          />
        </label>
      </div>

      <div v-if="evaluation.sim.completedCycle" class="sim-flow">
        <span class="flow-chain mono tabular-nums">
          {{ formatInteger(evaluation.sim.spentA) }} {{ entry.opportunity.legs[0].fromItem.shortName }}
          → {{ formatInteger(evaluation.sim.receivedB) }} {{ entry.opportunity.legs[0].toItem.shortName }}
          → {{ formatInteger(evaluation.sim.receivedC) }} {{ entry.opportunity.legs[1].toItem.shortName }}
          → <strong>{{ formatInteger(evaluation.sim.receivedA) }}</strong>
          {{ entry.opportunity.legs[0].fromItem.shortName }}
        </span>

        <span
          class="sim-outcome mono tabular-nums"
          :class="{
            positive: evaluation.sim.netProfitA > 0,
            negative: evaluation.sim.netProfitA < 0,
          }"
        >
          {{ evaluation.sim.netProfitA > 0 ? '+' : '' }}{{ formatInteger(evaluation.sim.netProfitA) }}
          {{ entry.opportunity.startItem.shortName }}
          ({{ formatSignedPercent(evaluation.sim.discreteReturnPercent) }} realized)
        </span>

        <span
          v-if="evaluation.totalGold !== null"
          class="sim-gold mono tabular-nums"
          :title="`Leg 1: ${formatGold(evaluation.gold1!)} · Leg 2: ${formatGold(evaluation.gold2!)} · Leg 3: ${formatGold(evaluation.gold3!)}`"
        >
          Gold: {{ formatGold(evaluation.totalGold) }}
        </span>

        <span
          v-if="
            evaluation.sim.leftoverA > 0 ||
            evaluation.sim.leftoverB > 0 ||
            evaluation.sim.leftoverC > 0
          "
          class="sim-dust mono tabular-nums"
        >
          Unspent:
          <template v-if="evaluation.sim.leftoverA > 0">
            {{ formatInteger(evaluation.sim.leftoverA) }} {{ entry.opportunity.legs[0].fromItem.shortName }}
          </template>
          <template v-if="evaluation.sim.leftoverB > 0">
            {{ evaluation.sim.leftoverA > 0 ? ' · ' : '' }}{{ formatInteger(evaluation.sim.leftoverB) }}
            {{ entry.opportunity.legs[0].toItem.shortName }}
          </template>
          <template v-if="evaluation.sim.leftoverC > 0">
            {{ evaluation.sim.leftoverA > 0 || evaluation.sim.leftoverB > 0 ? ' · ' : ''
            }}{{ formatInteger(evaluation.sim.leftoverC) }}
            {{ entry.opportunity.legs[1].toItem.shortName }}
          </template>
        </span>
      </div>

      <div v-else class="sim-insufficient">
        <span class="insufficient-text">
          Budget ({{ formatInteger(evaluation.sim.startBudget) }}) is too small for 1 whole cycle —
          needs at least
          <strong class="mono tabular-nums">{{ formatInteger(evaluation.sim.minUnitsToExecute) }}</strong>
          {{ entry.opportunity.startItem.shortName }}.
        </span>
        <button
          type="button"
          class="set-min-btn mono tabular-nums"
          @click="setMinFeasibleBudget(evaluation.sim.minUnitsToExecute)"
        >
          Try {{ formatInteger(evaluation.sim.minUnitsToExecute) }}
        </button>
      </div>
    </footer>
  </article>
</template>

<style scoped>
.lv-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 15px 17px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  transition: border-color 0.15s ease;
}

.lv-card.profitable {
  border-color: rgba(74, 222, 128, 0.28);
}

.lv-card:hover {
  border-color: var(--border-strong);
}

.card-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.route-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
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

.league-pill,
.vol-pill {
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(148, 163, 184, 0.1);
  color: var(--text-secondary);
  font-size: 11px;
}

.return-cluster {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.return-pills {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.raw-pill,
.drag-pill,
.adjusted-pill {
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
}

.raw-pill {
  background: rgba(148, 163, 184, 0.1);
  color: var(--text-secondary);
}

.drag-pill {
  background: rgba(148, 163, 184, 0.08);
  color: var(--text-muted);
}

.drag-pill.negative {
  background: rgba(251, 191, 36, 0.12);
  color: var(--accent-amber);
}

.adjusted-pill.positive {
  background: var(--accent-green-soft);
  color: var(--accent-green);
  font-weight: 700;
}

.adjusted-pill.negative {
  background: var(--accent-red-soft);
  color: var(--accent-red);
  font-weight: 700;
}

.adjusted-pill.invalid {
  background: rgba(148, 163, 184, 0.14);
  color: var(--text-muted);
}

.reset-btn {
  padding: 3px 9px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-strong);
  background: transparent;
  color: var(--accent-gold);
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
}

.reset-btn:hover {
  background: var(--accent-gold-soft);
}

.legs-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}

.leg-box {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 10px 12px;
  border-radius: var(--radius-md);
  background: var(--bg-surface-elevated);
  border: 1px solid var(--border-subtle);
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
  color: var(--accent-gold);
}

.leg-pair {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.leg-raw {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 11px;
  color: var(--text-muted);
}

.slippage-tag {
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(148, 163, 184, 0.12);
  color: var(--text-secondary);
  font-size: 10.5px;
  font-weight: 600;
}

.slippage-tag.negative {
  background: var(--accent-red-soft);
  color: var(--accent-red);
}

.slippage-tag.positive {
  background: var(--accent-green-soft);
  color: var(--accent-green);
}

.ratio-editor {
  display: flex;
  align-items: flex-end;
  gap: 6px;
}

.ratio-field {
  flex: 1 1 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.ratio-label {
  font-size: 10px;
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ratio-input {
  width: 100%;
  padding: 5px 8px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface);
  color: var(--text-primary);
  font-size: 13px;
  font-weight: 600;
  outline: none;
}

.ratio-input:focus {
  border-color: var(--border-strong);
}

.ratio-input.dirty {
  border-color: var(--accent-cyan);
  background: rgba(88, 185, 230, 0.08);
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
  gap: 8px;
  padding-top: 4px;
  border-top: 1px solid rgba(148, 163, 184, 0.08);
  font-size: 11px;
  color: var(--text-muted);
}

.meta-sides {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.meta-vol {
  color: var(--text-secondary);
  font-weight: 600;
  white-space: nowrap;
}

.invalid-msg {
  color: var(--accent-red);
}

.leg-gold {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 11px;
  color: var(--accent-gold);
}

.gold-unit {
  color: var(--text-muted);
}

.sim-gold {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--accent-gold-soft);
  color: var(--accent-gold);
  font-weight: 700;
}

.sim-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 9px 12px;
  border-radius: var(--radius-md);
  background: rgba(148, 163, 184, 0.06);
  border: 1px solid var(--border-subtle);
  font-size: 12px;
}

.budget-control {
  display: flex;
  align-items: center;
}

.budget-label {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: var(--text-secondary);
  font-weight: 600;
}

.budget-input {
  width: 78px;
  padding: 4px 7px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface-elevated);
  color: var(--text-primary);
  font-size: 12.5px;
  font-weight: 600;
  outline: none;
}

.budget-input:focus {
  border-color: var(--border-strong);
}

.sim-flow {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  flex: 1 1 auto;
  justify-content: flex-end;
}

.flow-chain {
  color: var(--text-secondary);
}

.flow-chain strong {
  color: var(--text-primary);
}

.sim-outcome {
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(148, 163, 184, 0.14);
  color: var(--text-primary);
  font-weight: 700;
}

.sim-outcome.positive {
  background: var(--accent-green-soft);
  color: var(--accent-green);
}

.sim-outcome.negative {
  background: var(--accent-red-soft);
  color: var(--accent-red);
}

.sim-dust {
  font-size: 11px;
  color: var(--text-muted);
}

.sim-insufficient {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  flex: 1 1 auto;
  justify-content: flex-end;
}

.insufficient-text {
  color: var(--accent-amber);
}

.set-min-btn {
  padding: 3px 9px;
  border-radius: var(--radius-sm);
  border: 1px solid rgba(251, 191, 36, 0.4);
  background: rgba(251, 191, 36, 0.12);
  color: var(--accent-amber);
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
}

.set-min-btn:hover {
  background: rgba(251, 191, 36, 0.22);
}

@media (max-width: 900px) {
  .legs-grid {
    grid-template-columns: 1fr;
  }

  .sim-flow,
  .sim-insufficient {
    justify-content: flex-start;
  }
}
</style>
