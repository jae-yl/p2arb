<script setup lang="ts">
import { computed, ref } from 'vue'
import type { TrackedCurrencyKey } from '@/services/priceHistory'
import type { CurrencyValueAnalysis } from '@/utils/currencyValueAnalyzer'

const props = defineProps<{
  analyses: CurrencyValueAnalysis[]
  timestamps: number[]
}>()

const VIEW_WIDTH = 920
const VIEW_HEIGHT = 270
const PAD_LEFT = 54
const PAD_RIGHT = 18
const PAD_TOP = 18
const PAD_BOTTOM = 28
const PLOT_WIDTH = VIEW_WIDTH - PAD_LEFT - PAD_RIGHT
const PLOT_HEIGHT = VIEW_HEIGHT - PAD_TOP - PAD_BOTTOM

const hoveredTsIndex = ref<number | null>(null)
const focusedKey = ref<TrackedCurrencyKey | null>(null)

const hasEnoughPoints = computed(() => props.timestamps.length >= 2)

const xBounds = computed(() => {
  const ts = props.timestamps
  if (ts.length === 0) return { min: 0, max: 1 }
  return { min: ts[0]!, max: ts[ts.length - 1]! }
})

const yBounds = computed(() => {
  let min = 100
  let max = 100
  for (const a of props.analyses) {
    for (const pt of a.series) {
      if (pt.index < min) min = pt.index
      if (pt.index > max) max = pt.index
    }
  }
  const span = Math.max(4, max - min)
  const pad = span * 0.14
  return {
    min: min - pad,
    max: max + pad,
  }
})

function mapX(timestamp: number): number {
  const { min, max } = xBounds.value
  const span = max - min
  if (span <= 0) return PAD_LEFT + PLOT_WIDTH / 2
  return PAD_LEFT + ((timestamp - min) / span) * PLOT_WIDTH
}

function mapY(indexVal: number): number {
  const { min, max } = yBounds.value
  const span = max - min || 1
  return PAD_TOP + PLOT_HEIGHT - ((indexVal - min) / span) * PLOT_HEIGHT
}

const baselineY = computed(() => mapY(100))

const yTicks = computed(() => {
  const { min, max } = yBounds.value
  const mid = (min + max) / 2
  return [max, mid, min]
})

const chartSeries = computed(() =>
  props.analyses.map((a) => {
    const coords = a.series.map((pt) => ({
      timestamp: pt.timestamp,
      index: pt.index,
      x: mapX(pt.timestamp),
      y: mapY(pt.index),
    }))

    const path =
      coords.length >= 2
        ? coords
            .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
            .join(' ')
        : ''

    const byTs = new Map<number, { x: number; y: number; index: number }>()
    for (const c of coords) byTs.set(c.timestamp, { x: c.x, y: c.y, index: c.index })

    return {
      key: a.meta.key,
      shortName: a.meta.shortName,
      color: a.fundamental.color,
      latestChange: a.windowChangePercent,
      path,
      coords,
      byTs,
    }
  }),
)

const hoveredTimestamp = computed<number | null>(() => {
  if (hoveredTsIndex.value === null) return null
  return props.timestamps[hoveredTsIndex.value] ?? null
})

const hoveredX = computed<number | null>(() =>
  hoveredTimestamp.value !== null ? mapX(hoveredTimestamp.value) : null,
)

const hoveredReadout = computed(() => {
  const ts = hoveredTimestamp.value
  if (ts === null) return []
  return chartSeries.value
    .map((s) => {
      const pt = s.byTs.get(ts)
      return {
        key: s.key,
        shortName: s.shortName,
        color: s.color,
        index: pt?.index ?? null,
        delta: pt ? pt.index - 100 : null,
      }
    })
    .filter((item) => item.index !== null)
    .sort((a, b) => (b.index ?? 0) - (a.index ?? 0))
})

