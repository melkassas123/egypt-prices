// Fetches the latest exchange rates and gold price, validates them,
// and writes data/latest.json + data/history.json.
//
// Never publishes bad numbers: every source is sanity-checked, each has a
// fallback, and if everything fails the previous good data is kept.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CURRENCIES } from './lib/currencies.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LATEST = path.join(ROOT, 'data', 'latest.json');
const HISTORY = path.join(ROOT, 'data', 'history.json');
const HISTORY_DAYS = 400;
const NEEDED = ['EGP', ...CURRENCIES.map((c) => c.code)];

async function getJSON(url, timeoutMs = 15000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'egypt-prices-site/1.0' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// ---------- validation ----------
function validateFx(usd) {
  for (const code of NEEDED) {
    const v = usd[code];
    if (!Number.isFinite(v) || v <= 0) throw new Error(`missing/invalid rate for ${code}`);
  }
  if (usd.EGP < 10 || usd.EGP > 1000) throw new Error(`USD/EGP out of range: ${usd.EGP}`);
  return usd;
}
function validateGold(xauUsd) {
  if (!Number.isFinite(xauUsd) || xauUsd < 500 || xauUsd > 50000) throw new Error(`gold out of range: ${xauUsd}`);
  return xauUsd;
}
function pick(rates) {
  const out = {};
  for (const code of NEEDED) out[code] = rates[code];
  return out;
}

// ---------- sources ----------
async function fxExchangeRateApi() {
  const j = await getJSON('https://open.er-api.com/v6/latest/USD');
  if (j.result !== 'success') throw new Error(`result=${j.result}`);
  return {
    source: 'exchangerate-api',
    updatedAt: new Date(j.time_last_update_unix * 1000).toISOString(),
    usd: validateFx(pick(j.rates)),
  };
}

let fawazCache = null;
async function fawazUsd() {
  if (fawazCache) return fawazCache;
  const urls = [
    'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json',
    'https://latest.currency-api.pages.dev/v1/currencies/usd.json',
  ];
  let lastErr;
  for (const u of urls) {
    try {
      const j = await getJSON(u);
      if (!j || typeof j.usd !== 'object' || !j.date) throw new Error('unexpected response');
      fawazCache = j;
      return fawazCache;
    } catch (e) {
      lastErr = e; // try the mirror
    }
  }
  throw lastErr;
}

async function fxFawaz() {
  const j = await fawazUsd();
  const upper = {};
  for (const [k, v] of Object.entries(j.usd)) upper[k.toUpperCase()] = v;
  return {
    source: 'fawazahmed0-currency-api',
    updatedAt: new Date(`${j.date}T00:00:00Z`).toISOString(),
    usd: validateFx(pick(upper)),
  };
}

async function goldGoldApi() {
  const j = await getJSON('https://api.gold-api.com/price/XAU');
  const price = Number(j.price);
  return {
    source: 'gold-api',
    updatedAt: j.updatedAt ? new Date(j.updatedAt).toISOString() : new Date().toISOString(),
    xauUsd: validateGold(price),
  };
}

async function goldFawaz() {
  const j = await fawazUsd();
  const ouncesPerUsd = Number(j.usd.xau);
  return {
    source: 'fawazahmed0-currency-api',
    updatedAt: new Date(`${j.date}T00:00:00Z`).toISOString(),
    xauUsd: validateGold(1 / ouncesPerUsd),
  };
}

async function firstWorking(label, fns) {
  for (const fn of fns) {
    try {
      const r = await fn();
      console.log(`✓ ${label}: ${r.source}`);
      return r;
    } catch (e) {
      console.warn(`✗ ${label}: ${fn.name} failed — ${e.message}`);
    }
  }
  return null;
}

async function readJSON(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function cairoDate(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(d); // YYYY-MM-DD
}

// ---------- bank buy/sell boards (public rate pages, read politely every run) ----------
const BROWSER_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const BANKS = [
  { id: 'cbe', name: 'البنك المركزي المصري', ref: true, urls: ['https://www.cbe.org.eg/en/economic-research/statistics/cbe-exchange-rates', 'https://www.cbe.org.eg/en/economic-research/statistics/exchange-rates'] },
  { id: 'banquemisr', name: 'بنك مصر', urls: ['https://www.banquemisr.com/en/Home/CAPITAL-MARKETS/Exchange-Rates-and-Currencies'] },
  { id: 'adib', name: 'مصرف أبوظبي الإسلامي', urls: ['https://www.adib.eg/Foreign-Currencies'] },
];
const BANK_CCY = { 'us dollar': 'USD', 'us dollars': 'USD', euro: 'EUR', 'pound sterling': 'GBP', 'sterling pound': 'GBP', 'british pound': 'GBP',
  'saudi riyal': 'SAR', 'saudi riyals': 'SAR', 'uae dirham': 'AED', 'emirati dirham': 'AED', 'kuwaiti dinar': 'KWD', 'kuwait dinar': 'KWD',
  'qatari riyal': 'QAR', 'qatar riyal': 'QAR', 'omani riyal': 'OMR', 'bahraini dinar': 'BHD', 'jordanian dinar': 'JOD', 'swiss franc': 'CHF',
  'canadian dollar': 'CAD', 'australian dollar': 'AUD', 'chinese yuan': 'CNY', 'chinese renminbi': 'CNY' };

async function getText(url, timeoutMs = 20000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': BROWSER_UA, 'Accept-Language': 'en,ar;q=0.8' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

// Reads every table row as plain-text cells, finds rows whose first cell is a known currency,
// and takes the first two non-zero numbers as buy / sell. Each value is checked against the market rate.
function parseBoard(html, mid) {
  const rates = {};
  for (const row of html.matchAll(/<tr[\s\S]*?<\/tr>/gi)) {
    const cells = [...row[0].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) =>
      c[1].replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim(),
    );
    if (cells.length < 3) continue;
    const code = BANK_CCY[cells[0].toLowerCase()];
    if (!code || rates[code] || !mid[code]) continue;
    const nums = cells.slice(1).map((c) => parseFloat(c.replace(/,/g, ''))).filter((n) => Number.isFinite(n) && n > 0);
    if (nums.length < 2) continue;
    const [buy, sell] = nums;
    const ok = sell >= buy && Math.abs(buy / mid[code] - 1) < 0.06 && Math.abs(sell / mid[code] - 1) < 0.06;
    if (ok) rates[code] = { buy, sell };
  }
  if (!rates.USD) throw new Error('no valid USD row found');
  return rates;
}

async function fetchBanks(fxUsd, prevBanks = {}) {
  const mid = {};
  for (const code of Object.values(BANK_CCY)) if (fxUsd[code]) mid[code] = fxUsd.EGP / fxUsd[code];
  const out = {};
  const now = new Date().toISOString();
  for (const b of BANKS) {
    let done = false;
    for (const url of b.urls) {
      try {
        const rates = parseBoard(await getText(url), mid);
        out[b.id] = { name: b.name, ref: !!b.ref, url, fetchedAt: now, rates };
        console.log(`✓ bank ${b.id}: ${Object.keys(rates).join(',')}  USD ${rates.USD.buy}/${rates.USD.sell}`);
        done = true;
        break;
      } catch (e) {
        console.warn(`✗ bank ${b.id} (${url}): ${e.message}`);
      }
    }
    // keep the last good board for up to 2 days if a bank's page is temporarily unreadable
    if (!done && prevBanks[b.id] && Date.now() - new Date(prevBanks[b.id].fetchedAt).getTime() < 48 * 3600e3) out[b.id] = prevBanks[b.id];
  }
  return out;
}

// ---------- main ----------
const prev = await readJSON(LATEST, null);
// Gold is checked every run (~15 min). Exchange-rate providers only update daily and ask for
// at most ~hourly requests, so currencies are re-checked once an hour.
const FX_EVERY_MS = 55 * 60 * 1000;
const onBackup = prev?.fx?.source !== 'fawazahmed0-currency-api'; // retry the main source every run while on the backup
const fxDue = !prev?.fx?.checkedAt || prev.fx.stale || onBackup || Date.now() - new Date(prev.fx.checkedAt).getTime() >= FX_EVERY_MS;
// Main source: fawazahmed0 currency API (CC0, no credit needed). Backup: ExchangeRate-API (needs a credit link,
// which the site shows automatically only while the backup is in use).
const fx = fxDue ? await firstWorking('exchange rates', [fxFawaz, fxExchangeRateApi]) : null;
if (!fxDue) console.log('· exchange rates: checked less than an hour ago, keeping them');
const gold = await firstWorking('gold', [goldGoldApi, goldFawaz]);

if (!fx && !prev?.fx) throw new Error('No exchange-rate data available and no previous data to fall back on.');
if (!gold && !prev?.gold) throw new Error('No gold data available and no previous data to fall back on.');

const now = new Date();
const latest = {
  fetchedAt: now.toISOString(),
  fx: fx ? { ...fx, checkedAt: now.toISOString() } : fxDue ? { ...prev.fx, stale: true } : prev.fx,
  gold: gold ?? { ...prev.gold, stale: true },
};
if (fx) delete latest.fx.stale;
if (gold) delete latest.gold.stale;

latest.banks = await fetchBanks(latest.fx.usd, prev?.banks || {});

await fs.mkdir(path.dirname(LATEST), { recursive: true });
await fs.writeFile(LATEST, JSON.stringify(latest, null, 2) + '\n');

// Daily snapshot (last value of each Cairo day) — used for "change vs yesterday".
if (fx || gold) {
  const history = await readJSON(HISTORY, { days: {} });
  history.days[cairoDate(now)] = { usd: latest.fx.usd, xauUsd: latest.gold.xauUsd };
  const keep = Object.keys(history.days).sort().slice(-HISTORY_DAYS);
  history.days = Object.fromEntries(keep.map((k) => [k, history.days[k]]));
  await fs.writeFile(HISTORY, JSON.stringify(history) + '\n');
}

console.log(`USD/EGP=${latest.fx.usd.EGP}  XAU/USD=${latest.gold.xauUsd}${latest.fx.stale || latest.gold.stale ? '  (some data stale — kept previous values)' : ''}`);
