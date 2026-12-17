<script setup lang="ts">
import { ref } from 'vue'
import ItemTooltip from '@/components/ItemTooltip.vue'
import type { EnrichedMarket, SortDirection, SortField } from '@/types/markets'
import { formatCompactNumber, formatInteger, formatRate } from '@/utils/itemFormatter'

const props = defineProps<{
  markets: EnrichedMarket[]
  totalFiltered: number
  showLeagueBadge: boolean
  sortField: SortField
  sortDirection: SortDirection
  currentPage: number
  totalPages: number
  pageSize: number
  isLoading: boolean
}>()

const emit = defineEmits<{
  sort: [field: SortField]
  'update:currentPage': [page: number]
  'update:pageSize': [size: number]
  'clear-override': [league: string, marketId: string]
}>()

const expandedId = ref<string | null>(null)
const copiedId = ref<string | null>(null)

function rowKey(market: EnrichedMarket): string {
  return `${market.league}::${market.marketId}`
}

function toggleExpand(market: EnrichedMarket) {
  const key = rowKey(market)
  expandedId.value = expandedId.value === key ? null : key
}

async function copyMarketJson(market: EnrichedMarket) {
  const key = rowKey(market)
  try {
    await navigator.clipboard.writeText(JSON.stringify(market.raw, null, 2))
    copiedId.value = key
    window.setTimeout(() => {
      if (copiedId.value === key) copiedId.value = null
    }, 1800)
  } catch {
    // Clipboard unavailable
  }
}

function sortIndicator(field: SortField): string {
  if (props.sortField !== field) return '↕'
  return props.sortDirection === 'asc' ? '↑' : '↓'
}

function rangeStart(): number {
  if (props.totalFiltered === 0) return 0
  return (props.currentPage - 1) * props.pageSize + 1
}

function rangeEnd(): number {
  return Math.min(props.currentPage * props.pageSize, props.totalFiltered)
}
</script>

