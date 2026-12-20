<script setup lang="ts">
import { computed, ref } from 'vue'
import ItemTooltip from '@/components/ItemTooltip.vue'
import type { PriceHistoryRow, TrackedCurrencyMeta } from '@/services/priceHistory'
import { formatCompactNumber, formatRate } from '@/utils/itemFormatter'

const props = defineProps<{
  fromCurrency: TrackedCurrencyMeta
  toCurrency: TrackedCurrencyMeta
  points: PriceHistoryRow[]
}>()

const VIEW_WIDTH = 420
const VIEW_HEIGHT = 152
const PAD_LEFT = 52
const PAD_RIGHT = 12
const PAD_TOP = 14
const PAD_BOTTOM = 24
const PLOT_WIDTH = VIEW_WIDTH - PAD_LEFT - PAD_RIGHT
const PLOT_HEIGHT = VIEW_HEIGHT - PAD_TOP - PAD_BOTTOM

const hoveredIndex = ref<number | null>(null)

const validPoints = computed(() =>
  props.points.filter(
    (p): p is PriceHistoryRow & { avg_rate: number } =>
      typeof p.avg_rate === 'number' && Number.isFinite(p.avg_rate) && p.avg_rate > 0,
  ),
)

const rawAverageRate = computed<number | null>(() => {
  const pts = validPoints.value
  if (pts.length === 0) return null
  const sum = pts.reduce((acc, p) => acc + p.avg_rate, 0)
  return sum / pts.length
})

/**
 * When the forward rate is < 1 (e.g. 0.002 Divine per Exalted), invert it to show the
 * human-readable count of `fromCurrency` needed for 1 `toCurrency` (e.g. 500 Exalted),
 * while keeping the small decimal in parentheses.
 */
const isInvertedDisplay = computed(() => rawAverageRate.value !== null && rawAverageRate.value < 1)

const displayUnit = computed(() =>
  isInvertedDisplay.value ? props.fromCurrency.shortName : props.toCurrency.shortName,
)

const displayPoints = computed(() =>
  validPoints.value.map((p) => ({
    ...p,
    displayRate: isInvertedDisplay.value ? 1 / p.avg_rate : p.avg_rate,
  })),
)

const averageRate = computed<number | null>(() => {
  const pts = displayPoints.value
  if (pts.length === 0) return null
  const sum = pts.reduce((acc, p) => acc + p.displayRate, 0)
  return sum / pts.length
})

const latestPoint = computed(() => {
  const pts = displayPoints.value
  return pts.length > 0 ? pts[pts.length - 1] : null
})

const deltaVsAvgPercent = computed<number | null>(() => {
  if (averageRate.value === null || !latestPoint.value) return null
  return ((latestPoint.value.displayRate - averageRate.value) / averageRate.value) * 100
})

const yBounds = computed(() => {
  const pts = displayPoints.value
  if (pts.length === 0) return { min: 0, max: 1 }

  let min = Infinity
  let max = -Infinity
  for (const p of pts) {
    if (p.displayRate < min) min = p.displayRate
    if (p.displayRate > max) max = p.displayRate
  }

  if (min === max) {
    const pad = min * 0.08 || 0.1
    return { min: Math.max(0, min - pad), max: max + pad }
  }

  const span = max - min
  const pad = span * 0.12
  return {
    min: Math.max(0, min - pad),
    max: max + pad,
  }
})

const xBounds = computed(() => {
  const pts = displayPoints.value
  if (pts.length === 0) return { min: 0, max: 1 }
  return {
    min: pts[0]!.timestamp,
    max: pts[pts.length - 1]!.timestamp,
  }
})

