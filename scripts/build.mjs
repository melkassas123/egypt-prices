// Builds the static site into dist/ from data/latest.json, data/history.json and data/manual.json.
// Usage: node scripts/build.mjs [--preview]
//   --preview  shows ad placeholders and uses explicit index.html links (for local viewing)
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { CURRENCIES, EGP, KARATS, TROY_OUNCE_GRAMS, GOLD_POUND_GRAMS } from './lib/currencies.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const PREVIEW = process.argv.includes('--preview');

const readJSON = async (p, fb) => {
  try {
    return JSON.parse(await fs.readFile(path.join(ROOT, p), 'utf8'));
  } catch (e) {
    if (fb !== undefined) return fb;
    throw e;
  }
};
const config = await readJSON('site.config.json');
const latest = await readJSON('data/latest.json');
const history = await readJSON('data/history.json', { days: {} });
const manual = await readJSON('data/manual.json');

const SITE_URL = config.siteUrl.replace(/\/+$/, '');
const BASE_PATH = new URL(SITE_URL + '/').pathname; // "/" or "/repo/"
const now = new Date();

// ---------------------------------------------------------------- helpers
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const nf = {};
const fmt = (n, d = 2) => (nf[d] ??= new Intl.NumberFormat('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })).format(n);
const fmtP = (n) => fmt(n, Number.isInteger(n) ? 0 : 1); // smart format for prices like 24.5 / 300
const cairoDay = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(d);
const arDateTime = (d) =>
  new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
    timeZone: 'Africa/Cairo', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit',
  }).format(d);
const arDate = (d) =>
  new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(d);
const arShortDate = (d) => new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'long', year: 'numeric' }).format(d);
const arMonth = (ym) => new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(ym + '-15T12:00:00Z'));
const dayDate = (ymd) => new Date(ymd + 'T12:00:00Z');

// ---------------------------------------------------------------- prices
const egpPer = (code, usd) => (code === 'EGP' ? 1 : usd.EGP / usd[code]);
const goldGram = (xauUsd, usd, k) => ((xauUsd * usd.EGP) / TROY_OUNCE_GRAMS) * (k / 24);

// Gold shows the Egyptian market (الصاغة) price when we have a recent reading of it; if the last reading is
// older, an estimate (international price + the last known local premium); with no reading at all, the
// international price at the official dollar rate. Karats are priced from 21k by purity, as shops do.
const LOCAL_FRESH_MS = 3 * 3600e3;
const LOCAL_ESTIMATE_MS = 7 * 864e5;
const gl = latest.goldLocal;
const glAgeMs = gl ? new Date(latest.fetchedAt) - new Date(gl.fetchedAt) : Infinity;
const goldMode = !gl ? 'intl' : glAgeMs <= LOCAL_FRESH_MS ? 'local' : glAgeMs <= LOCAL_ESTIMATE_MS ? 'estimate' : 'intl';
const buyRatio = gl ? gl.buy21 / gl.sell21 : 1;

function snapshot(usd, xauUsd, sell21 = null) {
  const rates = { EGP: 1 };
  for (const c of CURRENCIES) rates[c.code] = egpPer(c.code, usd);
  const intl21 = goldGram(xauUsd, usd, 21);
  const s21 = sell21 ?? intl21;
  const b21 = sell21 ? s21 * buyRatio : s21;
  const gold = {};
  for (const { k } of KARATS) {
    gold[k] = (s21 * k) / 21; // what a shop sells a gram for (no workmanship)
    gold['b' + k] = (b21 * k) / 21; // what a shop pays for a gram
  }
  gold.pound = s21 * GOLD_POUND_GRAMS;
  gold.bpound = b21 * GOLD_POUND_GRAMS;
  gold.ounceEgp = xauUsd * usd.EGP;
  gold.ounceUsd = xauUsd;
  gold.intl21 = intl21; // international price of a gram of 21k at the official dollar rate
  gold.premiumPct = (s21 / intl21 - 1) * 100; // how far the local market is above (+) or below (−) it
  gold.premiumEgp = s21 - intl21;
  gold.goldUsd = (s21 / intl21) * usd.EGP; // the dollar rate the local gold price implies
  gold.local = sell21 ? 1 : 0;
  return { rates, gold };
}
const round = (obj, dp = 6) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, +v.toFixed(dp)]));

const curIntl21 = goldGram(latest.gold.xauUsd, latest.fx.usd, 21);
const curSell21 = goldMode === 'local' ? gl.sell21 : goldMode === 'estimate' ? curIntl21 * (1 + gl.premium) : null;
const cur = snapshot(latest.fx.usd, latest.gold.xauUsd, curSell21);
const today = cairoDay(now);
const prevKey = Object.keys(history.days).filter((d) => d < today).sort().pop();
const pd = prevKey ? history.days[prevKey] : null;
// Compare like with like: yesterday's local price if we have it, else yesterday's international price + today's premium
const prevSell21 = !pd || !curSell21 ? null : pd.g21 ?? goldGram(pd.xauUsd, pd.usd, 21) * (curSell21 / curIntl21);
const prev = pd ? snapshot(pd.usd, pd.xauUsd, prevSell21) : null;
const yesterdayKey = cairoDay(new Date(now.getTime() - 864e5));
const prevLabel = prevKey === yesterdayKey ? 'عن أمس' : prevKey ? `عن ${arShortDate(dayDate(prevKey))}` : '';

const fetchedAt = new Date(latest.fetchedAt);
const stale = !PREVIEW && (latest.fx.stale || latest.gold.stale || now - fetchedAt > 6 * 3600e3);

// Values that the browser can refresh live: kind r = EGP per currency unit, ri = currency per EGP, g = gold
const valueOf = (snap, kind, key, mult = 1) =>
  kind === 'r' ? snap.rates[key] * mult : kind === 'ri' ? mult / snap.rates[key] : snap.gold[key] * mult;
const B = (kind, key, d, mult = 1) => ` data-b="${kind}:${key}:${d}:${mult}"`;

// Change chip vs the previous day. mode: full (with words) | compact (arrow + numbers) | mini (percent only)
function chip(bind, d, mode = 'compact') {
  const attr = bind ? ` data-c="${bind.kind}:${bind.key}:${d}:${bind.mult ?? 1}:${mode}"` : '';
  if (!bind || !prev) return mode === 'mini' ? `<span class="chg flat"${attr}>—</span>` : `<span class="chg flat"${attr}>&nbsp;</span>`;
  const c = valueOf(cur, bind.kind, bind.key, bind.mult ?? 1);
  const p = valueOf(prev, bind.kind, bind.key, bind.mult ?? 1);
  const diff = c - p;
  const pct = (diff / p) * 100;
  const label = mode === 'full' ? ' ' + prevLabel : '';
  if (Math.abs(pct) < 0.005) return `<span class="chg flat"${attr}>${mode === 'mini' ? '0.00%' : 'ثابت' + label}</span>`;
  const up = diff > 0;
  const arrow = `<span aria-hidden="true">${up ? '▲' : '▼'}</span>`;
  const verb = up ? 'ارتفع' : 'انخفض';
  if (mode === 'mini') return `<span class="chg ${up ? 'up' : 'down'}"${attr}>${arrow} <span class="sr-only">${verb}</span><bdi>${fmt(Math.abs(pct), 2)}%</bdi></span>`;
  return `<span class="chg ${up ? 'up' : 'down'}"${attr}>${arrow} ${mode === 'full' ? verb : `<span class="sr-only">${verb}</span>`} <bdi>${fmt(Math.abs(diff), d)}</bdi> <bdi>(${fmt(Math.abs(pct), 2)}%)</bdi>${label}</span>`;
}

// ---------------------------------------------------------------- assets (hashed for cache busting)
const css = await fs.readFile(path.join(ROOT, 'src/assets/style.css'), 'utf8');
const js = await fs.readFile(path.join(ROOT, 'src/assets/app.js'), 'utf8');
const ver = crypto.createHash('sha1').update(css + js).digest('hex').slice(0, 8);

// ---------------------------------------------------------------- page chrome
const ads = config.adsense || {};
const pubId = (ads.client || '').trim();

function adSlot(position) {
  const slot = position === 'top' ? ads.slotTop : ads.slotBottom;
  if (pubId && slot) {
    return `<aside class="ad-slot ad-${position}" aria-label="إعلان"><span class="ad-label">إعلان</span>
<ins class="adsbygoogle" style="display:block" data-ad-client="${esc(pubId)}" data-ad-slot="${esc(slot)}" data-ad-format="horizontal" data-full-width-responsive="true"></ins>
<script>(adsbygoogle=window.adsbygoogle||[]).push({});</script></aside>`;
  }
  if (PREVIEW) return `<aside class="ad-slot ad-${position} ad-placeholder" aria-label="إعلان"><span>مساحة إعلانية</span><small>يظهر هنا إعلان جوجل بعد تفعيل AdSense</small></aside>`;
  return '';
}

const NAV = [
  ['', 'الرئيسية'],
  ['usd/', 'الدولار'],
  ['banks/', 'البنوك'],
  ['gold/', 'الذهب'],
  ['fuel/', 'البنزين'],
  ['economy/', 'الاقتصاد'],
];

