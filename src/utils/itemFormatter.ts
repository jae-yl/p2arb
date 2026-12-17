import type { CurrencyExchangeMarket, EnrichedMarket, FormattedItem, ItemCategory } from '@/types/markets'

const KNOWN_ITEM_NAMES: Record<string, { name: string; shortName: string }> = {
  'Metadata/Items/Currency/CurrencyAddModToRare': { name: 'Exalted Orb', shortName: 'Exalted' },
  'Metadata/Items/Currency/CurrencyAddModToRare2': {
    name: 'Greater Exalted Orb',
    shortName: 'Greater Ex',
  },
  'Metadata/Items/Currency/CurrencyAddModToRare3': {
    name: 'Perfect Exalted Orb',
    shortName: 'Perfect Ex',
  },
  'Metadata/Items/Currency/CurrencyModValues': { name: 'Divine Orb', shortName: 'Divine' },
  'Metadata/Items/Currency/CurrencyRerollRare': { name: 'Chaos Orb', shortName: 'Chaos' },
  'Metadata/Items/Currency/CurrencyRerollRare2': {
    name: 'Greater Chaos Orb',
    shortName: 'Greater Chaos',
  },
  'Metadata/Items/Currency/CurrencyRerollRare3': {
    name: 'Perfect Chaos Orb',
    shortName: 'Perfect Chaos',
  },
  'Metadata/Items/Currency/CurrencyUpgradeMagicToRare': { name: 'Regal Orb', shortName: 'Regal' },
  'Metadata/Items/Currency/CurrencyUpgradeMagicToRare2': {
    name: 'Greater Regal Orb',
    shortName: 'Greater Regal',
  },
  'Metadata/Items/Currency/CurrencyUpgradeMagicToRare3': {
    name: 'Perfect Regal Orb',
    shortName: 'Perfect Regal',
  },
  'Metadata/Items/Currency/CurrencyAddModToMagic': {
    name: 'Orb of Augmentation',
    shortName: 'Augmentation',
  },
  'Metadata/Items/Currency/CurrencyAddModToMagic2': {
    name: 'Greater Orb of Augmentation',
    shortName: 'Greater Aug',
  },
  'Metadata/Items/Currency/CurrencyAddModToMagic3': {
    name: 'Perfect Orb of Augmentation',
    shortName: 'Perfect Aug',
  },
  'Metadata/Items/Currency/CurrencyUpgradeToMagic': {
    name: 'Orb of Transmutation',
    shortName: 'Transmutation',
  },
  'Metadata/Items/Currency/CurrencyUpgradeToMagic2': {
    name: 'Greater Orb of Transmutation',
    shortName: 'Greater Transmute',
  },
  'Metadata/Items/Currency/CurrencyUpgradeToMagic3': {
    name: 'Perfect Orb of Transmutation',
    shortName: 'Perfect Transmute',
  },
  'Metadata/Items/Currency/CurrencyUpgradeToRare': {
    name: 'Orb of Alchemy',
    shortName: 'Alchemy',
  },
  'Metadata/Items/Currency/CurrencyUpgradeRandomly': {
    name: 'Orb of Chance',
    shortName: 'Chance',
  },
  'Metadata/Items/Currency/CurrencyCorrupt': { name: 'Vaal Orb', shortName: 'Vaal' },
  'Metadata/Items/Currency/CurrencyRemoveMod': { name: 'Orb of Annulment', shortName: 'Annul' },
  'Metadata/Items/Currency/CurrencyDuplicate': {
    name: 'Mirror of Kalandra',
    shortName: 'Mirror',
  },
  'Metadata/Items/Currency/CurrencyIdentification': {
    name: 'Scroll of Wisdom',
    shortName: 'Wisdom',
  },
  'Metadata/Items/Currency/CurrencyArmourQuality': {
    name: "Armourer's Scrap",
    shortName: "Armourer's",
  },
  'Metadata/Items/Currency/CurrencyWeaponQuality': {
    name: "Blacksmith's Whetstone",
    shortName: 'Whetstone',
  },
  'Metadata/Items/Currency/CurrencyGemQuality': {
    name: "Gemcutter's Prism",
    shortName: 'GCP',
  },
  'Metadata/Items/Currency/CurrencyFlaskQuality': {
    name: "Glassblower's Bauble",
    shortName: 'Bauble',
  },
  'Metadata/Items/Currency/CurrencyMagicQuality': {
    name: "Arcanist's Etcher",
    shortName: 'Etcher',
  },
  'Metadata/Items/Currency/CurrencyAddEquipmentSocket': {
    name: "Artificer's Orb",
    shortName: "Artificer's",
  },
  'Metadata/Items/Currency/CurrencyAddSkillGemSocket3': {
    name: "Lesser Jeweller's Orb",
    shortName: "Lesser Jeweller's",
  },
  'Metadata/Items/Currency/CurrencyAddSkillGemSocket4': {
    name: "Greater Jeweller's Orb",
    shortName: "Greater Jeweller's",
  },
  'Metadata/Items/Currency/CurrencyAddSkillGemSocket5': {
    name: "Perfect Jeweller's Orb",
    shortName: "Perfect Jeweller's",
  },
}

const itemCache = new Map<string, FormattedItem>()

function detectCategory(metadataId: string): ItemCategory {
  if (
    metadataId.includes('/Pinnacle/') ||
    metadataId.includes('PinnacleKey') ||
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
  const known = KNOWN_ITEM_NAMES[metadataId]
  if (known) {
    const formatted: FormattedItem = {
      id: metadataId,
      name: known.name,
      shortName: known.shortName,
      category,
    }
    itemCache.set(metadataId, formatted)
    return formatted
  }

  const segments = metadataId.split('/')
  const rawSlug = segments[segments.length - 1] ?? metadataId
  const name = humanizeSlug(rawSlug)
  const formatted: FormattedItem = {
    id: metadataId,
    name,
    shortName: name,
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
