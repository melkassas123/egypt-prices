// Egyptian market (الصاغة) gold prices, read from public price pages.
// Each parser returns { sell, buy } for one gram of 21-karat gold in EGP:
//   sell = what a shop sells to you for (the higher number), buy = what a shop pays you.
// Other karats in Egypt are priced from 21-karat by purity (24 = 21 × 24/21, and so on).

const AR_DIGITS = /[٠-٩]/g;
const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

export function pageText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(AR_DIGITS, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[‎‏‪-‮]/g, '')
    .replace(/\s+/g, ' ');
}

const num = (s) => Number(String(s).replace(/,/g, ''));
const N = '(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d{3,6}(?:\\.\\d+)?)';

function pair(a, b) {
  const x = num(a), y = num(b);
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('numbers not found');
  return { sell: Math.max(x, y), buy: Math.min(x, y) };
}

// "آخر تحديث: 12 ديسمبر 2026" → reject pages whose own date is more than 3 days old
function checkPageDate(text, now) {
  const m = text.match(new RegExp(`آخر تحديث[^\\d]{0,30}(\\d{1,2})\\s+(${AR_MONTHS.join('|')})\\s+(\\d{4})`));
  if (!m) return;
  const d = Date.UTC(+m[3], AR_MONTHS.indexOf(m[2]), +m[1], 12);
  if (Math.abs(now - d) > 3.5 * 864e5) throw new Error(`page date is old: ${m[1]} ${m[2]} ${m[3]}`);
}

export const LOCAL_GOLD_SOURCES = [
  {
    id: 'isagha',
    url: 'https://market.isagha.com/prices',
    parse(html, now) {
      const t = pageText(html);
      checkPageDate(t, now);
      const m = t.match(new RegExp(`عيار 21\\s*[▲▼]?\\s*شراء\\s*${N}\\s*ج\\.م\\s*بيع\\s*${N}`));
      if (!m) throw new Error('21k row not found');
      return pair(m[1], m[2]);
    },
  },
  {
    id: 'edahab',
    url: 'https://edahabapp.com/',
    parse(html) {
      const t = pageText(html);
      const m = t.match(new RegExp(`الذهب عيار 21\\s*${N}\\s*جنيه\\s*${N}\\s*جنيه`)) || t.match(new RegExp(`عيار 21[^]{0,120}?بيع\\s*${N}\\s*شراء\\s*${N}`));
      if (!m) throw new Error('21k row not found');
      return pair(m[1], m[2]);
    },
  },
  {
    id: 'masrawy',
    url: 'https://www.masrawy.com/Gold',
    parse(html, now) {
      const t = pageText(html);
      checkPageDate(t, now);
      const m = t.match(new RegExp(`سعر الذهب عيار 21\\s*${N}\\s*${N}`));
      if (!m) throw new Error('21k row not found');
      return pair(m[1], m[2]);
    },
  },
];

// Keep only sane readings, then take the median of what's left.
// intl21 = international price of a gram of 21k at the official dollar rate.
export function combineLocal(readings, intl21) {
  const ok = readings.filter(({ sell, buy }) =>
    Number.isFinite(sell) && Number.isFinite(buy) &&
    sell >= intl21 * 0.9 && sell <= intl21 * 1.3 &&
    buy <= sell && (sell - buy) / sell <= 0.03);
  if (!ok.length) return null;
  const median = (xs) => {
    const s = [...xs].sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  return { sell21: median(ok.map((r) => r.sell)), buy21: median(ok.map((r) => r.buy)), used: ok.map((r) => r.id) };
}