function layout({ pathKey, title, description, body, live = false, depth = pathKey ? pathKey.split('/').filter(Boolean).length : 0 }) {
  const p = depth ? '../'.repeat(depth) : './';
  const link = (to) => p + to + (PREVIEW ? 'index.html' : '');
  const canonical = `${SITE_URL}/${pathKey}`;
  const nav = NAV.map(([to, label]) => `<a href="${link(to)}"${to === pathKey ? ' aria-current="page"' : ''}>${label}</a>`).join('');
  const ld = { '@context': 'https://schema.org', '@type': 'WebSite', name: config.siteName, alternateName: config.siteNameLatin, url: SITE_URL + '/', inLanguage: 'ar-EG' };
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
${PREVIEW ? `<meta name="claude:search" content="Preview of an Arabic website showing the US dollar, other currencies, gold, fuel prices and inflation in Egypt. Visitors read today's rates, convert currencies, see the gold equivalent of an amount, and calculate fuel costs. Mobile-first layout with teal header, price cards, rate tables and placeholder ad spaces at the top and bottom.">` : ''}
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(canonical)}">
<meta property="og:type" content="website">
<meta property="og:locale" content="ar_EG">
<meta property="og:site_name" content="${esc(config.siteName)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:image" content="${esc(SITE_URL)}/assets/icons/og.jpg">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#0f766e">
<link rel="icon" href="${p}assets/icons/icon.svg" type="image/svg+xml">
<link rel="icon" href="${p}assets/icons/icon-192.png" type="image/png" sizes="192x192">
<link rel="apple-touch-icon" href="${p}assets/icons/icon-192.png">
<link rel="manifest" href="${p}manifest.webmanifest">
<link rel="preload" href="${p}assets/fonts/cairo-arabic-700.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${p}assets/style.css?v=${ver}">
${pubId ? `<meta name="google-adsense-account" content="${esc(pubId)}">\n<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${esc(pubId)}" crossorigin="anonymous"></script>` : ''}
${config.googleAnalyticsId ? `<script async src="https://www.googletagmanager.com/gtag/js?id=${esc(config.googleAnalyticsId)}"></script>\n<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${esc(config.googleAnalyticsId)}');</script>` : ''}
<script type="application/ld+json">${JSON.stringify(ld)}</script>
</head>
<body>
<header class="site-header">
  <div class="wrap header-row">
    <a class="brand" href="${link('')}"><img src="${p}assets/icons/icon.svg" alt="" width="32" height="32"><span>${esc(config.siteName)}</span></a>
    <div class="nav-wrap"><nav class="nav" aria-label="الأقسام">${nav}</nav></div>
  </div>
</header>
<div class="wrap">
${adSlot('top')}
${stale ? `<p class="notice">تعذّر تحديث بعض الأسعار مؤخرًا، والأسعار المعروضة هي آخر أسعار متاحة.</p>` : ''}
<main>
${body(link, p)}
</main>
${adSlot('bottom')}
</div>
<footer class="site-footer">
  <div class="wrap">
    <nav class="footer-nav"><a href="${link('')}">الرئيسية</a><a href="${link('banks/')}">الدولار في البنوك</a><a href="${link('gold/')}">أسعار الذهب</a><a href="${link('gold-shop/')}">الذهب بالمصنعية</a><a href="${link('fuel/')}">أسعار البنزين</a><a href="${link('economy/')}">التضخم والفائدة</a><a href="${link('about/')}">عن الموقع</a><a href="${link('privacy/')}">سياسة الخصوصية</a><a href="${link('contact/')}">تواصل معنا</a></nav>
${latest.fx.source === 'exchangerate-api' ? `    <p class="sources"><a href="https://www.exchangerate-api.com" rel="noopener">Rates By Exchange Rate API</a></p>\n` : ''}    <p>الأسعار المعروضة استرشادية للمعلومة فقط، وليست نصيحة مالية أو استثمارية.</p>
    <p>© ${now.getFullYear()} ${esc(config.siteName)}</p>
  </div>
</footer>
${live ? `<script>window.__DATA__=${JSON.stringify({ ...clientData, dataUrl: p + 'data.json' })}</script>` : ''}
<script src="${p}assets/app.js?v=${ver}" defer></script>
</body>
</html>
`;
}

// ---------------------------------------------------------------- shared data + sections
const allCurrencies = [EGP, ...CURRENCIES];
const clientData = {
  fetchedAt: latest.fetchedAt,
  rates: round(cur.rates),
  gold: round(cur.gold, 4),
  prev: prev ? { rates: round(prev.rates), gold: round(prev.gold, 4) } : null,
  prevLabel,
  names: Object.fromEntries(allCurrencies.map((c) => [c.code, c.short])),
  banks: Object.fromEntries(Object.entries(latest.banks || {}).filter(([, b]) => now - new Date(b.fetchedAt) < 48 * 3600e3).map(([id, b]) => [id, { name: b.name, ref: !!b.ref, fetchedAt: b.fetchedAt, rates: b.rates }])),
};

const updatedLine = () =>
  `<p class="updated">آخر تحديث: <time datetime="${latest.fetchedAt}" data-ts="${latest.fetchedAt}">${esc(arDateTime(fetchedAt))}</time> بتوقيت القاهرة <span class="ago" data-ago="${latest.fetchedAt}"></span>${prev ? ` · الأسهم توضح التغيّر ${prevLabel}` : ''}</p>`;

// bind = { kind, key, mult } makes the number refresh live in the browser
function priceCard({ label, value, unit, d = 2, bind, href, accent = '', chipMode = 'compact', sub = '' }) {
  const v = bind ? valueOf(cur, bind.kind, bind.key, bind.mult ?? 1) : value;
  const inner = `<span class="pc-label">${label}</span>
<span class="pc-value"><bdi${bind ? B(bind.kind, bind.key, d, bind.mult ?? 1) : ''}>${fmt(v, d)}</bdi> <small>${unit}</small></span>
${sub ? `<span class="pc-sub">${sub}</span>` : bind ? chip(bind, d, chipMode) : ''}`;
  return href ? `<a class="price-card ${accent}" href="${href}">${inner}</a>` : `<div class="price-card ${accent}">${inner}</div>`;
}

// How the Egyptian gold price compares with the international one (same wording as premLine() in app.js)
function premLine(g) {
  const p = g.premiumPct, a = Math.abs(p);
  if (a < 0.5) return `سعر الذهب في مصر <strong>قريب من السعر العالمي</strong> (الفرق <bdi>${fmt(a, 1)}%</bdi>).`;
  return `سعر الذهب في مصر <strong>${p > 0 ? 'أعلى' : 'أقل'} من السعر العالمي <span class="nw">بـ <bdi>${fmt(a, 1)}%</bdi></span></strong>، يعني <bdi>${fmt(Math.abs(g.premiumEgp), 0)}</bdi> جنيه ${p > 0 ? 'زيادة' : 'أقل'} في جرام عيار 21.`;
}
const premDiff = (g) => `<bdi>${g.premiumEgp >= 0 ? '+' : '−'}${fmt(Math.abs(g.premiumEgp), 0)}</bdi> جنيه <bdi>(${g.premiumPct >= 0 ? '+' : '−'}${fmt(Math.abs(g.premiumPct), 1)}%)</bdi>`;
const glHours = Math.max(1, Math.round(glAgeMs / 3600e3));
const estimateNote = goldMode === 'estimate' ? `<p class="note warn">آخر سعر وصلنا من الصاغة كان من ${glHours < 48 ? `${glHours} ساعة` : `${Math.round(glHours / 24)} يوم`}، فالأسعار دي تقديرية: السعر العالمي + فرق السوق المصري وقتها.</p>` : '';
const goldSourceNote = goldMode === 'intl'
  ? `الأسعار محسوبة من السعر العالمي للأوقية (<bdi${B('g', 'ounceUsd', 2)}>${fmt(cur.gold.ounceUsd)}</bdi> دولار) وسعر الدولار (<bdi${B('r', 'USD', 2)}>${fmt(cur.rates.USD)}</bdi> جنيه)، ولا تشمل المصنعية أو الدمغة.`
  : 'الأسعار حسب سوق الصاغة في مصر (متوسط الأسعار المعلنة من أكثر من مصدر)، ولا تشمل المصنعية أو الدمغة.';

// Gold page: local market vs international price, explained
function premCard(link) {
  if (goldMode === 'intl') return '';
  return `<section class="card prem-card" id="prem" aria-labelledby="prem-h">
  <h2 id="prem-h">الصاغة مقابل السعر العالمي</h2>
  <dl class="sr-list prem-list">
    <div><dt>جرام 21 في الصاغة</dt><dd><bdi${B('g', 21, 0)}>${fmt(cur.gold[21], 0)}</bdi> جنيه</dd></div>
    <div><dt>جرام 21 بالسعر العالمي ودولار البنك</dt><dd><bdi${B('g', 'intl21', 0)}>${fmt(cur.gold.intl21, 0)}</bdi> جنيه</dd></div>
    <div class="sr-total"><dt>الفرق</dt><dd data-prem="diff">${premDiff(cur.gold)}</dd></div>
  </dl>
  <p class="note">بمعنى تاني: الصاغة بتسعّر الذهب على دولار حوالي <strong><bdi${B('g', 'goldUsd', 2)}>${fmt(cur.gold.goldUsd)}</bdi> جنيه</strong>، بينما دولار البنك <strong><bdi${B('r', 'USD', 2)}>${fmt(cur.rates.USD)}</bdi> جنيه</strong>. الفرق ده بيتغير حسب العرض والطلب على الذهب في مصر.</p>
  <p class="note">السعر العالمي للأوقية: <bdi${B('g', 'ounceUsd', 2)}>${fmt(cur.gold.ounceUsd)}</bdi> دولار.</p>
  ${estimateNote}
