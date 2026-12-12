// Currencies shown on the site, in display order.
// `unit` = how many units the price is quoted for (e.g. 100 Japanese yen).
export const CURRENCIES = [
  { code: 'USD', cc: 'us', slug: 'usd', name: 'الدولار الأمريكي', short: 'دولار', flag: '🇺🇸', unit: 1 },
  { code: 'EUR', cc: 'eu', slug: 'eur', name: 'اليورو', short: 'يورو', flag: '🇪🇺', unit: 1 },
  { code: 'SAR', cc: 'sa', slug: 'sar', name: 'الريال السعودي', short: 'ريال سعودي', flag: '🇸🇦', unit: 1 },
  { code: 'AED', cc: 'ae', slug: 'aed', name: 'الدرهم الإماراتي', short: 'درهم إماراتي', flag: '🇦🇪', unit: 1 },
  { code: 'KWD', cc: 'kw', slug: 'kwd', name: 'الدينار الكويتي', short: 'دينار كويتي', flag: '🇰🇼', unit: 1 },
  { code: 'GBP', cc: 'gb', slug: 'gbp', name: 'الجنيه الإسترليني', short: 'جنيه إسترليني', flag: '🇬🇧', unit: 1 },
  { code: 'QAR', cc: 'qa', slug: 'qar', name: 'الريال القطري', short: 'ريال قطري', flag: '🇶🇦', unit: 1 },
  { code: 'OMR', cc: 'om', slug: 'omr', name: 'الريال العماني', short: 'ريال عماني', flag: '🇴🇲', unit: 1 },
  { code: 'BHD', cc: 'bh', slug: 'bhd', name: 'الدينار البحريني', short: 'دينار بحريني', flag: '🇧🇭', unit: 1 },
  { code: 'JOD', cc: 'jo', slug: 'jod', name: 'الدينار الأردني', short: 'دينار أردني', flag: '🇯🇴', unit: 1 },
  { code: 'CNY', cc: 'cn', slug: 'cny', name: 'اليوان الصيني', short: 'يوان صيني', flag: '🇨🇳', unit: 1 },
  { code: 'TRY', cc: 'tr', slug: 'try', name: 'الليرة التركية', short: 'ليرة تركية', flag: '🇹🇷', unit: 1 },
  { code: 'CAD', cc: 'ca', slug: 'cad', name: 'الدولار الكندي', short: 'دولار كندي', flag: '🇨🇦', unit: 1 },
  { code: 'AUD', cc: 'au', slug: 'aud', name: 'الدولار الأسترالي', short: 'دولار أسترالي', flag: '🇦🇺', unit: 1 },
  { code: 'CHF', cc: 'ch', slug: 'chf', name: 'الفرنك السويسري', short: 'فرنك سويسري', flag: '🇨🇭', unit: 1 },
  { code: 'JPY', cc: 'jp', slug: 'jpy', name: 'الين الياباني', short: 'ين ياباني', flag: '🇯🇵', unit: 100 },
];

export const EGP = { code: 'EGP', cc: 'eg', name: 'الجنيه المصري', short: 'جنيه', flag: '🇪🇬', unit: 1 };

// Gold karats shown, as fraction of pure (24k) gold.
export const KARATS = [
  { k: 24, label: 'عيار 24' },
  { k: 22, label: 'عيار 22' },
  { k: 21, label: 'عيار 21' },
  { k: 18, label: 'عيار 18' },
  { k: 14, label: 'عيار 14' },
];

export const TROY_OUNCE_GRAMS = 31.1034768;
export const GOLD_POUND_GRAMS = 8; // الجنيه الذهب = 8 جرام عيار 21
