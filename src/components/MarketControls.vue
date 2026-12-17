<script setup lang="ts">
import { ALL_CATEGORIES, ALL_LEAGUES, type LeagueSummary } from '@/stores/markets'
import type { ItemCategory } from '@/types/markets'
import { formatInteger } from '@/utils/itemFormatter'

const props = defineProps<{
  leagues: LeagueSummary[]
  totalAllLeagues: number
  selectedLeague: string
  selectedCategory: ItemCategory | typeof ALL_CATEGORIES
  searchQuery: string
  hideZeroVolume: boolean
}>()

const emit = defineEmits<{
  'update:selectedLeague': [value: string]
  'update:selectedCategory': [value: ItemCategory | typeof ALL_CATEGORIES]
  'update:searchQuery': [value: string]
  'update:hideZeroVolume': [value: boolean]
  reset: []
}>()

const categories: Array<ItemCategory | typeof ALL_CATEGORIES> = [
  ALL_CATEGORIES,
  'Currency',
  'Gems',
  'Soul Cores',
  'Keys & Boss',
  'Other',
]

const hasActiveFilters = () =>
  props.searchQuery.trim().length > 0 ||
  props.selectedCategory !== ALL_CATEGORIES ||
  props.hideZeroVolume
</script>

<template>
  <section class="controls-bar" aria-label="Market filters">
    <div class="controls-primary">
      <label class="field league-field">
        <span class="field-label">League</span>
        <select
          class="select-input"
          :value="selectedLeague"
          @change="emit('update:selectedLeague', ($event.target as HTMLSelectElement).value)"
        >
          <option v-for="league in leagues" :key="league.name" :value="league.name">
            {{ league.name }} ({{ formatInteger(league.total) }})
          </option>
          <option :value="ALL_LEAGUES">
            All Leagues ({{ formatInteger(totalAllLeagues) }})
          </option>
        </select>
      </label>

      <label class="field search-field">
        <span class="field-label">Search Pair or Item ID</span>
        <div class="search-input-wrap">
          <svg
            class="search-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="7" />
            <line x1="20" y1="20" x2="16.65" y2="16.65" />
          </svg>
          <input
            type="search"
            class="text-input"
            placeholder="e.g. Divine, Exalted, Chaos, Omen, SkillGem…"
            :value="searchQuery"
            @input="emit('update:searchQuery', ($event.target as HTMLInputElement).value)"
          />
          <button
            v-if="searchQuery.length > 0"
            type="button"
            class="clear-btn"
            aria-label="Clear search"
            @click="emit('update:searchQuery', '')"
          >
            ×
          </button>
        </div>
      </label>

      <label class="toggle-chip" :class="{ active: hideZeroVolume }">
        <input
          type="checkbox"
          :checked="hideZeroVolume"
          @change="emit('update:hideZeroVolume', ($event.target as HTMLInputElement).checked)"
        />
        <span>Active pairs only (vol &gt; 0)</span>
      </label>
    </div>

    <div class="controls-secondary">
      <div class="category-pills" role="group" aria-label="Filter by item category">
        <button
          v-for="cat in categories"
          :key="cat"
          type="button"
          class="pill-btn"
          :class="{ active: selectedCategory === cat }"
          @click="emit('update:selectedCategory', cat)"
        >
          {{ cat }}
        </button>
      </div>

      <button v-if="hasActiveFilters()" type="button" class="reset-btn" @click="emit('reset')">
        Reset filters
      </button>
    </div>
  </section>
</template>

<style scoped>
.controls-bar {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px 16px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
}

.controls-primary {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 12px;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.field-label {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--text-muted);
}

.league-field {
  min-width: 240px;
}

.search-field {
  flex: 1 1 280px;
}

.select-input,
.text-input {
  height: 38px;
  padding: 0 12px;
  border-radius: var(--radius-md);
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface-elevated);
  color: var(--text-primary);
  font-size: 13.5px;
  outline: none;
  transition: border-color 0.15s ease;
}

.select-input:focus,
.text-input:focus {
  border-color: var(--accent-gold);
}

.search-input-wrap {
  position: relative;
  display: flex;
  align-items: center;
}

.search-icon {
  position: absolute;
  left: 11px;
  width: 15px;
  height: 15px;
  color: var(--text-muted);
  pointer-events: none;
}

.text-input {
  width: 100%;
  padding-left: 34px;
  padding-right: 30px;
}

.text-input::placeholder {
  color: var(--text-muted);
}

.clear-btn {
  position: absolute;
  right: 8px;
  width: 22px;
  height: 22px;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
}

.clear-btn:hover {
  background: rgba(148, 163, 184, 0.15);
  color: var(--text-primary);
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
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  user-select: none;
  transition: border-color 0.15s ease, color 0.15s ease, background-color 0.15s ease;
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

.controls-secondary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-top: 2px;
}

.category-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.pill-btn {
  padding: 5px 11px;
  border-radius: 999px;
  border: 1px solid var(--border-subtle);
  background: transparent;
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.15s ease;
}

.pill-btn:hover {
  border-color: rgba(148, 163, 184, 0.3);
  color: var(--text-primary);
}

.pill-btn.active {
  border-color: var(--border-strong);
  background: var(--accent-gold-soft);
  color: var(--accent-gold);
}

.reset-btn {
  padding: 5px 10px;
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-secondary);
  font-size: 12px;
  cursor: pointer;
  text-decoration: underline;
  text-underline-offset: 3px;
}

.reset-btn:hover {
  color: var(--text-primary);
}
</style>
