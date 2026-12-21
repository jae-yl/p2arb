import { computed, ref, shallowRef, watch } from 'vue'
import { defineStore } from 'pinia'
import {
  fetchLatestHourlySnapshot,
  getNextDataArrivalUnix,
  PUBLIC_ENDPOINT_DISPLAY,
} from '@/services/currencyExchange'
import type {
  ArbitrageOpportunity,
  ArbitrageSortBy,
  EnrichedMarket,
  FormattedItem,
  ItemCategory,
  LiveRatioOverride,
  SortDirection,
  SortField,
} from '@/types/markets'
import { findTriangularArbitrage, makeMarketKey } from '@/utils/arbitrageFinder'
import { enrichMarket, isCurrentMainLeague } from '@/utils/itemFormatter'

export interface LeagueSummary {
  name: string
  total: number
  active: number
}

export interface LegOverrideInput {
  league: string
  marketId: string
  /** True if give is base and get is quote; false if give is quote and get is base */
  isForward: boolean
  give: number
  get: number
}

export const ALL_LEAGUES = '__ALL__'
export const ALL_CATEGORIES = 'All'

export const useMarketsStore = defineStore('markets', () => {
  const rawMarkets = shallowRef<EnrichedMarket[]>([])
  const liveOverrides = ref<Record<string, LiveRatioOverride>>({})

  const nextChangeId = ref<number | null>(null)
  const snapshotTimestamp = ref<number | null>(null)
  const endpointUsed = ref<string>(PUBLIC_ENDPOINT_DISPLAY)
  const lastFetchedAt = ref<number | null>(null)
  const isLoading = ref(false)
  const error = ref<string | null>(null)
  const notice = ref<string | null>(null)

  // Table filters & sorting
  const selectedLeague = ref<string>(ALL_LEAGUES)
  const selectedCategory = ref<ItemCategory | typeof ALL_CATEGORIES>(ALL_CATEGORIES)
  const searchQuery = ref('')
  const hideZeroVolume = ref(false)
  const sortField = ref<SortField>('volume')
  const sortDirection = ref<SortDirection>('desc')
  const pageSize = ref(50)
  const currentPage = ref(1)

  // Arbitrage explorer controls
  const arbMinVolume = ref(10)
  const arbStartItemId = ref<string | null>(null)
  const arbIncludeMarginal = ref(true)
  const arbSortBy = ref<ArbitrageSortBy>('profit')

  let activeController: AbortController | null = null
  let hasInitializedLeague = false

  /** Hour-old markets with any user-supplied live ratios overlaid on top */
  const markets = computed<EnrichedMarket[]>(() => {
    const overrides = liveOverrides.value
    const hasAny = Object.keys(overrides).length > 0
    if (!hasAny) return rawMarkets.value

    return rawMarkets.value.map((market) => {
      const key = makeMarketKey(market.league, market.marketId)
      const override = overrides[key]
      if (!override) return market

      return {
        ...market,
        hasTrades: true,
        avgQuotePerBase: override.quotePerBase,
        isLiveOverride: true,
        liveBaseAmount: override.baseAmount,
        liveQuoteAmount: override.quoteAmount,
        liveUpdatedAt: override.updatedAt,
        lowestRatioBase: override.baseAmount,
        lowestRatioQuote: override.quoteAmount,
        highestRatioBase: override.baseAmount,
        highestRatioQuote: override.quoteAmount,
      }
    })
  })

  const liveOverrideCount = computed(() => Object.keys(liveOverrides.value).length)

  const leagues = computed<LeagueSummary[]>(() => {
    const map = new Map<string, LeagueSummary>()
    for (const m of markets.value) {
      let entry = map.get(m.league)
      if (!entry) {
        entry = { name: m.league, total: 0, active: 0 }
        map.set(m.league, entry)
      }
      entry.total += 1
      if (m.hasTrades) entry.active += 1
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total)
  })

  const leagueScopedMarkets = computed(() => {
    if (selectedLeague.value === ALL_LEAGUES) {
      return markets.value
    }
    return markets.value.filter((m) => m.league === selectedLeague.value)
  })

  const filteredMarkets = computed(() => {
    const query = searchQuery.value.trim().toLowerCase()
    const category = selectedCategory.value
    const activeOnly = hideZeroVolume.value

    return leagueScopedMarkets.value.filter((m) => {
      if (activeOnly && !m.hasTrades) return false
      if (
        category !== ALL_CATEGORIES &&
        m.baseItem.category !== category &&
        m.quoteItem.category !== category
      ) {
        return false
      }
      if (query.length > 0 && !m.searchText.includes(query)) return false
      return true
    })
  })

  const sortedMarkets = computed(() => {
    const list = [...filteredMarkets.value]
    const dir = sortDirection.value === 'asc' ? 1 : -1

    list.sort((a, b) => {
      switch (sortField.value) {
        case 'pair': {
          const nameA = `${a.baseItem.name} / ${a.quoteItem.name}`
          const nameB = `${b.baseItem.name} / ${b.quoteItem.name}`
          return nameA.localeCompare(nameB) * dir
        }
        case 'avgRate': {
          const rateA = a.avgQuotePerBase ?? -1
          const rateB = b.avgQuotePerBase ?? -1
          if (rateA === rateB) return b.activityScore - a.activityScore
          return (rateA - rateB) * dir
        }
        case 'stock': {
          return (a.totalStockScore - b.totalStockScore) * dir
        }
        case 'volume':
        default: {
          if (a.activityScore === b.activityScore) {
            return b.totalStockScore - a.totalStockScore
          }
          return (a.activityScore - b.activityScore) * dir
        }
      }
    })

    return list
  })

  const totalPages = computed(() => Math.max(1, Math.ceil(sortedMarkets.value.length / pageSize.value)))

  const paginatedMarkets = computed(() => {
    const safePage = Math.min(currentPage.value, totalPages.value)
    const start = (safePage - 1) * pageSize.value
    return sortedMarkets.value.slice(start, start + pageSize.value)
  })

  const totalInLeague = computed(() => leagueScopedMarkets.value.length)
  const activeInLeague = computed(() => leagueScopedMarkets.value.filter((m) => m.hasTrades).length)
  const filteredCount = computed(() => filteredMarkets.value.length)

  /** Most-connected currencies in the active league for the Arbitrage anchor dropdown */
  const anchorCurrencies = computed<FormattedItem[]>(() => {
    const counts = new Map<string, { item: FormattedItem; degree: number }>()
    for (const m of leagueScopedMarkets.value) {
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

  const arbitrageOpportunities = computed<ArbitrageOpportunity[]>(() => {
    return findTriangularArbitrage(leagueScopedMarkets.value, {
      minVolume: arbMinVolume.value,
      startItemId: arbStartItemId.value,
      includeMarginal: arbIncludeMarginal.value,
      sortBy: arbSortBy.value,
      maxResults: 50,
    })
  })

  const nextDataArrivalUnix = computed<number | null>(() => {
    if (nextChangeId.value === null) return null
    return getNextDataArrivalUnix(nextChangeId.value)
  })

  watch(
    [selectedLeague, selectedCategory, searchQuery, hideZeroVolume, sortField, sortDirection, pageSize],
    () => {
      currentPage.value = 1
    },
  )

  function setSort(field: SortField) {
    if (sortField.value === field) {
      sortDirection.value = sortDirection.value === 'desc' ? 'asc' : 'desc'
    } else {
      sortField.value = field
      sortDirection.value = field === 'pair' ? 'asc' : 'desc'
    }
  }

  function resetFilters() {
    selectedCategory.value = ALL_CATEGORIES
    searchQuery.value = ''
    hideZeroVolume.value = false
    currentPage.value = 1
  }

  function applyLegOverrides(updates: LegOverrideInput[]) {
    const next = { ...liveOverrides.value }
    const nowSec = Math.floor(Date.now() / 1000)

    for (const u of updates) {
      if (!Number.isFinite(u.give) || !Number.isFinite(u.get) || u.give <= 0 || u.get <= 0) {
        continue
      }
      const baseAmount = u.isForward ? u.give : u.get
      const quoteAmount = u.isForward ? u.get : u.give
      const quotePerBase = quoteAmount / baseAmount
      if (!Number.isFinite(quotePerBase) || quotePerBase <= 0) continue

      const key = makeMarketKey(u.league, u.marketId)
      next[key] = {
        league: u.league,
        marketId: u.marketId,
        baseAmount,
        quoteAmount,
        quotePerBase,
        updatedAt: nowSec,
      }
    }

    liveOverrides.value = next
  }

  function clearMarketOverride(league: string, marketId: string) {
    const key = makeMarketKey(league, marketId)
    if (!(key in liveOverrides.value)) return
    const next = { ...liveOverrides.value }
    delete next[key]
    liveOverrides.value = next
  }

  function clearAllOverrides() {
    liveOverrides.value = {}
  }

  async function loadMarkets() {
    if (activeController) {
      activeController.abort()
    }
    const controller = new AbortController()
    activeController = controller

    isLoading.value = true
    error.value = null
    notice.value = null

    try {
      const result = await fetchLatestHourlySnapshot(controller.signal)
      if (controller.signal.aborted) return

      // Clear previous hour's live overrides when a newer hourly snapshot arrives
      if (
        snapshotTimestamp.value !== null &&
        result.requestedTimestamp !== null &&
        result.requestedTimestamp !== snapshotTimestamp.value
      ) {
        liveOverrides.value = {}
      }

      const enriched = result.data.markets
        .filter((m) => isCurrentMainLeague(m.league))
        .map(enrichMarket)
      rawMarkets.value = enriched
      nextChangeId.value = result.data.next_change_id
      snapshotTimestamp.value = result.requestedTimestamp
      endpointUsed.value = result.endpointUsed
      lastFetchedAt.value = Math.floor(Date.now() / 1000)
      notice.value = result.notice

      const availableLeagues = leagues.value
      if (!hasInitializedLeague && availableLeagues.length > 0) {
        const primaryLeague = availableLeagues[0]
        if (primaryLeague) {
          selectedLeague.value = primaryLeague.name
        }
        hasInitializedLeague = true
      } else if (
        selectedLeague.value !== ALL_LEAGUES &&
        !availableLeagues.some((l) => l.name === selectedLeague.value)
      ) {
        selectedLeague.value = availableLeagues[0]?.name ?? ALL_LEAGUES
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return
      }
      error.value =
        err instanceof Error ? err.message : 'Unable to fetch currency exchange market data.'
    } finally {
      if (activeController === controller) {
        isLoading.value = false
        activeController = null
      }
    }
  }

  return {
    // State
    markets,
    liveOverrides,
    nextChangeId,
    snapshotTimestamp,
    endpointUsed,
    lastFetchedAt,
    isLoading,
    error,
    notice,
    // Table filters & sorting
    selectedLeague,
    selectedCategory,
    searchQuery,
    hideZeroVolume,
    sortField,
    sortDirection,
    pageSize,
    currentPage,
    // Arbitrage controls
    arbMinVolume,
    arbStartItemId,
    arbIncludeMarginal,
    arbSortBy,
    // Computed
    liveOverrideCount,
    leagues,
    filteredMarkets,
    sortedMarkets,
    paginatedMarkets,
    totalPages,
    totalInLeague,
    activeInLeague,
    filteredCount,
    anchorCurrencies,
    arbitrageOpportunities,
    nextDataArrivalUnix,
    // Actions
    loadMarkets,
    setSort,
    resetFilters,
    applyLegOverrides,
    clearMarketOverride,
    clearAllOverrides,
  }
})