</section>`;
}

// Gold page: shop sell / buy prices per karat
function buySellTable() {
  if (goldMode === 'intl') return '';
  const rows = KARATS.map(({ k, label }) => `<tr${k === 21 ? ' class="hl"' : ''}><td>${label}</td><td class="num"><bdi${B('g', k, 0)}>${fmt(cur.gold[k], 0)}</bdi></td><td class="num"><bdi${B('g', 'b' + k, 0)}>${fmt(cur.gold['b' + k], 0)}</bdi></td></tr>`).join('') +
    `<tr><td>الجنيه الذهب</td><td class="num"><bdi${B('g', 'pound', 0)}>${fmt(cur.gold.pound, 0)}</bdi></td><td class="num"><bdi${B('g', 'bpound', 0)}>${fmt(cur.gold.bpound, 0)}</bdi></td></tr>`;
  return `<section class="card" aria-labelledby="bs-h">
  <h2 id="bs-h">سعر البيع والشراء في الصاغة</h2>
  <table class="rates-table bs-table"><thead><tr><th scope="col">العيار</th><th scope="col" class="num">لو هتشتري</th><th scope="col" class="num">لو هتبيع</th></tr></thead><tbody>${rows}</tbody></table>
  <p class="note">«لو هتشتري» هو سعر الجرام اللي بيبيع بيه الصايغ من غير مصنعية. «لو هتبيع» هو اللي بياخده منك لما تبيع ذهبك.</p>
</section>`;
}

// Under the converter: the amount in grams of 21k gold, or (for small amounts) one gram's price in that currency
// Real flag images (the same on every phone and computer; emoji flags don't show on many devices)
const flagImg = (c, link) => `<img class="flag" src="${link('').replace(/index\.html$/, '')}assets/flags/${c.cc}.svg" alt="" width="24" height="18" loading="lazy" decoding="async">`;

const goldHint = (amount, fromCode) => {
  const g = (amount * cur.rates[fromCode]) / cur.gold[21];
  if (g >= 1) return `يعادل تقريبًا <strong><bdi>${fmt(g, g < 10 ? 2 : 1)}</bdi> جرام ذهب عيار 21</strong>`;
  const gramPrice = cur.gold[21] / cur.rates[fromCode];
  const name = allCurrencies.find((c) => c.code === fromCode).short;
  return `جرام الذهب عيار 21 = <strong><bdi>${fmt(gramPrice, gramPrice >= 1000 ? 0 : 2)}</bdi> ${name}</strong>`;
};

function converter(fromCode = 'USD', toCode = 'EGP', amount = 1) {
  const opts = (sel) =>
    allCurrencies.map((c) => `<option value="${c.code}"${c.code === sel ? ' selected' : ''}>${c.flag} ${c.name} (${c.code})</option>`).join('');
  const result = (amount * cur.rates[fromCode]) / cur.rates[toCode];
  const fromC = allCurrencies.find((c) => c.code === fromCode);
  const toC = allCurrencies.find((c) => c.code === toCode);
  return `<section class="card converter" id="converter" aria-labelledby="conv-h">
${secHead('conv-h', 'calc', 't-brand', 'محوّل العملات', '', '')}
<label class="field"><span>المبلغ</span><input id="conv-amount" type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" value="${amount}" aria-label="المبلغ"></label>
<div class="conv-row">
  <label class="field f-from"><span>من</span><select id="conv-from">${opts(fromCode)}</select></label>
  <button type="button" id="conv-swap" class="swap" aria-label="بدّل العملتين">⇄</button>
  <label class="field f-to"><span>إلى</span><select id="conv-to">${opts(toCode)}</select></label>
</div>
<div class="conv-out">
<p class="conv-result" id="conv-result" aria-live="polite"><bdi>${fmt(amount, amount % 1 ? 2 : 0)}</bdi> ${fromC.short} = <strong><bdi>${fmt(result, result < 0.01 ? 4 : 2)}</bdi> ${toC.short}</strong></p>
<p class="conv-hint" id="conv-gold">${goldHint(amount, fromCode)}</p>
</div>
</section>`;
}

function goldGrid(link, { full = false } = {}) {
  const karats = full ? KARATS : KARATS.filter((x) => [24, 21, 18].includes(x.k));
  const cards = karats
    .map(({ k, label }) => priceCard({ label: `جرام ${label}`, unit: 'جنيه', d: 0, bind: { kind: 'g', key: k }, accent: k === 21 ? 'gold hl' : 'gold' }))
    .join('');
  const pound = priceCard({ label: 'الجنيه الذهب', unit: 'جنيه', d: 0, bind: { kind: 'g', key: 'pound' }, accent: 'gold' });
  const extra = full
    ? priceCard({ label: 'الأوقية عالميًا بالجنيه', unit: 'جنيه', d: 0, bind: { kind: 'g', key: 'ounceEgp' }, accent: 'gold' }) +
      priceCard({ label: 'الأوقية عالميًا بالدولار', unit: 'دولار', d: 2, bind: { kind: 'g', key: 'ounceUsd' }, accent: 'gold' })
    : '';
  return `<div class="grid quad">${cards}${pound}${extra}</div>`;
}

// Eye-catching card that sends people to the gold-shop calculator, with a real example from today's price
const ICON_RECEIPT = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 16H8"/><path d="M14 8H8"/><path d="M16 12H8"/><path d="M4 3a1 1 0 0 1 1-1 1.3 1.3 0 0 1 .7.2l.933.6a1.3 1.3 0 0 0 1.4 0l.934-.6a1.3 1.3 0 0 1 1.4 0l.933.6a1.3 1.3 0 0 0 1.4 0l.933-.6a1.3 1.3 0 0 1 1.4 0l.934.6a1.3 1.3 0 0 0 1.4 0l.933-.6A1.3 1.3 0 0 1 19 2a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1 1.3 1.3 0 0 1-.7-.2l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.934.6a1.3 1.3 0 0 1-1.4 0l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-1.4 0l-.934-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-.7.2 1 1 0 0 1-1-1z"/></svg>`;
function shopCta(link) {
  return `<a class="cta-shop" href="${link('gold-shop/')}">
  <span class="cta-ic">${ICON_RECEIPT}</span>
  <span class="cta-txt"><strong>الصايغ قالك سعر؟ اعرف بتدفع كام زيادة</strong></span>
  <span class="cta-go">احسبها<span aria-hidden="true"> ←</span></span>
</a>`;
}

function ratesTable(link, exclude = null, limit = 0) {
  const list = CURRENCIES.filter((c) => c.code !== exclude);
  const rows = list
    .map(
      (c, i) => `<tr${limit && i >= limit ? ' class="more"' : ''}>
<td><a href="${link(c.slug + '/')}">${flagImg(c, link)}${c.name}${c.unit > 1 ? ` <small>(لكل ${c.unit})</small>` : ''}</a></td>
<td class="num"><bdi${B('r', c.code, 2, c.unit)}>${fmt(cur.rates[c.code] * c.unit)}</bdi></td>
<td class="num">${chip({ kind: 'r', key: c.code }, 2, 'mini')}</td>
</tr>`,
    )
    .join('');
  return `<table class="rates-table${limit ? ' collapsed' : ''}"${limit ? ' id="rates-all"' : ''}>
<thead><tr><th scope="col">العملة</th><th scope="col" class="num">السعر بالجنيه</th><th scope="col" class="num">التغيّر</th></tr></thead>
<tbody>${rows}</tbody></table>${limit && list.length > limit ? `<button type="button" class="show-more" data-expand="rates-all" aria-expanded="false" data-more="اعرض كل العملات (${list.length})" data-less="اعرض أقل">اعرض كل العملات (${list.length})</button>` : ''}`;
}

// ---- fuel
const fuel = manual.fuel;
const fuelEffective = arShortDate(dayDate(fuel.effectiveDate));
const fuelByKey = Object.fromEntries(fuel.items.map((i) => [i.key, i]));
const fuelCards = (keys) =>
  `<div class="grid quad">${keys
    .map((k) => fuelByKey[k])
    .filter(Boolean)
    .map((i) => priceCard({ label: i.name, value: i.price, unit: `جنيه / ${i.unit}`, d: Number.isInteger(i.price) ? 0 : 2, accent: i.highlight ? 'fuel hl' : 'fuel', sub: '&nbsp;' }))
    .join('')}</div>`;
