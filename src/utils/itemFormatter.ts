import poe2GoldFeesJson from '@/data/poe2GoldFees.json'
import poe2ItemNamesJson from '@/data/poe2ItemNames.json'
import type { CurrencyExchangeMarket, EnrichedMarket, FormattedItem, ItemCategory } from '@/types/markets'

/**
 * In-memory O(1) lookup table mapping PoE2 internal Metadata IDs to their official in-game names
 * (extracted from RePoE PoE2 base_items across all Currency Exchange item classes).
 */
export const POE2_ITEM_NAMES: Readonly<Record<string, string>> = poe2ItemNamesJson

/**
 * In-memory O(1) lookup table mapping PoE2 internal Metadata IDs to their Currency Exchange
 * base Gold fee per unit received (extracted from PoE2DB Currency_Exchange).
 */
export const POE2_GOLD_FEES: Readonly<Record<string, number>> = poe2GoldFeesJson

export function getItemGoldFee(metadataId: string): number | null {
  const fee = POE2_GOLD_FEES[metadataId]
  return typeof fee === 'number' && Number.isFinite(fee) ? fee : null
}

/**
 * Expected Currency Exchange gold fee for receiving `unitsReceived` of `receivedItemId`.
 * Formula: baseGoldFee(receivedItem) * unitsReceived.
 */
export function computeTransactionGoldFee(
  receivedItemId: string,
  unitsReceived: number,
): number | null {
  const baseFee = getItemGoldFee(receivedItemId)
  if (baseFee === null || !Number.isFinite(unitsReceived) || unitsReceived < 0) return null
  return Math.round(baseFee * unitsReceived)
}

/** Compact display aliases for frequently traded core currencies */
const SHORT_NAME_OVERRIDES: Record<string, string> = {
  'Metadata/Items/Currency/CurrencyAddModToRare': 'Exalted',
  'Metadata/Items/Currency/CurrencyAddModToRare2': 'Greater Ex',
  'Metadata/Items/Currency/CurrencyAddModToRare3': 'Perfect Ex',
  'Metadata/Items/Currency/CurrencyModValues': 'Divine',
  'Metadata/Items/Currency/CurrencyRerollRare': 'Chaos',
  'Metadata/Items/Currency/CurrencyRerollRare2': 'Greater Chaos',
  'Metadata/Items/Currency/CurrencyRerollRare3': 'Perfect Chaos',
  'Metadata/Items/Currency/CurrencyUpgradeMagicToRare': 'Regal',
  'Metadata/Items/Currency/CurrencyUpgradeMagicToRare2': 'Greater Regal',
  'Metadata/Items/Currency/CurrencyUpgradeMagicToRare3': 'Perfect Regal',
  'Metadata/Items/Currency/CurrencyAddModToMagic': 'Augmentation',
  'Metadata/Items/Currency/CurrencyAddModToMagic2': 'Greater Aug',
  'Metadata/Items/Currency/CurrencyAddModToMagic3': 'Perfect Aug',
  'Metadata/Items/Currency/CurrencyUpgradeToMagic': 'Transmutation',
  'Metadata/Items/Currency/CurrencyUpgradeToMagic2': 'Greater Transmute',
  'Metadata/Items/Currency/CurrencyUpgradeToMagic3': 'Perfect Transmute',
  'Metadata/Items/Currency/CurrencyUpgradeToRare': 'Alchemy',
  'Metadata/Items/Currency/CurrencyUpgradeRandomly': 'Chance',
  'Metadata/Items/Currency/CurrencyCorrupt': 'Vaal',
  'Metadata/Items/Currency/CurrencyRemoveMod': 'Annul',
  'Metadata/Items/Currency/CurrencyDuplicate': 'Mirror',
  'Metadata/Items/Currency/CurrencyIdentification': 'Wisdom',
  'Metadata/Items/Currency/CurrencyArmourQuality': "Armourer's",
  'Metadata/Items/Currency/CurrencyWeaponQuality': 'Whetstone',
  'Metadata/Items/Currency/CurrencyGemQuality': 'GCP',
  'Metadata/Items/Currency/CurrencyFlaskQuality': 'Bauble',
  'Metadata/Items/Currency/CurrencyMagicQuality': 'Etcher',
  'Metadata/Items/Currency/CurrencyAddEquipmentSocket': "Artificer's",
  'Metadata/Items/Currency/CurrencyAddSkillGemSocket3': "Lesser Jeweller's",
  'Metadata/Items/Currency/CurrencyAddSkillGemSocket4': "Greater Jeweller's",
  'Metadata/Items/Currency/CurrencyAddSkillGemSocket5': "Perfect Jeweller's",
}

const itemCache = new Map<string, FormattedItem>()

function detectCategory(metadataId: string): ItemCategory {
  if (
    metadataId.includes('/Pinnacle/') ||
    metadataId.includes('/MapFragments/') ||
    metadataId.includes('PinnacleKey') ||
    metadataId.includes('Breachstone') ||
    metadataId.endsWith('Key')
  ) {
    return 'Keys & Boss'
  }
  if (metadataId.includes('/SoulCores/')) {
    return 'Soul Cores'
  }
  if (metadataId.includes('/Gems/') || metadataId.includes('/Gem/')) {
    return 'Gems'
  }
  if (metadataId.includes('/Currency/')) {
    return 'Currency'
  }
  return 'Other'
}