const plottedPoints = computed(() => {
  const pts = displayPoints.value
  if (pts.length === 0) return []

  const { min: minX, max: maxX } = xBounds.value
  const { min: minY, max: maxY } = yBounds.value
  const xSpan = maxX - minX
  const ySpan = maxY - minY || 1

  return pts.map((p, idx) => {
    const x =
      pts.length === 1 || xSpan === 0
        ? PAD_LEFT + PLOT_WIDTH / 2
        : PAD_LEFT + ((p.timestamp - minX) / xSpan) * PLOT_WIDTH
    const y = PAD_TOP + PLOT_HEIGHT - ((p.displayRate - minY) / ySpan) * PLOT_HEIGHT
    return { x, y, point: p, idx }
  })
})

const linePath = computed(() => {
  const pts = plottedPoints.value
  if (pts.length < 2) return ''
  return pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
})

const areaPath = computed(() => {
  const pts = plottedPoints.value
  if (pts.length < 2) return ''
  const baseline = (PAD_TOP + PLOT_HEIGHT).toFixed(1)
  const first = pts[0]!
  const last = pts[pts.length - 1]!
  return `${linePath.value} L ${last.x.toFixed(1)} ${baseline} L ${first.x.toFixed(1)} ${baseline} Z`
})

const averageLineY = computed<number | null>(() => {
  if (averageRate.value === null) return null
  const { min, max } = yBounds.value
  const span = max - min || 1
  return PAD_TOP + PLOT_HEIGHT - ((averageRate.value - min) / span) * PLOT_HEIGHT
})

const gradientId = computed(() => `hist-grad-${props.fromCurrency.key}-${props.toCurrency.key}`)