const fuelNote = `الأسعار سارية من ${fuelEffective} بقرار ${fuel.decidedBy}، و${fuel.reviewNote}.`;

// ---- banks (buy/sell boards read from banks' public rate pages)
const BANK_NAMES = { USD: 'الدولار', EUR: 'اليورو', SAR: 'الريال السعودي', AED: 'الدرهم الإماراتي', KWD: 'الدينار الكويتي', GBP: 'الجنيه الإسترليني' };
const banks = Object.entries(latest.banks || {})
  .filter(([, b]) => now - new Date(b.fetchedAt) < 48 * 3600e3)
  .map(([id, b]) => ({ id, name: b.name, ref: !!b.ref, fetchedAt: b.fetchedAt, rates: b.rates }));
const bankCodes = Object.keys(BANK_NAMES).filter((c) => banks.filter((b) => !b.ref && b.rates[c]).length >= 1);
const banksAt = banks.length ? new Date(Math.max(...banks.map((b) => +new Date(b.fetchedAt)))) : null;
function bankRows(code) {
  const list = banks.filter((b) => b.rates[code]);
  const trade = list.filter((b) => !b.ref).sort((a, b) => b.rates[code].buy - a.rates[code].buy);
  const ref = list.filter((b) => b.ref);
  const buys = trade.map((b) => b.rates[code].buy), sells = trade.map((b) => b.rates[code].sell);
  const bestBuy = trade.length > 1 && Math.max(...buys) !== Math.min(...buys) ? Math.max(...buys) : null;
  const bestSell = trade.length > 1 && Math.max(...sells) !== Math.min(...sells) ? Math.min(...sells) : null;
  return [...trade, ...ref]
    .map((b) => {
      const r = b.rates[code];
      const tags = (r.buy === bestBuy ? '<span class="badge b-buy">أعلى شراء</span>' : '') + (r.sell === bestSell ? '<span class="badge b-sell">أرخص بيع</span>' : '');
      return `<tr${b.ref ? ' class="ref"' : ''}><td>${esc(b.name)}${b.ref ? ' <small>(للمقارنة)</small>' : ''}${tags ? `<div class="tags">${tags}</div>` : ''}</td><td class="num"><bdi>${fmt(r.buy)}</bdi></td><td class="num"><bdi>${fmt(r.sell)}</bdi></td></tr>`;
    })
    .join('');
}
const bankTable = (code) => `<table class="rates-table banks-table" data-bank-table="${code}">
<thead><tr><th scope="col">البنك</th><th scope="col" class="num">شراء</th><th scope="col" class="num">بيع</th></tr></thead>
<tbody>${bankRows(code)}</tbody></table>`;
const bankHelp = `<p class="note"><strong>شراء</strong>: السعر اللي البنك بيشتري بيه منك لو هتبيع. <strong>بيع</strong>: السعر اللي هتشتري بيه من البنك.${banksAt ? ` آخر قراءة لأسعار البنوك: <time data-ts-short="${banksAt.toISOString()}">${esc(new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo', hour: 'numeric', minute: '2-digit' }).format(banksAt))}</time>.` : ''}</p>`;

// ---- economy
const inf = manual.inflation;
const cbe = manual.cbe;
const infMonth = arMonth(inf.month);
const prevMonth = arMonth(new Date(Date.UTC(+inf.month.slice(0, 4), +inf.month.slice(5, 7) - 2, 15)).toISOString().slice(0, 7)).split(' ')[0];
const meetingPassed = cbe.nextMeeting < today;
const nextMeetingText = meetingPassed
  ? `في انتظار تحديث قرار اجتماع ${arShortDate(dayDate(cbe.nextMeeting))}`
  : `الاجتماع القادم: ${arDate(dayDate(cbe.nextMeeting))}`;
const pctCard = (label, v, sub, accent = 'econ') =>
  `<div class="price-card ${accent}"><span class="pc-label">${label}</span><span class="pc-value"><bdi>${fmt(v, 1)}%</bdi></span><span class="pc-sub">${sub}</span></div>`;
const pctB = (v) => `<bdi>${fmt(v, 1)}%</bdi>`;
const realRate = ((1 + cbe.deposit / 100) / (1 + inf.urbanAnnual / 100) - 1) * 100;

// ---- sharing
// Message templates use tokens like {r:USD:2:1} / {g:21:0:1} (same format as data-b) and {date};
// the browser re-fills them when prices refresh, so a shared message always has the numbers on screen.
const shareDate = (d) =>
  new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo', weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }).format(d);
const fillTpl = (tpl) =>
  tpl.replace(/\{(r|ri|g):([^:}]+):(\d+):([\d.]+)\}/g, (_, k, key, d, m) => fmt(valueOf(cur, k, key, +m), +d)).replace('{date}', shareDate(fetchedAt));
const price2 = (n) => fmt(n, Number.isInteger(n) ? 0 : 2);
const ICON_WA = `<svg class="sh-ic" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/></svg>`;
const ICON_COPY = `<svg class="sh-ic" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>`;
const ICON_SHARE = `<svg class="sh-ic" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v13"/><path d="m16 6-4-4-4 4"/><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/></svg>`;
function shareBlock(pathKey, tpl) {
  const url = `${SITE_URL}/${pathKey}`;
  const msg = `${fillTpl(tpl)}\n${url}`;
  return `<section class="share" data-share-tpl="${esc(tpl)}" data-share-url="${esc(url)}">
<p class="share-title">ابعت الأسعار لأهلك وأصحابك</p>
<div class="share-row">
<a class="sh sh-wa" data-sh="wa" href="https://api.whatsapp.com/send?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener">${ICON_WA}<span class="sh-label">شارك على واتساب</span></a>
<button type="button" class="sh sh-alt" data-sh="copy">${ICON_COPY}<span class="sh-label">نسخ الأسعار</span></button>
<button type="button" class="sh sh-alt" data-sh="native" hidden>${ICON_SHARE}<span class="sh-label">مشاركة</span></button>
</div>
</section>`;
}
const faq = (items) =>
  `<section class="card faq" aria-labelledby="faq-h"><h2 id="faq-h">أسئلة شائعة</h2>${items.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</section>`;

const FAQ_GENERAL = [
  ['كم مرة يتم تحديث الأسعار؟', 'يتحدث الموقع تلقائيًا كل 15 دقيقة تقريبًا، والأرقام تتغير في الصفحة المفتوحة وحدها بدون إعادة تحميل. أسعار الذهب تتغير مع كل تحديث، بينما يُحدِّث مزوّد أسعار العملات بياناته مرة يوميًا. أسعار الوقود والتضخم والفائدة تتغير فقط عند صدور قرار أو بيان رسمي.'],
  ['هل هذا هو سعر البنك؟', 'السعر المعروض هو متوسط سعر السوق للعملة. البنوك وشركات الصرافة تحدد سعرًا للشراء وآخر للبيع، وعادةً يختلفان قليلًا عن هذا السعر.'],
  ['لماذا يختلف سعر الذهب عند الصاغة؟', goldMode === 'intl'
    ? 'سعر الجرام هنا محسوب من السعر العالمي لأوقية الذهب وسعر الدولار مقابل الجنيه. عند الشراء من محل الصاغة تُضاف المصنعية والدمغة وهامش ربح التاجر، وقد يختلف سعر السوق المحلي حسب العرض والطلب.'
    : 'السعر المعروض هو سعر الذهب في سوق الصاغة المصري بدون مصنعية، وهو متوسط الأسعار المعلنة من أكثر من مصدر. عند الشراء من المحل تُضاف المصنعية والدمغة وهامش ربح التاجر، وعند البيع يدفع التاجر سعر الشراء، وهو أقل قليلًا من سعر البيع.'],
  ['ما هو الجنيه الذهب؟', 'الجنيه الذهب وزنه 8 جرامات من الذهب عيار 21، لذلك سعره يساوي تقريبًا 8 أضعاف سعر جرام عيار 21، بالإضافة إلى المصنعية.'],
];
const FAQ_GOLD = [
  ['ما الفرق بين عيار 24 و21 و18؟', 'العيار يوضح نسبة الذهب الخالص في القطعة: عيار 24 ذهب خالص تقريبًا، وعيار 21 فيه 87.5% ذهب، وعيار 18 فيه 75% ذهب. لذلك سعر جرام عيار 21 = سعر جرام عيار 24 × 21 ÷ 24.'],
  FAQ_GENERAL[2],
  FAQ_GENERAL[3],
  ['لماذا يختلف سعر الذهب في مصر عن السعر العالمي؟', 'سعر الصاغة في مصر يتحدد حسب العرض والطلب في السوق المحلي، لذلك قد يكون أعلى أو أقل من السعر العالمي محسوبًا بسعر الدولار في البنك. غالبًا يكون أعلى عندما يزيد الطلب على الذهب للادخار أو عندما يتوقع الناس تراجع الجنيه. نعرض هذا الفرق بالجنيه وبالنسبة المئوية في صفحة الذهب.'],
  ['ما هي أوقية الذهب؟', 'الأوقية (أونصة تروي) تساوي 31.1 جرامًا تقريبًا، وهي الوحدة التي يُسعَّر بها الذهب عالميًا بالدولار.'],
];
const FAQ_FUEL = [
  ['متى تتغير أسعار البنزين في مصر؟', `تحدد ${fuel.decidedBy} أسعار البنزين والسولار والغاز، وتجتمع بشكل دوري كل 3 أشهر لتقرر الزيادة أو التثبيت. السعر واحد في كل محطات الوقود على مستوى الجمهورية.`],
  ['ما الفرق بين بنزين 92 و95؟', 'الرقم هو درجة الأوكتان، أي قدرة البنزين على مقاومة الاشتعال المبكر في المحرك. استخدم النوع الذي يوصي به دليل سيارتك؛ وضع بنزين أعلى من المطلوب لا يزيد الأداء غالبًا.'],
  ['هل الأسعار تشمل كل المحافظات؟', 'نعم، أسعار الوقود في مصر موحدة رسميًا في كل المحطات. أسطوانة البوتاجاز قد تُباع بسعر أعلى من الموزعين حسب تكلفة التوصيل.'],
];
const FAQ_ECON = [
  ['ما الفرق بين التضخم العام والتضخم الأساسي؟', 'التضخم العام يقيس تغيّر أسعار كل السلع والخدمات. التضخم الأساسي يحسبه البنك المركزي بعد استبعاد السلع الأكثر تقلبًا مثل الفاكهة والخضروات والسلع ذات الأسعار المحددة إداريًا، لذلك يعطي صورة أوضح عن اتجاه الأسعار.'],
  ['متى يصدر معدل التضخم كل شهر؟', 'يصدر الجهاز المركزي للتعبئة العامة والإحصاء معدل التضخم عادةً حوالي يوم 10 من كل شهر عن الشهر السابق، ويصدر البنك المركزي التضخم الأساسي في نفس اليوم.'],
  ['ما هو سعر عائد الإيداع والإقراض لليلة واحدة؟', 'هما سعرا الفائدة الأساسيان اللذان يحددهما البنك المركزي المصري (يُسمَّيان أيضًا «الكوريدور»). على أساسهما تتحرك فوائد الودائع والشهادات والقروض في البنوك.'],
];

// ---------------------------------------------------------------- home page building blocks
const ic = (inner) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
const ICONS = {
  money: ic('<rect width="20" height="12" x="2" y="6" rx="2"/><circle cx="12" cy="12" r="2"/><path d="M6 12h.01M18 12h.01"/>'),
  bank: ic('<path d="M10 18v-7"/><path d="M11.119 2.205a2 2 0 0 1 1.762 0l7.84 3.846A.5.5 0 0 1 20.5 7h-17a.5.5 0 0 1-.22-.949z"/><path d="M14 18v-7"/><path d="M18 18v-7"/><path d="M3 22h18"/><path d="M6 18v-7"/>'),
  gold: ic('<path d="M13.744 17.736a6 6 0 1 1-7.48-7.48"/><path d="M15 6h1v4"/><path d="m6.134 14.768.866-.5 2 3.464"/><circle cx="16" cy="8" r="6"/>'),
  fuel: ic('<path d="M14 13h2a2 2 0 0 1 2 2v2a2 2 0 0 0 4 0v-6.998a2 2 0 0 0-.59-1.42L18 5"/><path d="M14 21V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v16"/><path d="M2 21h13"/><path d="M3 9h11"/>'),
  econ: ic('<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="m19 9-5 5-4-4-3 3"/>'),
  calc: ic('<rect width="16" height="20" x="4" y="2" rx="2"/><line x1="8" x2="16" y1="6" y2="6"/><line x1="16" x2="16" y1="14" y2="18"/><path d="M16 10h.01"/><path d="M12 10h.01"/><path d="M8 10h.01"/><path d="M12 14h.01"/><path d="M8 14h.01"/><path d="M12 18h.01"/><path d="M8 18h.01"/>'),
};
// Same header on every home section: colored icon, title, "all" link
const secHead = (id, icon, tone, title, href, more) =>
  `<div class="sec-head"><h2 id="${id}"><span class="sec-ic ${tone}">${ICONS[icon]}</span>${title}</h2>${href ? `<a class="sec-more" href="${href}">${more}<span aria-hidden="true"> ←</span></a>` : ''}</div>`;
// Small summary tile for the top of the home page
const sumTile = ({ href, icon, tone, label, valueHtml, unit, foot }) =>
  `<a class="sum ${tone}" href="${href}"><span class="sum-top"><span class="sec-ic ${tone}">${ICONS[icon]}</span><span class="sum-label">${label}</span></span><span class="sum-val">${valueHtml} <small>${unit}</small></span><span class="sum-foot">${foot}</span></a>`;
// Compact label/value tile (fuel, economy)
const miniTile = (label, valueHtml, unit, accent = '') => `<div class="mini ${accent}"><span>${label}</span><strong>${valueHtml}${unit ? ` <small>${unit}</small>` : ''}</strong></div>`;
// Best dollar rates across banks (live-updated in the browser)
function bestBankTiles(code = 'USD') {
  const trade = banks.filter((b) => !b.ref && b.rates[code]);
  if (trade.length < 2) return '';
  const bb = trade.reduce((a, b) => (b.rates[code].buy > a.rates[code].buy ? b : a));
  const bs = trade.reduce((a, b) => (b.rates[code].sell < a.rates[code].sell ? b : a));
  return `<div class="best-grid" data-bank-best="${code}">
  <div class="best b-buy-t"><span>لو هتبيع دولار</span><strong><bdi>${fmt(bb.rates[code].buy)}</bdi></strong><small>أعلى سعر شراء · ${esc(bb.name)}</small></div>
  <div class="best b-sell-t"><span>لو هتشتري دولار</span><strong><bdi>${fmt(bs.rates[code].sell)}</bdi></strong><small>أرخص سعر بيع · ${esc(bs.name)}</small></div>
</div>`;
}

// ---------------------------------------------------------------- pages
const pages = [];

pages.push({
  pathKey: '',
  live: true,
  title: `سعر الدولار والذهب اليوم في مصر | ${config.siteName}`,
  description: `سعر الدولار اليوم في مصر ${fmt(cur.rates.USD)} جنيه، وجرام الذهب عيار 21 بـ ${fmt(cur.gold[21], 0)} جنيه، وبنزين 92 بـ ${fmtP(fuelByKey.b92.price)} جنيه. أسعار العملات والبنوك والذهب والوقود مع محوّل عملات، بتحديث تلقائي.`,
  body: (link) => `
<section class="hero home-hero" aria-labelledby="sum-h">
  <h1 id="sum-h">سعر الدولار والذهب اليوم في مصر</h1>
  <p class="date">${esc(arDate(now))}</p>
  <div class="sum-grid">
    ${sumTile({ href: link('usd/'), icon: 'money', tone: 't-brand', label: 'الدولار', valueHtml: `<bdi${B('r', 'USD', 2)}>${fmt(cur.rates.USD)}</bdi>`, unit: 'جنيه', foot: chip({ kind: 'r', key: 'USD' }, 2) })}
    ${sumTile({ href: link('gold/'), icon: 'gold', tone: 't-gold', label: 'ذهب عيار 21', valueHtml: `<bdi${B('g', 21, 0)}>${fmt(cur.gold[21], 0)}</bdi>`, unit: 'جنيه', foot: chip({ kind: 'g', key: 21 }, 0) })}
    ${sumTile({ href: link('fuel/'), icon: 'fuel', tone: 't-fuel', label: 'بنزين 92', valueHtml: `<bdi>${fmt(fuelByKey.b92.price)}</bdi>`, unit: 'جنيه', foot: `<span class="chg flat">من ${esc(arShortDate(dayDate(fuel.effectiveDate)).replace(/ \d{4}$/, ''))}</span>` })}
    ${sumTile({ href: link('economy/'), icon: 'econ', tone: 't-econ', label: 'التضخم', valueHtml: `<bdi>${fmt(inf.urbanAnnual, 1)}%</bdi>`, unit: '', foot: `<span class="chg flat">${esc(infMonth)}</span>` })}
  </div>
  ${updatedLine()}
</section>

${converter('USD', 'EGP', 1)}

<section class="card home-sec" aria-labelledby="cur-h">
  ${secHead('cur-h', 'money', 't-brand', 'الدولار والعملات', bankCodes.length ? link('banks/') : '', 'أسعار البنوك')}
  ${bankCodes.includes('USD') ? bestBankTiles('USD') : ''}
  ${ratesTable(link, null, 6)}
</section>

<section class="card home-sec" aria-labelledby="gold-h">
  ${secHead('gold-h', 'gold', 't-gold', 'الذهب', link('gold/'), 'كل العيارات')}
  ${goldGrid(link)}
  ${goldMode === 'intl' ? '<p class="note">الأسعار من غير مصنعية.</p>' : `<p class="prem" data-prem="line">${premLine(cur.gold)}</p>
  <p class="note">أسعار الصاغة من غير مصنعية${goldMode === 'estimate' ? ' (تقديرية)' : ''} · <a href="${link('gold/')}#prem">ليه مختلفة عن السعر العالمي؟</a></p>`}
  ${shopCta(link)}
</section>

<section class="card home-sec" aria-labelledby="fuel-h">
  ${secHead('fuel-h', 'fuel', 't-fuel', 'البنزين والسولار', link('fuel/'), 'كل الأسعار')}
  <div class="mini-grid">
    ${['b92', 'b95', 'b80', 'diesel'].map((k) => miniTile(fuelByKey[k].name, `<bdi>${fmt(fuelByKey[k].price)}</bdi>`, 'جنيه/لتر', k === 'b92' ? 'hl' : '')).join('')}
  </div>
  <p class="note">سارية من ${fuelEffective}.</p>
</section>

<section class="card home-sec" aria-labelledby="econ-h">
  ${secHead('econ-h', 'econ', 't-econ', 'التضخم والفائدة', link('economy/'), 'التفاصيل')}
  <div class="mini-grid">
    ${miniTile('التضخم السنوي', `<bdi>${fmt(inf.urbanAnnual, 1)}%</bdi>`, '')}
    ${miniTile('فائدة الإيداع', `<bdi>${fmt(cbe.deposit, 1)}%</bdi>`, '')}
  </div>
  <p class="note">التضخم في المدن لشهر ${esc(infMonth)} · الفائدة حسب آخر قرار للبنك المركزي.</p>
</section>

${shareBlock('', `سعر الدولار والذهب النهارده في مصر 🇪🇬
💵 الدولار: *{r:USD:2:1} جنيه*
🪙 جرام الذهب عيار 21: *{g:21:0:1} جنيه*
⛽ بنزين 92: *${price2(fuelByKey.b92.price)} جنيه*
🕐 {date}
الأسعار بتتحدث لحظة بلحظة 👇`)}
${faq(FAQ_GENERAL)}`,
});

pages.push({
  pathKey: 'gold/',
  live: true,
  title: `سعر الذهب اليوم في مصر عيار 21 و24 و18 | ${config.siteName}`,
  description: `سعر جرام الذهب اليوم في مصر: عيار 21 بـ ${fmt(cur.gold[21], 0)} جنيه، وعيار 24 بـ ${fmt(cur.gold[24], 0)} جنيه، والجنيه الذهب بـ ${fmt(cur.gold.pound, 0)} جنيه. مع حاسبة الذهب، بتحديث كل 15 دقيقة.`,
  body: (link) => `
<section class="hero">
  <h1>سعر الذهب اليوم في مصر</h1>
  <p class="date">${esc(arDate(now))}</p>
  ${goldGrid(link, { full: true })}
  ${goldMode === 'intl' ? '' : `<p class="prem" data-prem="line">${premLine(cur.gold)}</p>`}
  ${updatedLine()}
  ${shopCta(link)}
  <p class="note">${goldSourceNote}</p>
</section>
${premCard(link)}
${buySellTable()}
<section class="card gold-calc" aria-labelledby="gc-h">
  <h2 id="gc-h">حاسبة الذهب</h2>
  <div class="conv-row">
    <label class="field"><span>الوزن بالجرام</span><input id="gold-grams" type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" value="10"></label>
    <label class="field"><span>العيار</span><select id="gold-karat">${KARATS.map(({ k, label }) => `<option value="${k}"${k === 21 ? ' selected' : ''}>${label}</option>`).join('')}</select></label>
  </div>
  <p class="conv-result" id="gold-result" aria-live="polite">قيمة 10 جرام عيار 21 = <strong><bdi>${fmt(cur.gold[21] * 10, 0)}</bdi> جنيه</strong></p>
  <p class="note">القيمة بدون المصنعية.</p>
</section>
${shareBlock('gold/', `أسعار الذهب النهارده في مصر 🪙
عيار 24: *{g:24:0:1} جنيه*
عيار 21: *{g:21:0:1} جنيه*
عيار 18: *{g:18:0:1} جنيه*
الجنيه الذهب: *{g:pound:0:1} جنيه*
🕐 {date} (بدون مصنعية)
التفاصيل وحاسبة الذهب 👇`)}
${faq(FAQ_GOLD)}`,
});

pages.push({
  pathKey: 'gold-shop/',
  live: true,
  title: `حاسبة سعر الذهب بالمصنعية: إنت بتدفع كام فوق سعر الذهب؟ | ${config.siteName}`,
  description: `احسب سعر الذهب بالمصنعية: اكتب الوزن والعيار والسعر اللي قاله الصايغ، واعرف قيمة الذهب الخام (جرام عيار 21 بـ ${fmt(cur.gold[21], 0)} جنيه) وإنت بتدفع كام زيادة.`,
  body: (link) => `
<section class="hero">
  <h1>حاسبة سعر الذهب بالمصنعية</h1>
  <p class="date">اعرف إنت بتدفع كام فوق سعر الذهب عند الصايغ</p>
</section>
<section class="card shop-calc" aria-label="حاسبة سعر الذهب بالمصنعية">
  <div class="field gs-k"><span id="gs-k-l">العيار</span>
    <div class="chips" role="radiogroup" aria-labelledby="gs-k-l">${KARATS.map(({ k }) => `<label><input type="radio" name="gs-karat" value="${k}"${k === 21 ? ' checked' : ''}><span>${k}</span></label>`).join('')}</div>
  </div>
  <div class="gs-row">
    <label class="field"><span>الوزن (جرام)</span><input id="gs-weight" type="text" inputmode="decimal" enterkeyhint="next" autocomplete="off" value="10"></label>
    <label class="field"><span id="gs-q-l">الصايغ قالك كام؟</span><input id="gs-value" type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" placeholder="مثلًا 62,000" aria-describedby="gs-hint"></label>
  </div>
  <div class="pills" role="radiogroup" aria-label="الرقم اللي قاله الصايغ">
    <label><input type="radio" name="gs-mode" value="total" checked><span>للقطعة كلها</span></label>
    <label><input type="radio" name="gs-mode" value="gram"><span>سعر الجرام</span></label>
    <label><input type="radio" name="gs-mode" value="fee"><span>المصنعية بس</span></label>
  </div>
  <small class="gs-hint" id="gs-hint">السعر الإجمالي اللي قاله الصايغ للقطعة كلها</small>
  <div class="shop-ref">جرام عيار <bdi id="gs-k-now">21</bdi> النهارده <strong><bdi id="gs-gram">${fmt(cur.gold[21], 0)}</bdi> جنيه</strong> · قيمة القطعة كذهب <strong><bdi id="gs-gold">${fmt(cur.gold[21] * 10, 0)}</bdi> جنيه</strong></div>
  <div class="shop-result" id="gs-details" hidden aria-live="polite">
    <div class="sr-head"><span>بتدفع زيادة عن سعر الذهب</span><strong><bdi id="gs-extra"></bdi> جنيه</strong><span class="sr-pct"><bdi id="gs-extra-pct"></bdi></span></div>
    <div class="shop-bar" aria-hidden="true"><span class="b-gold" id="gs-bar-gold"></span><span class="b-extra" id="gs-bar-extra"></span></div>
    <div class="sr-legend" aria-hidden="true"><span class="lg-gold">ذهب</span><span class="lg-extra">مصنعية وزيادة</span></div>
    <dl class="sr-list">
      <div><dt>قيمة الذهب الخام</dt><dd><bdi id="gs-gold2"></bdi> جنيه</dd></div>
      <div><dt>المصنعية والزيادة</dt><dd><bdi id="gs-extra2"></bdi> جنيه</dd></div>
      <div class="sr-total"><dt>الإجمالي</dt><dd><bdi id="gs-total"></bdi> جنيه</dd></div>
    </dl>
    <p class="sr-gram" id="gs-per-gram"></p>
    <p class="sr-note" id="gs-resale"></p>
  </div>
  <p class="shop-prompt" id="gs-prompt">اكتب الرقم اللي قاله الصايغ، وهنقولك بتدفع كام فوق سعر الذهب.</p>
  <p class="note">${goldMode === 'intl' ? 'سعر الجرام هنا محسوب من السعر العالمي للذهب، وسعر السوق المحلي ممكن يختلف شوية.' : 'سعر الجرام هنا هو سعر الصاغة في مصر من غير مصنعية.'} الزيادة بتشمل المصنعية والدمغة وهامش التاجر.</p>
</section>
<section class="card prose" aria-labelledby="gs-tips">
  <h2 id="gs-tips">نصايح قبل ما تشتري</h2>
  <p>المصنعية بتختلف حسب نوع الشغل: المشغولات اللي فيها شغل كتير مصنعيتها أعلى، والجنيه الذهب والسبائك مصنعيتها أقل.</p>
  <p>لما تبيع، الصايغ بيشتري بسعر الذهب الخام تقريبًا، فالمصنعية اللي دفعتها مش بترجع. لو هدفك الادخار، قارن الزيادة دي بين أكتر من محل.</p>
  <p><a href="${link('gold/')}">أسعار الذهب النهارده بكل العيارات ←</a></p>
</section>
${shareBlock('gold-shop/', `حاسبة سعر الذهب بالمصنعية 🪙
اعرف إنت بتدفع كام فوق سعر الذهب عند الصايغ
جرام عيار 21 النهارده: *{g:21:0:1} جنيه*
احسبها من هنا 👇`)}`,
});

if (bankCodes.length) pages.push({
  pathKey: 'banks/',
  live: true,
  title: `سعر الدولار في البنوك اليوم: بنك مصر والبنك المركزي | ${config.siteName}`,
  description: `سعر الدولار اليوم في البنوك المصرية شراء وبيع${banks.find((b) => b.id === 'banquemisr')?.rates.USD ? `: بنك مصر ${fmt(banks.find((b) => b.id === 'banquemisr').rates.USD.buy)} شراء و${fmt(banks.find((b) => b.id === 'banquemisr').rates.USD.sell)} بيع` : ''}، مع سعر البنك المركزي واليورو والريال السعودي والدرهم.`,
  body: (link) => `
<section class="hero">
  <h1>سعر الدولار والعملات في البنوك اليوم</h1>
  <p class="date">${esc(arDate(now))}</p>
  <label class="field ccy-pick"><span>العملة</span><select id="bank-ccy">${bankCodes.map((c) => `<option value="${c}">${BANK_NAMES[c]}</option>`).join('')}</select></label>
  ${bankCodes.map((c, i) => `<div class="bank-pane" data-pane="${c}"${i ? ' hidden' : ''}><h2>سعر ${BANK_NAMES[c]} في البنوك</h2>${bankTable(c)}</div>`).join('')}
  ${bankHelp}
</section>
<section class="card prose" aria-labelledby="bk-about">
  <h2 id="bk-about">إزاي تختار البنك؟</h2>
  <p>لو هتبيع عملة، دوّر على <strong>أعلى سعر شراء</strong>. لو هتشتري، دوّر على <strong>أرخص سعر بيع</strong>. سعر البنك المركزي معروض للمقارنة بس، ومش بيتعامل مع الأفراد.</p>
  <p>الأسعار دي من صفحات الأسعار الرسمية للبنوك وبتتحدث تلقائيًا، وممكن تختلف شوية في الفرع أو حسب نوع المعاملة (كاش أو تحويل). البنوك المعروضة حاليًا: ${banks.map((b) => esc(b.name)).join('، ')}.</p>
</section>
${shareBlock('banks/', `سعر الدولار في البنوك النهارده 🏦
${banks.filter((b) => b.rates.USD).map((b) => `${b.name}: شراء *${fmt(b.rates.USD.buy)}* · بيع *${fmt(b.rates.USD.sell)}*`).join('\n')}
قارن قبل ما تبيع أو تشتري 👇`)}`,
});

pages.push({
  pathKey: 'fuel/',
  title: `أسعار البنزين والسولار اليوم في مصر | ${config.siteName}`,
  description: `أسعار البنزين اليوم في مصر: بنزين 92 بـ ${fmtP(fuelByKey.b92.price)} جنيه، و95 بـ ${fmtP(fuelByKey.b95.price)} جنيه، و80 بـ ${fmtP(fuelByKey.b80.price)} جنيه، والسولار بـ ${fmtP(fuelByKey.diesel.price)} جنيه للتر، سارية من ${fuelEffective}.`,
  body: (link) => `
<section class="hero">
  <h1>أسعار البنزين والسولار اليوم في مصر</h1>
  <p class="date">${esc(arDate(now))}</p>
  ${fuelCards(fuel.items.map((i) => i.key))}
  <p class="note">${fuelNote}</p>
</section>
<section class="card fuel-calc" aria-labelledby="fc-h">
  <h2 id="fc-h">حاسبة تفويل العربية</h2>
  <div class="conv-row">
    <label class="field"><span>عدد اللترات</span><input id="fuel-liters" type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" value="40"></label>
    <label class="field"><span>النوع</span><select id="fuel-type">${fuel.items
      .filter((i) => i.unit === 'لتر')
      .map((i) => `<option value="${i.price}"${i.highlight ? ' selected' : ''}>${i.name}</option>`)
      .join('')}</select></label>
  </div>
  <p class="conv-result" id="fuel-result" aria-live="polite">40 لتر ${esc(fuelByKey.b92.name)} = <strong><bdi>${fmt(40 * fuelByKey.b92.price, 0)}</bdi> جنيه</strong></p>
</section>
${shareBlock('fuel/', `أسعار البنزين النهارده في مصر ⛽
${['b92', 'b95', 'b80', 'diesel'].map((k) => `${fuelByKey[k].name}: *${price2(fuelByKey[k].price)} جنيه*`).join('\n')}
سارية من ${fuelEffective}
احسب تكلفة تفويل عربيتك 👇`)}
${faq(FAQ_FUEL)}`,
});

pages.push({
  pathKey: 'economy/',
  title: `معدل التضخم وأسعار الفائدة في مصر اليوم | ${config.siteName}`,
  description: `معدل التضخم السنوي في مدن مصر ${fmt(inf.urbanAnnual, 1)}% في ${infMonth}، والتضخم الأساسي ${fmt(inf.coreAnnual, 1)}%. سعر عائد الإيداع لدى البنك المركزي المصري ${fmt(cbe.deposit, 2)}% والإقراض ${fmt(cbe.lending, 2)}%.`,
  body: () => `
<section class="hero">
  <h1>معدل التضخم وأسعار الفائدة في مصر</h1>
  <p class="date">${esc(arDate(now))}</p>
  <h2>التضخم (بيانات ${infMonth})</h2>
  <div class="grid two">
    ${pctCard('التضخم في المدن', inf.urbanAnnual, `سنوي · ${prevMonth}: ${pctB(inf.urbanAnnualPrev)}`, 'econ hl')}
    ${pctCard('التضخم الأساسي', inf.coreAnnual, `سنوي · ${prevMonth}: ${pctB(inf.coreAnnualPrev)}`)}
    ${pctCard('تضخم الجمهورية', inf.nationalAnnual, `سنوي · ${prevMonth}: ${pctB(inf.nationalAnnualPrev)}`)}
    ${pctCard('التضخم الشهري', inf.urbanMonthly, 'في المدن، مقارنة بالشهر السابق')}
  </div>
  <p class="note">صدرت في ${arShortDate(dayDate(inf.releasedOn))} عن <a href="https://www.capmas.gov.eg" rel="noopener">الجهاز المركزي للتعبئة العامة والإحصاء</a> و<a href="https://www.cbe.org.eg" rel="noopener">البنك المركزي المصري</a>.</p>
</section>
<section class="card" aria-labelledby="rates-h">
  <h2 id="rates-h">أسعار الفائدة في البنك المركزي</h2>
  <div class="grid two">
    ${pctCard('فائدة الإيداع', cbe.deposit, `لليلة واحدة · منذ ${arShortDate(dayDate(cbe.decisionDate))}`, 'econ hl')}
    ${pctCard('فائدة الإقراض', cbe.lending, `لليلة واحدة · منذ ${arShortDate(dayDate(cbe.decisionDate))}`)}
  </div>
  <p class="note">آخر قرار: ${esc(cbe.decisionText).replace(/(\d+(?:\.\d+)?%)/g, '<bdi>$1</bdi>')} في ${arShortDate(dayDate(cbe.decisionDate))}. ${esc(nextMeetingText)}.<br>مستهدف البنك المركزي للتضخم: <bdi>7%</bdi> (<bdi>±2%</bdi>) في المتوسط خلال الربع الرابع 2026.</p>
</section>
<section class="card prose" aria-labelledby="mean-h">
  <h2 id="mean-h">ماذا تعني الأرقام دي لفلوسك؟</h2>
  <p>اللي كان بيتكلف <strong>1,000 جنيه</strong> من سنة، بقى بيتكلف حوالي <strong><bdi>${fmt(1000 * (1 + inf.urbanAnnual / 100), 0)}</bdi> جنيه</strong> النهارده.</p>
  <p>الفرق بين فائدة الإيداع (${pctB(cbe.deposit)}) ومعدل التضخم (${pctB(inf.urbanAnnual)}) اسمه <strong>العائد الحقيقي</strong>، وهو حاليًا حوالي <strong><bdi>${fmt(realRate, 1)}%</bdi> ${realRate >= 0 ? 'موجب' : 'سالب'}</strong>. فوائد الشهادات والودائع في البنوك تختلف من بنك لآخر.</p>
</section>
${shareBlock('economy/', `التضخم والفائدة في مصر 📊
التضخم السنوي (${infMonth}): *${fmt(inf.urbanAnnual, 1)}%*
فائدة الإيداع: *${fmt(cbe.deposit, 0)}%* · الإقراض: *${fmt(cbe.lending, 0)}%*
التفاصيل وماذا تعني لفلوسك 👇`)}
${faq(FAQ_ECON)}`,
});


for (const c of CURRENCIES) {
  const rate = cur.rates[c.code];
  const unitText = `${c.unit} ${c.short}`;
  pages.push({
    pathKey: `${c.slug}/`,
    live: true,
    title: `سعر ${c.name} اليوم في مصر مقابل الجنيه | ${config.siteName}`,
    description: `سعر ${c.name} (${c.code}) اليوم مقابل الجنيه المصري: ${c.unit > 1 ? `كل ${c.unit} ${c.short} = ` : ''}${fmt(rate * c.unit)} جنيه. مع أسعار البنوك ومحوّل عملات، بتحديث تلقائي.`,
    body: (link) => `
<section class="hero">
  <h1>سعر ${c.name} اليوم في مصر</h1>
  <p class="date">${esc(arDate(now))}</p>
  <div class="grid one">
    ${priceCard({ label: `${flagImg(c, link)}${c.unit > 1 ? `${c.unit} ${c.short}` : `1 ${c.short}`} بالجنيه المصري`, unit: 'جنيه', bind: { kind: 'r', key: c.code, mult: c.unit }, accent: 'accent', chipMode: 'full' })}
  </div>
  ${updatedLine()}
</section>
${bankCodes.includes(c.code) ? `<section class="card" aria-labelledby="bk-h">
  <h2 id="bk-h">سعر ${c.name} في البنوك</h2>
  ${bankTable(c.code)}
  ${bankHelp}
</section>` : ''}
${converter(c.code, 'EGP', c.unit)}
<section class="card" aria-labelledby="o-h">
  <h2 id="o-h">عملات أخرى</h2>
  ${ratesTable(link, c.code)}
</section>
${shareBlock(`${c.slug}/`, `سعر ${c.name} النهارده ${c.flag}
${unitText} = *{r:${c.code}:2:${c.unit}} جنيه*
${fmt(100 * c.unit, 0)} ${c.short} = *{r:${c.code}:2:${100 * c.unit}} جنيه*
🕐 {date}
حوّل أي مبلغ من هنا 👇`)}`,
  });
}

const textPage = (pathKey, title, description, html) =>
  pages.push({ pathKey, title: `${title} | ${config.siteName}`, description, body: () => `<article class="card prose"><h1>${title}</h1>${html}</article>` });

textPage('about/', 'عن الموقع', `${config.siteName}: موقع مجاني لأسعار الدولار والعملات والذهب والوقود في مصر.`, `
<p><strong>${esc(config.siteName)}</strong> موقع مجاني يعرض سعر الدولار والعملات الأجنبية مقابل الجنيه المصري، وأسعار الذهب بكل العيارات، وأسعار البنزين والسولار، ومعدلات التضخم والفائدة في مصر، بدون تسجيل وبدون تطبيقات.</p>
<h2>من أين تأتي الأرقام؟</h2>
<p>أسعار العملات من مصادر بيانات أسعار صرف مفتوحة. أسعار الذهب في مصر هي متوسط الأسعار المعلنة لسوق الصاغة على أكثر من موقع متخصص، وتُحسب باقي العيارات من عيار 21 حسب نسبة الذهب في كل عيار. سعر الذهب العالمي من مزوّد بيانات المعادن gold-api.com، ونقارن بينه وبين سعر الصاغة لنوضح الفرق بين السوق المحلي والسعر العالمي.</p>
<p>أسعار الوقود من قرارات ${esc(fuel.decidedBy)}. معدلات التضخم من الجهاز المركزي للتعبئة العامة والإحصاء والبنك المركزي المصري، وأسعار الفائدة من قرارات لجنة السياسة النقدية بالبنك المركزي المصري.</p>
<h2>كم مرة تتحدث الأرقام؟</h2>
<p>يتحدث الموقع تلقائيًا كل 15 دقيقة تقريبًا. أسعار الذهب تتغير مع كل تحديث، وأسعار العملات يُحدِّثها المزوّد مرة يوميًا. أسعار الوقود والتضخم والفائدة نحدّثها عند صدور القرارات والبيانات الرسمية.</p>
<h2>تنبيه</h2>
<p>الأرقام المعروضة استرشادية للمعلومة فقط، وقد تختلف عن أسعار البيع والشراء في البنوك وشركات الصرافة ومحلات الصاغة. الموقع لا يقدم نصائح مالية أو استثمارية.</p>`);

textPage('privacy/', 'سياسة الخصوصية', `سياسة الخصوصية لموقع ${config.siteName}.`, `
<p>نحترم خصوصيتك. توضّح هذه الصفحة البيانات التي قد تُجمع عند استخدامك للموقع.</p>
<h2>لا تسجيل ولا بيانات شخصية</h2>
<p>الموقع لا يطلب منك إنشاء حساب أو إدخال أي بيانات شخصية. اختياراتك في محوّل العملات (مثل آخر عملات استخدمتها) تُحفظ على جهازك فقط داخل المتصفح.</p>
<h2>الإعلانات وملفات تعريف الارتباط (الكوكيز)</h2>
<p>نعرض إعلانات من خلال Google AdSense. تستخدم Google وشركاؤها ملفات تعريف الارتباط لعرض إعلانات بناءً على زياراتك السابقة لهذا الموقع أو لمواقع أخرى. يمكنك إيقاف الإعلانات المخصّصة من <a href="https://adssettings.google.com" rel="noopener">إعدادات الإعلانات في Google</a>، ومعرفة المزيد عن <a href="https://policies.google.com/technologies/partner-sites" rel="noopener">طريقة استخدام Google للبيانات في مواقع الشركاء</a>.</p>
<h2>إحصائيات الزيارات</h2>
<p>قد نستخدم أدوات إحصاء (مثل Google Analytics أو Cloudflare Web Analytics) لمعرفة عدد الزيارات والصفحات الأكثر استخدامًا بشكل مجمّع، بهدف تحسين الموقع.</p>
<h2>روابط خارجية</h2>
<p>قد يحتوي الموقع على روابط لمواقع أخرى، ولسنا مسؤولين عن سياسات الخصوصية الخاصة بها.</p>
<h2>التواصل</h2>
<p>لأي استفسار عن الخصوصية: <a href="mailto:${esc(config.contactEmail)}">${esc(config.contactEmail)}</a></p>
<p class="muted">آخر تحديث لهذه السياسة: ${esc(arDate(now))}</p>`);

textPage('contact/', 'تواصل معنا', `تواصل مع فريق ${config.siteName}.`, `
<p>لاقتراح أو للإبلاغ عن خطأ في الأسعار، راسلنا على:</p>
<p class="big-link"><a href="mailto:${esc(config.contactEmail)}">${esc(config.contactEmail)}</a></p>`);

// ---------------------------------------------------------------- write
await fs.rm(DIST, { recursive: true, force: true });
await fs.cp(path.join(ROOT, 'src/assets'), path.join(DIST, 'assets'), { recursive: true });

for (const pg of pages) {
  const dir = path.join(DIST, pg.pathKey);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'index.html'), layout(pg));
}