function formatAxisDate(unixSeconds: number): string {
  const d = new Date(unixSeconds * 1000)
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function formatTooltipTime(unixSeconds: number): string {
  const d = new Date(unixSeconds * 1000)
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function formatDelta(val: number | null): string {
  if (val === null) return '—'
  const sign = val > 0 ? '+' : ''
  return `${sign}${val.toFixed(1)}%`
}

function toggleFocus(key: TrackedCurrencyKey) {
  focusedKey.value = focusedKey.value === key ? null : key
}

function onPointerMove(event: MouseEvent) {
  const tsList = props.timestamps
  if (tsList.length === 0) return

  const svg = event.currentTarget as SVGSVGElement
  const rect = svg.getBoundingClientRect()
  if (rect.width <= 0) return

  const svgX = ((event.clientX - rect.left) / rect.width) * VIEW_WIDTH
  let nearestIdx = 0
  let nearestDist = Infinity
  for (let i = 0; i < tsList.length; i++) {
    const dist = Math.abs(mapX(tsList[i]!) - svgX)
    if (dist < nearestDist) {
      nearestDist = dist
      nearestIdx = i
    }
  }
  hoveredTsIndex.value = nearestIdx
}

function onPointerLeave() {
  hoveredTsIndex.value = null
}
</script>

<template>
  <section class="compare-card" aria-label="Relative currency purchasing power comparison chart">
    <header class="compare-header">
      <div>
        <h3 class="compare-title">Relative Purchasing Power Index (Base 100)</h3>
        <p class="compare-sub">
          Tracks each currency's value against the 6-currency geometric basket. Rising lines gain
          buying power; falling lines lose buying power.
        </p>
      </div>

      <div class="legend-row">
        <button
          v-for="s in chartSeries"
          :key="s.key"
          type="button"
          class="legend-pill"
          :class="{
            active: focusedKey === s.key,
            dimmed: focusedKey !== null && focusedKey !== s.key,
          }"
          @click="toggleFocus(s.key)"
        >
          <span class="legend-dot" :style="{ backgroundColor: s.color }" />
          <span class="legend-name">{{ s.shortName }}</span>
          <span class="legend-delta mono tabular-nums">{{ formatDelta(s.latestChange) }}</span>
        </button>
      </div>
    </header>

    <div class="hover-strip">
      <template v-if="hoveredTimestamp !== null && hoveredReadout.length > 0">
        <span class="hover-time mono tabular-nums">{{ formatTooltipTime(hoveredTimestamp) }}</span>
        <div class="hover-values">
          <span
            v-for="item in hoveredReadout"
            :key="item.key"
            class="hover-chip mono tabular-nums"
          >
            <span class="legend-dot" :style="{ backgroundColor: item.color }" />
            {{ item.shortName }}:
            <strong>{{ formatDelta(item.delta) }}</strong>
          </span>
        </div>
      </template>
      <span v-else class="hover-hint">
        Hover across the chart to compare all 6 currencies at any hour · Click a currency pill to
        highlight its line
      </span>
    </div>

    <div v-if="!hasEnoughPoints" class="empty-state">
      Waiting for at least 2 hourly D1 snapshots to plot relative value trends.
    </div>

    <svg
      v-else
      class="compare-svg"
      :viewBox="`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`"
      role="img"
      aria-label="Multi-currency relative purchasing power chart"
      @mousemove="onPointerMove"
      @mouseleave="onPointerLeave"
    >
      <!-- Gridlines & Y labels -->
      <template v-for="(tick, idx) in yTicks" :key="idx">
        <line
          :x1="PAD_LEFT"
          :y1="mapY(tick)"
          :x2="VIEW_WIDTH - PAD_RIGHT"
          :y2="mapY(tick)"
          class="grid-line"
        />
        <text :x="PAD_LEFT - 8" :y="mapY(tick) + 4" class="axis-label" text-anchor="end">
          {{ tick.toFixed(1) }}
        </text>
      </template>

      <!-- Base 100 equilibrium line -->
      <line
        :x1="PAD_LEFT"
        :y1="baselineY"
        :x2="VIEW_WIDTH - PAD_RIGHT"
        :y2="baselineY"
        class="baseline-line"
      />
      <text :x="VIEW_WIDTH - PAD_RIGHT - 2" :y="baselineY - 5" class="baseline-label" text-anchor="end">
        Base 100
      </text>

      <!-- Currency lines -->
      <path
        v-for="s in chartSeries"
        :key="s.key"
        :d="s.path"
        fill="none"
        :stroke="s.color"
        :stroke-width="focusedKey === s.key ? 3 : 2"
        :stroke-opacity="focusedKey === null || focusedKey === s.key ? 0.95 : 0.2"
        stroke-linecap="round"
        stroke-linejoin="round"
        class="series-path"
      />

      <!-- Hover vertical line & dots -->
      <template v-if="hoveredX !== null && hoveredTimestamp !== null">
        <line
          :x1="hoveredX"
          :y1="PAD_TOP"
          :x2="hoveredX"
          :y2="PAD_TOP + PLOT_HEIGHT"
          class="hover-line"
        />
        <template v-for="s in chartSeries" :key="`dot-${s.key}`">
          <circle
            v-if="s.byTs.has(hoveredTimestamp)"
            :cx="s.byTs.get(hoveredTimestamp)!.x"
            :cy="s.byTs.get(hoveredTimestamp)!.y"
            :r="focusedKey === s.key ? 5 : 3.8"
            :fill="s.color"
            :fill-opacity="focusedKey === null || focusedKey === s.key ? 1 : 0.25"
            stroke="#121620"
            stroke-width="1.5"
          />
        </template>
      </template>

      <!-- X-axis dates -->
      <text :x="PAD_LEFT" :y="VIEW_HEIGHT - 7" class="axis-label" text-anchor="start">
        {{ formatAxisDate(xBounds.min) }}
      </text>
      <text
        :x="PAD_LEFT + PLOT_WIDTH / 2"
        :y="VIEW_HEIGHT - 7"
        class="axis-label"
        text-anchor="middle"
      >
        {{ formatAxisDate(Math.floor((xBounds.min + xBounds.max) / 2)) }}
      </text>
      <text :x="VIEW_WIDTH - PAD_RIGHT" :y="VIEW_HEIGHT - 7" class="axis-label" text-anchor="end">
        {{ formatAxisDate(xBounds.max) }}
      </text>
    </svg>
  </section>
</template>

<style scoped>
.compare-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px 18px 14px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
}

