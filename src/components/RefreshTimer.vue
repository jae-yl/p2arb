<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { formatLocalTime } from '@/utils/itemFormatter'

const props = defineProps<{
  nextChangeId: number | null
  nextDataArrivalUnix: number | null
  lastFetchedAt: number | null
  isLoading: boolean
}>()

const emit = defineEmits<{
  refresh: []
}>()

const nowUnix = ref(Math.floor(Date.now() / 1000))
let timerId: number | null = null

onMounted(() => {
  timerId = window.setInterval(() => {
    nowUnix.value = Math.floor(Date.now() / 1000)
  }, 1000)
})

onUnmounted(() => {
  if (timerId !== null) {
    window.clearInterval(timerId)
  }
})

const secondsRemaining = computed<number | null>(() => {
  if (props.nextDataArrivalUnix === null) return null
  return Math.max(0, props.nextDataArrivalUnix - nowUnix.value)
})

const isReadyForUpdate = computed(
  () => secondsRemaining.value !== null && secondsRemaining.value === 0,
)

const formattedCountdown = computed(() => {
  if (secondsRemaining.value === null) return '--:--'
  const total = secondsRemaining.value
  const hours = Math.floor(total / 3600)
  const mins = Math.floor((total % 3600) / 60)
  const secs = total % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  if (hours > 0) {
    return `${pad(hours)}:${pad(mins)}:${pad(secs)}`
  }
  return `${pad(mins)}:${pad(secs)}`
})

const progressPercent = computed(() => {
  if (secondsRemaining.value === null) return 0
  const elapsed = Math.min(3600, Math.max(0, 3600 - secondsRemaining.value))
  return (elapsed / 3600) * 100
})

const arrivalTimeLabel = computed(() => {
  if (props.nextDataArrivalUnix === null) return '—'
  return formatLocalTime(props.nextDataArrivalUnix)
})

const lastFetchedLabel = computed(() => {
  if (props.lastFetchedAt === null) return 'Never'
  return formatLocalTime(props.lastFetchedAt)
})
</script>

<template>
  <div class="timer-card" :class="{ 'is-ready': isReadyForUpdate }">
    <div class="timer-top">
      <div class="timer-readout">
        <div class="timer-label-row">
          <span class="status-dot" :class="{ ready: isReadyForUpdate, loading: isLoading }" />
          <span class="timer-label">
            {{ isReadyForUpdate ? 'New hourly snapshot ready' : 'Next hourly update in' }}
          </span>
        </div>

        <div class="countdown-row">
          <span class="countdown-value mono tabular-nums">
            {{ isReadyForUpdate ? '00:00' : formattedCountdown }}
          </span>
          <span v-if="isReadyForUpdate" class="ready-pill">Update Available</span>
          <span v-else class="arrival-hint">at {{ arrivalTimeLabel }}</span>
        </div>
      </div>

      <button
        type="button"
        class="refresh-btn"
        :class="{ highlight: isReadyForUpdate }"
        :disabled="isLoading"
        @click="emit('refresh')"
      >
        <svg
          class="refresh-icon"
          :class="{ spinning: isLoading }"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M21 12a9 9 0 1 1-2.64-6.36" />
          <polyline points="21 3 21 9 15 9" />
        </svg>
        <span>{{ isLoading ? 'Fetching…' : 'Refresh Data' }}</span>
      </button>
    </div>

    <div class="progress-track" aria-hidden="true">
      <div class="progress-fill" :style="{ width: `${progressPercent}%` }" />
    </div>

    <div class="timer-meta">
      <span class="meta-item">
        <span class="meta-key">next_change_id</span>
        <span class="meta-val mono tabular-nums">{{ nextChangeId ?? '—' }}</span>
      </span>
      <span class="meta-sep">•</span>
      <span class="meta-item">
        <span class="meta-key">Fetched</span>
        <span class="meta-val tabular-nums">{{ lastFetchedLabel }}</span>
      </span>
    </div>
  </div>
</template>

<style scoped>
.timer-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 320px;
  padding: 14px 16px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}

.timer-card.is-ready {
  border-color: var(--border-strong);
  box-shadow: 0 0 0 1px rgba(217, 174, 91, 0.16);
}

.timer-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.timer-readout {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.timer-label-row {
  display: flex;
  align-items: center;
  gap: 7px;
}

.status-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: var(--accent-cyan);
  box-shadow: 0 0 8px rgba(88, 185, 230, 0.6);
}

.status-dot.ready {
  background: var(--accent-gold);
  box-shadow: 0 0 10px rgba(217, 174, 91, 0.8);
  animation: pulse 1.6s ease-in-out infinite;
}

.status-dot.loading {
  background: var(--accent-green);
}

.timer-label {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--text-secondary);
}

.countdown-row {
  display: flex;
  align-items: baseline;
  gap: 10px;
}

.countdown-value {
  font-size: 24px;
  font-weight: 700;
  line-height: 1.15;
  color: var(--text-primary);
}

.arrival-hint {
  font-size: 12px;
  color: var(--text-muted);
}

.ready-pill {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--accent-gold-soft);
  color: var(--accent-gold);
  font-size: 11px;
  font-weight: 600;
}

.refresh-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 9px 14px;
  border-radius: var(--radius-md);
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface-elevated);
  color: var(--text-primary);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 0.15s ease, border-color 0.15s ease, transform 0.1s ease;
}

.refresh-btn:hover:not(:disabled) {
  background: var(--bg-surface-hover);
  border-color: rgba(217, 174, 91, 0.45);
}

.refresh-btn:active:not(:disabled) {
  transform: translateY(1px);
}

.refresh-btn.highlight {
  background: var(--accent-gold);
  border-color: var(--accent-gold);
  color: #12100b;
}

.refresh-btn.highlight:hover:not(:disabled) {
  background: var(--accent-gold-hover);
  border-color: var(--accent-gold-hover);
}

.refresh-btn:disabled {
  opacity: 0.65;
  cursor: wait;
}

.refresh-icon {
  width: 15px;
  height: 15px;
}

.refresh-icon.spinning {
  animation: spin 0.9s linear infinite;
}

.progress-track {
  width: 100%;
  height: 4px;
  border-radius: 999px;
  background: rgba(148, 163, 184, 0.12);
  overflow: hidden;
}

.progress-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--accent-cyan), var(--accent-gold));
  transition: width 0.5s linear;
}

.timer-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  font-size: 11.5px;
  color: var(--text-muted);
}

.meta-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.meta-key {
  color: var(--text-muted);
}

.meta-val {
  color: var(--text-secondary);
}

.meta-sep {
  opacity: 0.45;
}

@keyframes spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

@keyframes pulse {
  0%,
  100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.55;
    transform: scale(0.85);
  }
}

@media (max-width: 640px) {
  .timer-card {
    min-width: 0;
    width: 100%;
  }
}
</style>