<template>
  <section class="table-card" aria-label="Currency exchange markets">
    <div class="table-scroll">
      <table class="markets-table">
        <thead>
          <tr>
            <th class="col-pair">
              <button type="button" class="sort-btn" @click="emit('sort', 'pair')">
                <span>Market Pair</span>
                <span class="sort-arrow" :class="{ active: sortField === 'pair' }">
                  {{ sortIndicator('pair') }}
                </span>
              </button>
            </th>
            <th class="col-rate numeric">
              <button type="button" class="sort-btn align-right" @click="emit('sort', 'avgRate')">
                <span>Avg Rate (1h)</span>
                <span class="sort-arrow" :class="{ active: sortField === 'avgRate' }">
                  {{ sortIndicator('avgRate') }}
                </span>
              </button>
            </th>
            <th class="col-ratios numeric">Ratio Range (Low – High)</th>
            <th class="col-volume numeric">
              <button type="button" class="sort-btn align-right" @click="emit('sort', 'volume')">
                <span>Volume Traded (1h)</span>
                <span class="sort-arrow" :class="{ active: sortField === 'volume' }">
                  {{ sortIndicator('volume') }}
                </span>
              </button>
            </th>
            <th class="col-stock numeric">
              <button type="button" class="sort-btn align-right" @click="emit('sort', 'stock')">
                <span>Stock Range</span>
                <span class="sort-arrow" :class="{ active: sortField === 'stock' }">
                  {{ sortIndicator('stock') }}
                </span>
              </button>
            </th>
          </tr>
        </thead>

        <tbody v-if="isLoading && markets.length === 0">
          <tr v-for="n in 10" :key="n" class="skeleton-row">
            <td colspan="5">
              <div class="skeleton-bar" />
            </td>
          </tr>
        </tbody>

        <tbody v-else-if="markets.length === 0">
          <tr>
            <td colspan="5" class="empty-state">
              <p class="empty-title">No matching markets found</p>
              <p class="empty-desc">
                Try clearing your search query, switching leagues, or unchecking active-only mode.
              </p>
            </td>
          </tr>
        </tbody>

        <tbody v-else>
          <template v-for="market in markets" :key="rowKey(market)">
            <tr
              class="market-row"
              :class="{
                expanded: expandedId === rowKey(market),
                inactive: !market.hasTrades,
              }"
              @click="toggleExpand(market)"
            >
              <!-- Pair -->
              <td class="col-pair">
                <div class="pair-cell">
                  <div class="pair-names">
                    <ItemTooltip class="item-name base-name" :item-id="market.baseItem.id">
                      {{ market.baseItem.name }}
                    </ItemTooltip>
                    <span class="pair-arrow" aria-hidden="true">⇄</span>
                    <ItemTooltip class="item-name quote-name" :item-id="market.quoteItem.id">
                      {{ market.quoteItem.name }}
                    </ItemTooltip>
                  </div>
                  <div class="pair-tags">
                    <span v-if="showLeagueBadge" class="tag league-tag">{{ market.league }}</span>
                    <span class="tag category-tag">{{ market.baseItem.category }}</span>
                    <span
                      v-if="market.quoteItem.category !== market.baseItem.category"
                      class="tag category-tag"
                    >
                      {{ market.quoteItem.category }}
                    </span>
                  </div>
                </div>
              </td>

              <!-- Avg Rate -->
              <td class="col-rate numeric">
                <div v-if="market.avgQuotePerBase !== null" class="rate-cell">
                  <div class="rate-top-row">
                    <span v-if="market.isLiveOverride" class="live-pill">LIVE</span>
                    <span
                      class="rate-primary mono tabular-nums"
                      :class="{ 'rate-live': market.isLiveOverride }"
                    >
                      1 : {{ formatRate(market.avgQuotePerBase) }}
                    </span>
                  </div>
                  <span v-if="market.isLiveOverride && market.originalAvgQuotePerBase !== null" class="rate-sub">
                    1h avg was 1 : {{ formatRate(market.originalAvgQuotePerBase) }}
                  </span>
                  <span v-else class="rate-sub">
                    {{ market.quoteItem.shortName }} / {{ market.baseItem.shortName }}
                  </span>
                </div>
                <span v-else class="muted-badge">No trades</span>
              </td>

              <!-- Ratio Range -->
              <td class="col-ratios numeric">
                <div v-if="market.hasTrades" class="ratio-stack mono tabular-nums">
                  <span class="ratio-line">
                    <span class="ratio-tag">Low</span>
                    <span>{{ formatInteger(market.lowestRatioBase) }} : {{ formatInteger(market.lowestRatioQuote) }}</span>
                  </span>
                  <span class="ratio-line">
                    <span class="ratio-tag">High</span>
                    <span>{{ formatInteger(market.highestRatioBase) }} : {{ formatInteger(market.highestRatioQuote) }}</span>
                  </span>
                </div>
                <span v-else class="muted-dash">—</span>
              </td>

              <!-- Volume Traded -->
              <td class="col-volume numeric">
                <div v-if="market.hasTrades" class="dual-metric tabular-nums">
                  <div class="metric-line">
                    <span class="metric-val mono">{{ formatCompactNumber(market.baseVolume) }}</span>
                    <ItemTooltip class="metric-unit" :item-id="market.baseItem.id">
                      {{ market.baseItem.shortName }}
                    </ItemTooltip>
                  </div>
                  <div class="metric-line secondary">
                    <span class="metric-val mono">{{ formatCompactNumber(market.quoteVolume) }}</span>
                    <ItemTooltip class="metric-unit" :item-id="market.quoteItem.id">
                      {{ market.quoteItem.shortName }}
                    </ItemTooltip>
                  </div>
                </div>
                <span v-else class="muted-dash">0</span>
              </td>

              <!-- Stock Range -->
              <td class="col-stock numeric">
                <div class="dual-metric tabular-nums">
                  <div class="metric-line">
                    <span class="metric-val mono">
                      {{ formatCompactNumber(market.baseLowestStock) }}–{{ formatCompactNumber(market.baseHighestStock) }}
                    </span>
                    <ItemTooltip class="metric-unit" :item-id="market.baseItem.id">
                      {{ market.baseItem.shortName }}
                    </ItemTooltip>
                  </div>
                  <div class="metric-line secondary">
                    <span class="metric-val mono">
                      {{ formatCompactNumber(market.quoteLowestStock) }}–{{ formatCompactNumber(market.quoteHighestStock) }}
                    </span>
                    <ItemTooltip class="metric-unit" :item-id="market.quoteItem.id">
                      {{ market.quoteItem.shortName }}
                    </ItemTooltip>
                  </div>
                </div>
              </td>
            </tr>

            <!-- Expandable Details Row -->
            <tr v-if="expandedId === rowKey(market)" class="detail-row">
              <td colspan="5">
                <div class="detail-panel">
                  <div class="detail-header">
                    <div class="detail-id-group">
                      <span class="detail-label">market_id</span>
                      <code class="detail-code mono">{{ market.marketId }}</code>
                    </div>
                    <div class="detail-actions">
                      <button
                        v-if="market.isLiveOverride"
                        type="button"
                        class="revert-btn"
                        @click.stop="emit('clear-override', market.league, market.marketId)"
                      >
                        Revert to 1h Data
                      </button>
                      <button
                        type="button"
                        class="copy-btn"
                        @click.stop="copyMarketJson(market)"
                      >
                        {{ copiedId === rowKey(market) ? 'Copied JSON!' : 'Copy Raw JSON' }}
                      </button>
                    </div>
                  </div>

                  <div class="detail-grid">
                    <div class="detail-box">
                      <div class="detail-box-title">
                        <span>{{ market.baseItem.name }}</span>
                        <span class="side-pill">Side A</span>
                      </div>
                      <code class="meta-path mono">{{ market.baseItem.id }}</code>
                      <dl class="detail-stats tabular-nums">
                        <div>
                          <dt>Volume Traded</dt>
                          <dd class="mono">{{ formatInteger(market.baseVolume) }}</dd>
                        </div>
                        <div>
                          <dt>Stock (Low / High)</dt>
                          <dd class="mono">
                            {{ formatInteger(market.baseLowestStock) }} /
                            {{ formatInteger(market.baseHighestStock) }}
                          </dd>
                        </div>
                        <div>
                          <dt>Ratio (Low / High)</dt>
                          <dd class="mono">
                            {{ formatInteger(market.lowestRatioBase) }} /
                            {{ formatInteger(market.highestRatioBase) }}
                          </dd>
                        </div>
                      </dl>
                    </div>

                    <div class="detail-box">
                      <div class="detail-box-title">
                        <span>{{ market.quoteItem.name }}</span>
                        <span class="side-pill">Side B</span>
                      </div>
                      <code class="meta-path mono">{{ market.quoteItem.id }}</code>
                      <dl class="detail-stats tabular-nums">
                        <div>
                          <dt>Volume Traded</dt>
                          <dd class="mono">{{ formatInteger(market.quoteVolume) }}</dd>
                        </div>
                        <div>
                          <dt>Stock (Low / High)</dt>
                          <dd class="mono">
                            {{ formatInteger(market.quoteLowestStock) }} /
                            {{ formatInteger(market.quoteHighestStock) }}
                          </dd>
                        </div>
                        <div>
                          <dt>Ratio (Low / High)</dt>
                          <dd class="mono">
                            {{ formatInteger(market.lowestRatioQuote) }} /
                            {{ formatInteger(market.highestRatioQuote) }}
                          </dd>
                        </div>
                      </dl>
                    </div>
                  </div>
                </div>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>

    <footer class="table-footer">
      <div class="footer-info tabular-nums">
        Showing <strong>{{ formatInteger(rangeStart()) }}–{{ formatInteger(rangeEnd()) }}</strong>
        of <strong>{{ formatInteger(totalFiltered) }}</strong> markets
        <span class="click-hint">· Click any row for raw details</span>
      </div>

      <div class="pagination-controls">
        <label class="page-size-label">
          <span>Rows</span>
          <select
            class="page-select"
            :value="pageSize"
            @change="emit('update:pageSize', Number(($event.target as HTMLSelectElement).value))"
          >
            <option :value="25">25</option>
            <option :value="50">50</option>
            <option :value="100">100</option>
          </select>
        </label>

        <div class="page-buttons">
          <button
            type="button"
            class="page-btn"
            :disabled="currentPage <= 1"
            @click="emit('update:currentPage', currentPage - 1)"
          >
            Prev
          </button>
          <span class="page-status tabular-nums">
            Page {{ currentPage }} / {{ totalPages }}
          </span>
          <button
            type="button"
            class="page-btn"
            :disabled="currentPage >= totalPages"
            @click="emit('update:currentPage', currentPage + 1)"
          >
            Next
          </button>
        </div>
      </div>
    </footer>
  </section>