function humanizeSlug(slug: string): string {
  const cleaned = slug
    .replace(/^Currency/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([a-zA-Z])(\d+)/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()

  return cleaned || slug
}

export function formatItemMetadata(metadataId: string): FormattedItem {
  const cached = itemCache.get(metadataId)
  if (cached) return cached

  const category = detectCategory(metadataId)
  const officialName = POE2_ITEM_NAMES[metadataId]
  const name =
    officialName ?? humanizeSlug(metadataId.split('/').pop() ?? metadataId)
  const shortName = SHORT_NAME_OVERRIDES[metadataId] ?? name

  const formatted: FormattedItem = {
    id: metadataId,
    name,
    shortName,
    category,
  }
  itemCache.set(metadataId, formatted)
  return formatted
}

export function enrichMarket(market: CurrencyExchangeMarket): EnrichedMarket {
  const [baseId, quoteId] = market.market_pair
  const baseItem = formatItemMetadata(baseId)
  const quoteItem = formatItemMetadata(quoteId)

  const baseVolume = market.volume_traded[baseId] ?? 0
  const quoteVolume = market.volume_traded[quoteId] ?? 0
  const hasTrades = baseVolume > 0 || quoteVolume > 0

  const avgQuotePerBase = baseVolume > 0 && quoteVolume > 0 ? quoteVolume / baseVolume : null

  const lowestRatioBase = market.lowest_ratio[baseId] ?? 0
  const lowestRatioQuote = market.lowest_ratio[quoteId] ?? 0
  const highestRatioBase = market.highest_ratio[baseId] ?? 0
  const highestRatioQuote = market.highest_ratio[quoteId] ?? 0

  const baseLowestStock = market.lowest_stock[baseId] ?? 0
  const baseHighestStock = market.highest_stock[baseId] ?? 0
  const quoteLowestStock = market.lowest_stock[quoteId] ?? 0
  const quoteHighestStock = market.highest_stock[quoteId] ?? 0

  const activityScore = baseVolume + quoteVolume
  const totalStockScore = baseHighestStock + quoteHighestStock

  const searchText = [
    baseItem.name,
    baseItem.shortName,
    quoteItem.name,
    quoteItem.shortName,
    baseId,
    quoteId,
    market.league,
    baseItem.category,
    quoteItem.category,
  ]
    .join(' ')
    .toLowerCase()

  return {
    raw: market,
    league: market.league,
    marketId: market.market_id,
    baseItem,
    quoteItem,
    baseVolume,
    quoteVolume,
    hasTrades,
    avgQuotePerBase,
    originalAvgQuotePerBase: avgQuotePerBase,
    isLiveOverride: false,
    liveBaseAmount: null,
    liveQuoteAmount: null,
    liveUpdatedAt: null,
    lowestRatioBase,
    lowestRatioQuote,
    highestRatioBase,
    highestRatioQuote,
    baseLowestStock,
    baseHighestStock,
    quoteLowestStock,
    quoteHighestStock,
    totalStockScore,
    activityScore,
    searchText,
  }
}

const integerFormatter = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 0,
})

export function formatInteger(value: number): string {
  return integerFormatter.format(value)
}

export function formatCompactNumber(value: number): string {
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(2)}M`
  }
  if (value >= 10_000) {
    return `${(value / 1_000).toFixed(1)}k`
  }
  return formatInteger(value)
}

export function formatGold(value: number): string {
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(2)}M g`
  }
  return `${formatInteger(Math.round(value))} g`
}

export function formatRate(rate: number): string {
  if (rate >= 100) return rate.toFixed(1)
  if (rate >= 10) return rate.toFixed(2)
  if (rate >= 1) return rate.toFixed(3)
  if (rate >= 0.01) return rate.toFixed(4)
  return rate.toPrecision(3)
}

export function formatUtcHourWindow(startUnixSeconds: number): string {
  const start = new Date(startUnixSeconds * 1000)
  const end = new Date((startUnixSeconds + 3600) * 1000)
  const pad = (n: number) => String(n).padStart(2, '0')
  const datePart = `${start.getUTCFullYear()}-${pad(start.getUTCMonth() + 1)}-${pad(start.getUTCDate())}`
  const startHour = `${pad(start.getUTCHours())}:00`
  const endHour = `${pad(end.getUTCHours())}:00`
  return `${datePart} · ${startHour}–${endHour} UTC`
}

export function formatLocalTime(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

const PERMANENT_LEAGUES = new Set([
  'Standard',
  'HC Standard',
  'Early Access',
  'HC Early Access',
  'Hardcore',
])

/**
 * Returns true only for the current main challenge leagues (e.g. Conquerors of Wraeclast
 * and HC Conquerors of Wraeclast), excluding permanent realms and private leagues.
 */
export function isCurrentMainLeague(league: string): boolean {
  if (!league) return false
  if (PERMANENT_LEAGUES.has(league)) return false
  if (/\(PL\d+\)/i.test(league)) return false
  if (/^SSF\b/i.test(league)) return false
  return true
}