.compare-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.compare-title {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
  color: var(--text-primary);
}

.compare-sub {
  margin: 3px 0 0;
  font-size: 12px;
  color: var(--text-secondary);
}

.legend-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.legend-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 9px;
  border-radius: 999px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface-elevated);
  color: var(--text-primary);
  font-size: 11.5px;
  cursor: pointer;
  transition: opacity 0.15s ease, border-color 0.15s ease;
}

.legend-pill:hover,
.legend-pill.active {
  border-color: var(--border-strong);
}

.legend-pill.dimmed {
  opacity: 0.42;
}

.legend-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  flex-shrink: 0;
}

.legend-name {
  font-weight: 600;
}

.legend-delta {
  color: var(--text-secondary);
  font-size: 11px;
}

.hover-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 28px;
  padding: 5px 10px;
  border-radius: var(--radius-sm);
  background: rgba(148, 163, 184, 0.06);
  font-size: 11.5px;
}

.hover-time {
  color: var(--accent-gold);
  font-weight: 600;
}

.hover-values {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.hover-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--text-secondary);
}

.hover-chip strong {
  color: var(--text-primary);
}

.hover-hint {
  color: var(--text-muted);
}

.empty-state {
  height: 160px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px dashed var(--border-subtle);
  border-radius: var(--radius-md);
  color: var(--text-muted);
  font-size: 13px;
}

.compare-svg {
  width: 100%;
  height: auto;
  display: block;
  cursor: crosshair;
  user-select: none;
}

.grid-line {
  stroke: rgba(148, 163, 184, 0.12);
  stroke-width: 1;
}

.baseline-line {
  stroke: rgba(148, 163, 184, 0.42);
  stroke-width: 1;
  stroke-dasharray: 4 4;
}

.baseline-label {
  fill: #9aa7bd;
  font-family: var(--font-mono);
  font-size: 10px;
}

.series-path {
  transition: stroke-opacity 0.15s ease, stroke-width 0.15s ease;
}

.hover-line {
  stroke: rgba(217, 174, 91, 0.5);
  stroke-width: 1;
  stroke-dasharray: 3 3;
}

.axis-label {
  fill: #68758d;
  font-family: var(--font-mono);
  font-size: 10.5px;
}
</style>