// Live data the open pages poll every few minutes (numbers update in place, no reload)
await fs.writeFile(path.join(DIST, 'data.json'), JSON.stringify(clientData));

// 404 (served from any depth, so links are root-absolute)
const abs = (to) => BASE_PATH + to;
await fs.writeFile(
  path.join(DIST, '404.html'),
  `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>الصفحة غير موجودة | ${esc(config.siteName)}</title><link rel="stylesheet" href="${abs('assets/style.css')}?v=${ver}"><meta name="robots" content="noindex"></head><body><div class="wrap"><main><article class="card prose"><h1>الصفحة غير موجودة</h1><p><a href="${abs('')}">ارجع للصفحة الرئيسية ←</a></p></article></main></div></body></html>`,
);

const lastmod = now.toISOString();
await fs.writeFile(
  path.join(DIST, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages
    .map((pg) => `  <url><loc>${SITE_URL}/${pg.pathKey}</loc><lastmod>${lastmod}</lastmod></url>`)
    .join('\n')}\n</urlset>\n`,
);
await fs.writeFile(path.join(DIST, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`);
if (pubId) await fs.writeFile(path.join(DIST, 'ads.txt'), `google.com, ${pubId.replace(/^ca-/, '')}, DIRECT, f08c47fec0942fa0\n`);
await fs.writeFile(
  path.join(DIST, 'manifest.webmanifest'),
  JSON.stringify(
    {
      name: config.siteName,
      short_name: config.siteName,
      description: config.tagline,
      lang: 'ar',
      dir: 'rtl',
      start_url: './',
      display: 'standalone',
      background_color: '#f6f7f9',
      theme_color: '#0f766e',
      icons: [
        { src: 'assets/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: 'assets/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
        { src: 'assets/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
    null,
    2,
  ),
);
await fs.writeFile(path.join(DIST, '.nojekyll'), '');

console.log(`Built ${pages.length} pages → dist/  (USD=${fmt(cur.rates.USD)} EGP, gold21=${fmt(cur.gold[21], 0)} EGP (${goldMode}, ${cur.gold.premiumPct >= 0 ? '+' : ''}${fmt(cur.gold.premiumPct, 1)}% vs intl)${prev ? `, vs ${prevKey}` : ', no previous day yet'}${PREVIEW ? ', PREVIEW' : ''})`);
