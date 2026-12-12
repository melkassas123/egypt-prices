// Reads a bank's public rates page (HTML) and extracts buy/sell per currency.
// Works on plain HTML tables: every row is turned into text cells; a row counts if one of its first
// two cells names a currency and it has at least two prices. buy = lower, sell = higher of the first two
// non-zero prices. Every value must be within ±6% of the market rate, so a misread page can't publish nonsense.
const CCY_PATTERNS = [
  ['USD', /(^|[^a-z])usd([^a-z]|$)|(^|[^a-z])us ?dollars?|u\.s\.? dollar|american dollar|دولار امريكي|دولار أمريكي|الدولار الامريكي|الدولار الأمريكي/],
  ['EUR', /(^|[^a-z])eur([^a-z]|$)|euro|يورو/],
  ['GBP', /(^|[^a-z])gbp([^a-z]|$)|sterling|british pound|استرليني|إسترليني/],
  ['SAR', /(^|[^a-z])sar([^a-z]|$)|saudi|سعودي/],
  ['AED', /(^|[^a-z])aed([^a-z]|$)|emirat|uae|اماراتي|إماراتي/],
  ['KWD', /(^|[^a-z])kwd([^a-z]|$)|kuwait|كويتي/],
  ['QAR', /(^|[^a-z])qar([^a-z]|$)|qatar|قطري/],
  ['OMR', /(^|[^a-z])omr([^a-z]|$)|oman|عماني/],
  ['BHD', /(^|[^a-z])bhd([^a-z]|$)|bahrain|بحريني/],
  ['JOD', /(^|[^a-z])jod([^a-z]|$)|jordan|اردني|أردني/],
  ['CHF', /(^|[^a-z])chf([^a-z]|$)|swiss|سويسري/],
  ['CAD', /(^|[^a-z])cad([^a-z]|$)|canad|كندي/],
  ['AUD', /(^|[^a-z])aud([^a-z]|$)|austral|استرالي|أسترالي/],
  ['CNY', /(^|[^a-z])cny([^a-z]|$)|yuan|renminbi|يوان/],
];
export function currencyOf(text) {
  const t = text.toLowerCase();
  for (const [code, re] of CCY_PATTERNS) if (re.test(t)) return code;
  return null;
}
const cellText = (h) => h.replace(/<img[^>]*alt="([^"]*)"[^>]*>/gi, ' $1 ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

export function parseBoard(html, mid) {
  const rates = {};
  for (const row of html.matchAll(/<tr[\s\S]*?<\/tr>/gi)) {
    const cells = [...row[0].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => cellText(c[1]));
    if (cells.length < 3) continue;
    let at = -1, code = null;
    for (let i = 0; i < Math.min(2, cells.length); i++) {
      code = currencyOf(cells[i]);
      if (code) { at = i; break; }
    }
    if (!code || rates[code] || !mid[code]) continue;
    const nums = cells.slice(at + 1).map((c) => parseFloat(c.replace(/,/g, ''))).filter((n) => Number.isFinite(n) && n > 0);
    if (nums.length < 2) continue;
    const buy = Math.min(nums[0], nums[1]), sell = Math.max(nums[0], nums[1]);
    if (sell === buy) continue; // two equal numbers usually means two 'buy' columns — don't guess
    const near = (v) => Math.abs(v / mid[code] - 1) < 0.06;
    if (near(buy) && near(sell)) rates[code] = { buy, sell };
  }
  return rates;
}