const activePoint = computed(() => {
  if (hoveredIndex.value === null) return null
  return plottedPoints.value[hoveredIndex.value] ?? null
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

function onPointerMove(event: MouseEvent) {
  const pts = plottedPoints.value
  if (pts.length === 0) return

  const svg = event.currentTarget as SVGSVGElement
  const rect = svg.getBoundingClientRect()
  if (rect.width <= 0) return

  const svgX = ((event.clientX - rect.left) / rect.width) * VIEW_WIDTH
  let nearestIdx = 0
  let nearestDist = Infinity
  for (let i = 0; i < pts.length; i++) {
    const dist = Math.abs(pts[i]!.x - svgX)
    if (dist < nearestDist) {
      nearestDist = dist
      nearestIdx = i
    }
  }
  hoveredIndex.value = nearestIdx
}

function onPointerLeave() {
  hoveredIndex.value = null
}
</script>

<template>
  <article class="chart-card">
    <header class="chart-header">
      <div class="pair-heading">
        <h3 class="pair-title">
          <ItemTooltip :item-id="fromCurrency.metadataId">{{ fromCurrency.name }}</ItemTooltip>
          <span class="pair-arrow">→</span>
          <ItemTooltip :item-id="toCurrency.metadataId">{{ toCurrency.name }}</ItemTooltip>
        </h3>
        <span class="pair-sub">
          <template v-if="isInvertedDisplay">
            {{ fromCurrency.shortName }} needed for 1 {{ toCurrency.shortName }}
          </template>
          <template v-else>
            1 {{ fromCurrency.shortName }} in {{ toCurrency.shortName }}
          </template>
        </span>
      </div>

      <div class="avg-block">
        <span class="avg-label">7d Average</span>
        <span v-if="averageRate !== null" class="avg-value mono tabular-nums">
          {{ formatRate(averageRate) }}
          <span class="avg-unit">{{ displayUnit }}</span>
          <span v-if="isInvertedDisplay && rawAverageRate !== null" class="raw-decimal">
            ({{ formatRate(rawAverageRate) }})
          </span>
        </span>
        <span v-else class="avg-value muted mono">—</span>
      </div>
    </header>

    <div class="meta-strip">
      <template v-if="activePoint">
        <span class="meta-item highlight mono tabular-nums">
          {{ formatTooltipTime(activePoint.point.timestamp) }} ·
          <strong>{{ formatRate(activePoint.point.displayRate) }}</strong>
          {{ displayUnit }}
          <span v-if="isInvertedDisplay" class="raw-decimal">
            ({{ formatRate(activePoint.point.avg_rate) }})
          </span>
        </span>
        <span class="meta-item muted mono tabular-nums">
          Vol: {{ formatCompactNumber(activePoint.point.from_volume) }}
        </span>
      </template>

      <template v-else-if="latestPoint">
        <span class="meta-item mono tabular-nums">
          Latest: <strong>{{ formatRate(latestPoint.displayRate) }}</strong>
          <span v-if="isInvertedDisplay" class="raw-decimal">
            ({{ formatRate(latestPoint.avg_rate) }})
          </span>
          <span
            v-if="deltaVsAvgPercent !== null"
            class="delta-pill"
            :class="{
              positive: deltaVsAvgPercent > 0.5,
              negative: deltaVsAvgPercent < -0.5,
            }"
          >
            {{ deltaVsAvgPercent >= 0 ? '+' : '' }}{{ deltaVsAvgPercent.toFixed(1) }}% vs avg
          </span>
        </span>
        <span class="meta-item muted mono tabular-nums">
          {{ validPoints.length }} hr{{ validPoints.length === 1 ? '' : 's' }}
        </span>
      </template>

      <template v-else>
        <span class="meta-item muted">No hourly data recorded yet</span>
      </template>
    </div>

    <div v-if="validPoints.length === 0" class="empty-chart">
      <span>Waiting for hourly snapshots in the past 7 days</span>
    </div>

    <svg
      v-else
      class="chart-svg"
      :viewBox="`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`"
      role="img"
      :aria-label="`${fromCurrency.name} to ${toCurrency.name} 7-day exchange rate chart`"
      @mousemove="onPointerMove"
      @mouseleave="onPointerLeave"
    >
      <defs>
        <linearGradient :id="gradientId" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#d9ae5b" stop-opacity="0.28" />
          <stop offset="100%" stop-color="#d9ae5b" stop-opacity="0.01" />
        </linearGradient>
      </defs>

      <!-- Horizontal gridlines -->
      <line
        :x1="PAD_LEFT"
        :y1="PAD_TOP"
        :x2="VIEW_WIDTH - PAD_RIGHT"
        :y2="PAD_TOP"
        class="grid-line"
      />
      <line
        :x1="PAD_LEFT"
        :y1="PAD_TOP + PLOT_HEIGHT / 2"
        :x2="VIEW_WIDTH - PAD_RIGHT"
        :y2="PAD_TOP + PLOT_HEIGHT / 2"
        class="grid-line"
      />
      <line
        :x1="PAD_LEFT"
        :y1="PAD_TOP + PLOT_HEIGHT"
        :x2="VIEW_WIDTH - PAD_RIGHT"
        :y2="PAD_TOP + PLOT_HEIGHT"
        class="grid-line"
      />

      <!-- Y-axis labels -->
      <text :x="PAD_LEFT - 6" :y="PAD_TOP + 4" class="axis-label" text-anchor="end">
        {{ formatRate(yBounds.max) }}
      </text>
      <text
        :x="PAD_LEFT - 6"
        :y="PAD_TOP + PLOT_HEIGHT / 2 + 4"
        class="axis-label"
        text-anchor="end"
      >
        {{ formatRate((yBounds.min + yBounds.max) / 2) }}
      </text>
      <text :x="PAD_LEFT - 6" :y="PAD_TOP + PLOT_HEIGHT + 3" class="axis-label" text-anchor="end">
        {{ formatRate(yBounds.min) }}
      </text>

      <!-- 7d average reference line -->
      <line
        v-if="averageLineY !== null"
        :x1="PAD_LEFT"
        :y1="averageLineY"
        :x2="VIEW_WIDTH - PAD_RIGHT"
        :y2="averageLineY"
        class="avg-line"
      />

      <!-- Area & Line -->
      <path v-if="areaPath" :d="areaPath" :fill="`url(#${gradientId})`" />
      <path v-if="linePath" :d="linePath" class="rate-line" />

      <!-- Single-point dot -->
      <circle
        v-if="plottedPoints.length === 1"
        :cx="plottedPoints[0]!.x"
        :cy="plottedPoints[0]!.y"
        r="4"
        class="point-dot"
      />

      <!-- Hover crosshair & dot -->
      <template v-if="activePoint">
        <line
          :x1="activePoint.x"
          :y1="PAD_TOP"
          :x2="activePoint.x"
          :y2="PAD_TOP + PLOT_HEIGHT"
          class="hover-line"
        />
        <circle :cx="activePoint.x" :cy="activePoint.y" r="4.5" class="point-dot" />
      </template>

      <!-- X-axis date labels -->
      <text :x="PAD_LEFT" :y="VIEW_HEIGHT - 6" class="axis-label" text-anchor="start">
        {{ formatAxisDate(xBounds.min) }}
      </text>
      <text
        v-if="xBounds.max !== xBounds.min"
        :x="VIEW_WIDTH - PAD_RIGHT"
        :y="VIEW_HEIGHT - 6"
        class="axis-label"
        text-anchor="end"
      >
        {{ formatAxisDate(xBounds.max) }}
      </text>
    </svg>
  </article>
</template>

<style scoped>
.chart-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px 16px 12px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  transition: border-color 0.15s ease;
}

