export interface CurrencyExchangeMarket {
  league: string
  market_id: string
  market_pair: [string, string]
  volume_traded: Record<string, number>
  lowest_stock: Record<string, number>
  highest_stock: Record<string, number>
  lowest_ratio: Record<string, number>
  highest_ratio: Record<string, number>
}

export interface CurrencyExchangeApiResponse {
  next_change_id: number
  markets: CurrencyExchangeMarket[]
}

export type ItemCategory = 'Currency' | 'Soul Cores' | 'Gems' | 'Keys & Boss' | 'Other'

export interface FormattedItem {
  id: string
  name: string
  shortName: string
  category: ItemCategory
}

export interface LiveRatioOverride {
  league: string
  marketId: string
  baseAmount: number
  quoteAmount: number
  /** Units of quote per 1 unit of base (quoteAmount / baseAmount) */
  quotePerBase: number
  updatedAt: number
}

export interface EnrichedMarket {
  raw: CurrencyExchangeMarket
  league: string
  marketId: string
  baseItem: FormattedItem
  quoteItem: FormattedItem
  baseVolume: number
  quoteVolume: number
  hasTrades: boolean
  /** Effective quote per 1 base (live override if present, otherwise hourly quoteVolume / baseVolume) */
  avgQuotePerBase: number | null
  /** Original 1-hour-old VWAP rate from the API before any live override */
  originalAvgQuotePerBase: number | null
  isLiveOverride: boolean
  liveBaseAmount: number | null
  liveQuoteAmount: number | null
  liveUpdatedAt: number | null
  lowestRatioBase: number
  lowestRatioQuote: number
  highestRatioBase: number
  highestRatioQuote: number
  baseLowestStock: number
  baseHighestStock: number
  quoteLowestStock: number
  quoteHighestStock: number
  totalStockScore: number
  /** Sortable activity metric combining traded volume across both sides */
  activityScore: number
  searchText: string
}

export type SortField = 'volume' | 'pair' | 'avgRate' | 'stock'
export type SortDirection = 'asc' | 'desc'

export interface ArbitrageLeg {
  marketKey: string
  marketId: string
  league: string
  fromItem: FormattedItem
  toItem: FormattedItem
  /** True when market_pair is [fromItem.id, toItem.id]; false when reversed */
  isForward: boolean
  /** Effective rate: units of toItem received per 1 unit of fromItem */
  rate: number
  /** Original hourly rate before any live override */
  originalRate: number | null
  /** Pre-formatted ratio inputs matching PoE2 exchange style (Give -> Get) */
  defaultGive: number
  defaultGet: number
  /** Theoretical ±10% range around the current leg rate */
  rateLow: number
  rateHigh: number
  fromVolume: number
  toVolume: number
  minLegVolume: number
  isLiveOverride: boolean
}

export interface ArbitrageOpportunity {
  id: string
  league: string
  startItem: FormattedItem
  legs: [ArbitrageLeg, ArbitrageLeg, ArbitrageLeg]
  /** Combined cycle multiplier = r1 * r2 * r3 */
  multiplier: number
  /** Estimated profit percentage = (multiplier - 1) * 100 */
  profitPercent: number
  /** Theoretical -10% multiplier (multiplier * 0.90) */
  lowMultiplier: number
  lowProfitPercent: number
  /** Theoretical +10% multiplier (multiplier * 1.10) */
  highMultiplier: number
  highProfitPercent: number
  /** Lowest single-side volume across all 3 legs */
  bottleneckVolume: number
  liveLegsCount: number
  isFullyLive: boolean
  isLowLiquidity: boolean
}

export type ArbitrageSortBy = 'profit' | 'liquidity'