</template>

<style scoped>
.table-card {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  overflow: hidden;
}

.table-scroll {
  width: 100%;
  overflow-x: auto;
}

.markets-table {
  width: 100%;
  border-collapse: collapse;
  min-width: 820px;
}

thead th {
  padding: 12px 16px;
  text-align: left;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--text-muted);
  background: rgba(11, 13, 18, 0.55);
  border-bottom: 1px solid var(--border-subtle);
  white-space: nowrap;
}

thead th.numeric,
tbody td.numeric {
  text-align: right;
}

.sort-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0;
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  text-transform: inherit;
  letter-spacing: inherit;
  cursor: pointer;
}

.sort-btn.align-right {
  margin-left: auto;
}

.sort-btn:hover {
  color: var(--text-primary);
}

.sort-arrow {
  opacity: 0.4;
}

.sort-arrow.active {
  opacity: 1;
  color: var(--accent-gold);
}

.market-row {
  border-bottom: 1px solid var(--border-subtle);
  cursor: pointer;
  transition: background-color 0.12s ease;
}

.market-row:hover {
  background: var(--bg-surface-hover);
}

.market-row.expanded {
  background: var(--bg-surface-elevated);
}

.market-row.inactive {
  opacity: 0.72;
}

.market-row td {
  padding: 12px 16px;
  vertical-align: middle;
}