.chart-card:hover {
  border-color: var(--border-strong);
}

.chart-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.pair-heading {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.pair-title {
  margin: 0;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 15px;
  font-weight: 700;
  color: var(--text-primary);
}

.pair-arrow {
  color: var(--accent-gold);
  font-weight: 600;
}

.pair-sub {
  font-size: 11.5px;
  color: var(--text-muted);
}

.avg-block {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 1px;
  text-align: right;
}

.avg-label {
  font-size: 10.5px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--text-muted);
}

.avg-value {
  font-size: 15px;
  font-weight: 700;
  color: var(--accent-gold);
}

.avg-value.muted {
  color: var(--text-muted);
}

.avg-unit {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-secondary);
}

.raw-decimal {
  margin-left: 3px;
  font-size: 10.5px;
  font-weight: 400;
  color: var(--text-muted);
}

.meta-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 20px;
  padding: 3px 8px;
  border-radius: var(--radius-sm);
  background: rgba(148, 163, 184, 0.06);
  font-size: 11.5px;
}

.meta-item {
  color: var(--text-secondary);
}

.meta-item.highlight {
  color: var(--text-primary);
}

.meta-item.muted {
  color: var(--text-muted);
}

.delta-pill {
  margin-left: 6px;
  padding: 1px 5px;
  border-radius: 999px;
  background: rgba(148, 163, 184, 0.14);
  color: var(--text-secondary);
  font-size: 10.5px;
  font-weight: 600;
}

.delta-pill.positive {
  background: var(--accent-green-soft);
  color: var(--accent-green);
}

.delta-pill.negative {
  background: var(--accent-red-soft);
  color: var(--accent-red);
}

.empty-chart {
  height: 132px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px dashed var(--border-subtle);
  border-radius: var(--radius-md);
  color: var(--text-muted);
  font-size: 12px;
}

.chart-svg {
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

.avg-line {
  stroke: rgba(217, 174, 91, 0.55);
  stroke-width: 1;
  stroke-dasharray: 4 4;
}

.rate-line {
  fill: none;
  stroke: var(--accent-gold);
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.hover-line {
  stroke: rgba(88, 185, 230, 0.55);
  stroke-width: 1;
  stroke-dasharray: 2 2;
}

.point-dot {
  fill: var(--accent-cyan);
  stroke: var(--bg-surface);
  stroke-width: 2;
}

.axis-label {
  fill: #68758d;
  font-family: var(--font-mono);
  font-size: 10px;
}
</style>