.pair-cell {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.pair-names {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
  font-weight: 600;
}

.base-name {
  color: var(--text-primary);
}

.pair-arrow {
  color: var(--accent-gold);
  font-size: 12px;
}

.quote-name {
  color: #cbd5e1;
}

.pair-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.tag {
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 500;
}

.category-tag {
  background: rgba(148, 163, 184, 0.1);
  color: var(--text-secondary);
}

.league-tag {
  background: var(--accent-cyan-soft);
  color: var(--accent-cyan);
}

.rate-cell {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
}

.rate-top-row {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.live-pill {
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--accent-green-soft);
  color: var(--accent-green);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.04em;
}

.rate-primary {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--accent-gold);
}

.rate-primary.rate-live {
  color: var(--accent-green);
}

.detail-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.revert-btn {
  padding: 6px 11px;
  border-radius: var(--radius-sm);
  border: 1px solid rgba(248, 113, 113, 0.4);
  background: var(--accent-red-soft);
  color: #fecaca;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}

.revert-btn:hover {
  border-color: rgba(248, 113, 113, 0.75);
}

.rate-sub {
  font-size: 11px;
  color: var(--text-muted);
}

.muted-badge {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(148, 163, 184, 0.1);
  color: var(--text-muted);
  font-size: 11px;
}

.muted-dash {
  color: var(--text-muted);
}

.ratio-stack {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 3px;
  font-size: 12.5px;
}

.ratio-line {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: var(--text-primary);
}

.ratio-tag {
  font-family: var(--font-sans);
  font-size: 10px;
  font-weight: 600;
  text-transform: uppercase;
  color: var(--text-muted);
}

.dual-metric {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
}

.metric-line {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
}

.metric-line.secondary .metric-val {
  color: var(--text-secondary);
}

.metric-val {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
}

.metric-unit {
  font-size: 11px;
  color: var(--text-muted);
  max-width: 115px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Detail Drawer Row */
.detail-row td {
  padding: 0;
  border-bottom: 1px solid var(--border-subtle);
  background: #0e121a;
}

.detail-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px 18px 18px;
}

.detail-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.detail-id-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.detail-label {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  color: var(--text-muted);
}

.detail-code {
  padding: 3px 8px;
  border-radius: var(--radius-sm);
  background: rgba(148, 163, 184, 0.1);
  color: var(--accent-cyan);
  font-size: 11.5px;
  word-break: break-all;
}

.copy-btn {
  padding: 6px 11px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface-elevated);
  color: var(--text-primary);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}

.copy-btn:hover {
  border-color: var(--border-strong);
  color: var(--accent-gold);
}

.detail-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.detail-box {
  padding: 12px 14px;
  border-radius: var(--radius-md);
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.detail-box-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-weight: 600;
  color: var(--text-primary);
}

.side-pill {
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--accent-gold-soft);
  color: var(--accent-gold);
  font-size: 10.5px;
}

.meta-path {
  font-size: 11px;
  color: var(--text-muted);
  word-break: break-all;
}

.detail-stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin: 2px 0 0;
}

.detail-stats dt {
  font-size: 10.5px;
  color: var(--text-muted);
}

.detail-stats dd {
  margin: 2px 0 0;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text-primary);
}

/* Loading & Empty States */
.skeleton-row td {
  padding: 14px 16px;
  border-bottom: 1px solid var(--border-subtle);
}

.skeleton-bar {
  height: 22px;
  border-radius: var(--radius-sm);
  background: linear-gradient(
    90deg,
    rgba(148, 163, 184, 0.06) 25%,
    rgba(148, 163, 184, 0.14) 50%,
    rgba(148, 163, 184, 0.06) 75%
  );
  background-size: 200% 100%;
  animation: shimmer 1.3s ease-in-out infinite;
}

.empty-state {
  padding: 48px 20px;
  text-align: center;
}

.empty-title {
  margin: 0 0 6px;
  font-size: 15px;
  font-weight: 600;
  color: var(--text-primary);
}

.empty-desc {
  margin: 0;
  color: var(--text-muted);
}

/* Footer */
.table-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  background: rgba(11, 13, 18, 0.45);
  border-top: 1px solid var(--border-subtle);
  font-size: 12.5px;
  color: var(--text-secondary);
}

.click-hint {
  color: var(--text-muted);
  margin-left: 4px;
}

.pagination-controls {
  display: flex;
  align-items: center;
  gap: 14px;
}

.page-size-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--text-muted);
}

.page-select {
  padding: 4px 8px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface-elevated);
  color: var(--text-primary);
}

.page-buttons {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.page-btn {
  padding: 5px 11px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface-elevated);
  color: var(--text-primary);
  font-size: 12.5px;
  cursor: pointer;
}

.page-btn:hover:not(:disabled) {
  border-color: var(--border-strong);
  color: var(--accent-gold);
}

.page-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.page-status {
  color: var(--text-secondary);
  min-width: 82px;
  text-align: center;
}

@keyframes shimmer {
  0% {
    background-position: 200% 0;
  }
  100% {
    background-position: -200% 0;
  }
}

@media (max-width: 780px) {
  .detail-grid {
    grid-template-columns: 1fr;
  }
}
</style>
