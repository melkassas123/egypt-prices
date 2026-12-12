// Builds the static site into dist/ from data/latest.json + data/history.json.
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

const SITE_URL = config.siteUrl.replace(/\/+$/, '');
const BASE_PATH = new URL(SITE_URL + '/').pathname; // "/" or "/repo/"
const now = new Date();

// ---------------------------------------------------------------- helpers
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const nf = {};
const fmt = (n, d = 2) => (nf[d] ??= new Intl.NumberFormat('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })).format(n);
const cairoDay = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(d);
const arDateTime = (d) =>
  new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
    timeZone: 'Africa/Cairo', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit',
  }).format(d);
const arDate = (d) =>
  new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(d);
const arShortDate = (d) => new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'long' }).format(d);

// ---------------------------------------------------------------- prices
const egpPer = (code, usd) => (code === 'EGP' ? 1 : usd.EGP / usd[code]);
const goldGram = (xauUsd, usd, k) => ((xauUsd * usd.EGP) / TROY_OUNCE_GRAMS) * (k / 24);

function snapshot(usd, xauUsd) {
  const rates = { EGP: 1 };
  for (const c of CURRENCIES) rates[c.code] = egpPer(c.code, usd);
  const gold = {};
  for (const { k } of KARATS) gold[k] = goldGram(xauUsd, usd, k);
  gold.pound = gold[21] * GOLD_POUND_GRAMS;
  gold.ounceEgp = xauUsd * usd.EGP;
  gold.ounceUsd = xauUsd;
  return { rates, gold };
}

const cur = snapshot(latest.fx.usd, latest.gold.xauUsd);
const today = cairoDay(now);
const prevKey = Object.keys(history.days).filter((d) => d < today).sort().pop();
const prev = prevKey ? snapshot(history.days[prevKey].usd, history.days[prevKey].xauUsd) : null;
const yesterdayKey = cairoDay(new Date(now.getTime() - 864e5));
const prevLabel = prevKey === yesterdayKey ? 'عن أمس' : prevKey ? `عن ${arShortDate(new Date(prevKey + 'T12:00:00Z'))}` : '';

const fxUpdated = new Date(latest.fx.updatedAt);
const goldUpdated = new Date(latest.gold.updatedAt);
const fetchedAt = new Date(latest.fetchedAt);
const stale = !PREVIEW && (latest.fx.stale || latest.gold.stale || now - fetchedAt > 6 * 3600e3);

function chip(curV, prevV, d = 2, { full = false } = {}) {
  if (prevV == null || !Number.isFinite(prevV) || prevV === 0) return '';
  const diff = curV - prevV;
  const pct = (diff / prevV) * 100;
  if (Math.abs(pct) < 0.005) return `<span class="chg flat">ثابت${full ? ' ' + prevLabel : ''}</span>`;
  const up = diff > 0;
  const verb = up ? 'ارتفع' : 'انخفض';
  return `<span class="chg ${up ? 'up' : 'down'}"><span aria-hidden="true">${up ? '▲' : '▼'}</span> ${full ? verb : `<span class="sr-only">${verb}</span>`} <bdi>${fmt(Math.abs(diff), d)}</bdi> <bdi>(${fmt(Math.abs(pct), 2)}%)</bdi>${full ? ' ' + prevLabel : ''}</span>`;
}
function miniChip(curV, prevV) {
  if (prevV == null || !Number.isFinite(prevV) || prevV === 0) return '<span class="muted">—</span>';
  const pct = ((curV - prevV) / prevV) * 100;
  if (Math.abs(pct) < 0.005) return '<span class="chg flat">0.00%</span>';
  const up = pct > 0;
  return `<span class="chg ${up ? 'up' : 'down'}"><span aria-hidden="true">${up ? '▲' : '▼'}</span> <bdi>${fmt(Math.abs(pct), 2)}%</bdi></span>`;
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

function layout({ pathKey, title, description, body, data = null, depth = pathKey ? pathKey.split('/').filter(Boolean).length : 0 }) {
  const p = depth ? '../'.repeat(depth) : './';
  const link = (to) => p + to + (PREVIEW ? 'index.html' : '');
  const canonical = `${SITE_URL}/${pathKey}`;
  const nav = [
    ['', 'الرئيسية'],
    ['usd/', 'الدولار'],
    ['gold/', 'الذهب'],
  ]
    .map(([to, label]) => `<a href="${link(to)}"${to === pathKey ? ' aria-current="page"' : ''}>${label}</a>`)
    .join('');
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: config.siteName,
    alternateName: config.siteNameLatin,
    url: SITE_URL + '/',
    inLanguage: 'ar-EG',
  };
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
${PREVIEW ? `<meta name="claude:search" content="Preview of an Arabic website showing the US dollar, other currencies and gold prices in Egyptian pounds. Visitors read today's rates, convert between currencies, and calculate gold value by weight and karat. Mobile-first layout with teal header, price cards, rate tables and placeholder ad spaces at the top and bottom.">` : ''}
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
    <nav class="nav">${nav}</nav>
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
    <nav class="footer-nav"><a href="${link('')}">الرئيسية</a><a href="${link('gold/')}">أسعار الذهب</a><a href="${link('about/')}">عن الموقع</a><a href="${link('privacy/')}">سياسة الخصوصية</a><a href="${link('contact/')}">تواصل معنا</a></nav>
    <p class="sources">أسعار العملات: <a href="https://www.exchangerate-api.com" rel="noopener">Rates By Exchange Rate API</a> · سعر الذهب العالمي: <a href="https://gold-api.com" rel="noopener">gold-api.com</a></p>
    <p>الأسعار المعروضة استرشادية للمعلومة فقط، وليست نصيحة مالية أو استثمارية.</p>
    <p>© ${now.getFullYear()} ${esc(config.siteName)}</p>
  </div>
</footer>
${data ? `<script>window.__DATA__=${JSON.stringify(data)}</script>` : ''}
<script src="${p}assets/app.js?v=${ver}" defer></script>
</body>
</html>
`;
}

// ---------------------------------------------------------------- shared sections
const allCurrencies = [EGP, ...CURRENCIES];
const clientData = {
  rates: Object.fromEntries(Object.entries(cur.rates).map(([k, v]) => [k, +v.toFixed(6)])),
  gold24: +cur.gold[24].toFixed(4),
  names: Object.fromEntries(allCurrencies.map((c) => [c.code, c.short])),
  fetchedAt: latest.fetchedAt,
};

const updatedLine = () =>
  `<p class="updated">آخر تحديث: <time datetime="${latest.fetchedAt}" data-ts="${latest.fetchedAt}">${esc(arDateTime(fetchedAt))}</time> بتوقيت القاهرة <span class="ago" data-ago="${latest.fetchedAt}"></span>${prev ? ` · الأسهم توضح التغيّر ${prevLabel}` : ''}</p>`;

function priceCard({ label, value, unit, d = 2, prevValue, href, accent = '', full = false }) {
  const inner = `<span class="pc-label">${label}</span>
<span class="pc-value"><bdi>${fmt(value, d)}</bdi> <small>${unit}</small></span>
${chip(value, prevValue, d, { full }) || `<span class="chg flat">&nbsp;</span>`}`;
  return href ? `<a class="price-card ${accent}" href="${href}">${inner}</a>` : `<div class="price-card ${accent}">${inner}</div>`;
}

function converter(fromCode = 'USD', toCode = 'EGP', amount = 1) {
  const opts = (sel) =>
    allCurrencies.map((c) => `<option value="${c.code}"${c.code === sel ? ' selected' : ''}>${c.flag} ${c.name} (${c.code})</option>`).join('');
  const result = (amount * cur.rates[fromCode]) / cur.rates[toCode];
  const fromC = allCurrencies.find((c) => c.code === fromCode);
  const toC = allCurrencies.find((c) => c.code === toCode);
  return `<section class="card converter" id="converter" aria-labelledby="conv-h">
<h2 id="conv-h">محوّل العملات</h2>
<label class="field"><span>المبلغ</span><input id="conv-amount" type="text" inputmode="decimal" autocomplete="off" value="${amount}" aria-label="المبلغ"></label>
<div class="conv-row">
  <label class="field f-from"><span>من</span><select id="conv-from">${opts(fromCode)}</select></label>
  <button type="button" id="conv-swap" class="swap" aria-label="بدّل العملتين">⇄</button>
  <label class="field f-to"><span>إلى</span><select id="conv-to">${opts(toCode)}</select></label>
</div>
<p class="conv-result" id="conv-result" aria-live="polite"><bdi>${fmt(amount, amount % 1 ? 2 : 0)}</bdi> ${fromC.short} = <strong><bdi>${fmt(result, result < 0.01 ? 4 : 2)}</bdi> ${toC.short}</strong></p>
</section>`;
}

function goldGrid(link, { full = false } = {}) {
  const karats = full ? KARATS : KARATS.filter((x) => [24, 21, 18].includes(x.k));
  const cards = karats
    .map(({ k, label }) =>
      priceCard({ label: `جرام ${label}`, value: cur.gold[k], unit: 'جنيه', d: 0, prevValue: prev?.gold[k], accent: k === 21 ? 'gold hl' : 'gold' }),
    )
    .join('');
  const pound = priceCard({ label: 'الجنيه الذهب', value: cur.gold.pound, unit: 'جنيه', d: 0, prevValue: prev?.gold.pound, accent: 'gold' });
  const extra = full
    ? priceCard({ label: 'أوقية الذهب بالجنيه', value: cur.gold.ounceEgp, unit: 'جنيه', d: 0, prevValue: prev?.gold.ounceEgp, accent: 'gold' }) +
      priceCard({ label: 'أوقية الذهب بالدولار', value: cur.gold.ounceUsd, unit: 'دولار', d: 2, prevValue: prev?.gold.ounceUsd, accent: 'gold' })
    : '';
  return `<div class="grid gold-grid">${cards}${pound}${extra}</div>`;
}

function ratesTable(link, exclude = null) {
  const rows = CURRENCIES.filter((c) => c.code !== exclude)
    .map(
      (c) => `<tr>
<td><a href="${link(c.slug + '/')}"><span class="flag" aria-hidden="true">${c.flag}</span> ${c.name}${c.unit > 1 ? ` <small>(لكل ${c.unit})</small>` : ''}</a></td>
<td class="num"><bdi>${fmt(cur.rates[c.code] * c.unit)}</bdi></td>
<td class="num">${miniChip(cur.rates[c.code], prev?.rates[c.code])}</td>
</tr>`,
    )
    .join('');
  return `<table class="rates-table">
<thead><tr><th scope="col">العملة</th><th scope="col" class="num">السعر بالجنيه</th><th scope="col" class="num">التغيّر</th></tr></thead>
<tbody>${rows}</tbody></table>`;
}

const shareBlock = (text) =>
  `<section class="share"><button type="button" class="btn-share" data-share="${esc(text)}">شارك الأسعار على واتساب</button></section>`;

const faq = (items) =>
  `<section class="card faq" aria-labelledby="faq-h"><h2 id="faq-h">أسئلة شائعة</h2>${items
    .map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`)
    .join('')}</section>`;

const FAQ_GENERAL = [
  ['كم مرة يتم تحديث الأسعار؟', 'يتحدث الموقع تلقائيًا كل ساعة. سعر الذهب العالمي يتغير مع كل تحديث، بينما يُحدِّث مزوّد أسعار العملات بياناته مرة يوميًا. وقت آخر تحديث مكتوب أعلى الصفحة.'],
  ['هل هذا هو سعر البنك؟', 'السعر المعروض هو متوسط سعر السوق للعملة. البنوك وشركات الصرافة تحدد سعرًا للشراء وآخر للبيع، وعادةً يختلفان قليلًا عن هذا السعر.'],
  ['لماذا يختلف سعر الذهب عند الصاغة؟', 'سعر الجرام هنا محسوب من السعر العالمي لأوقية الذهب وسعر الدولار مقابل الجنيه. عند الشراء من محل الصاغة تُضاف المصنعية والدمغة وهامش ربح التاجر، وقد يختلف سعر السوق المحلي قليلًا حسب العرض والطلب.'],
  ['ما هو الجنيه الذهب؟', 'الجنيه الذهب وزنه 8 جرامات من الذهب عيار 21، لذلك سعره يساوي تقريبًا 8 أضعاف سعر جرام عيار 21، بالإضافة إلى المصنعية.'],
];
const FAQ_GOLD = [
  ['ما الفرق بين عيار 24 و21 و18؟', 'العيار يوضح نسبة الذهب الخالص في القطعة: عيار 24 ذهب خالص تقريبًا، وعيار 21 فيه 87.5% ذهب، وعيار 18 فيه 75% ذهب. لذلك سعر جرام عيار 21 = سعر جرام عيار 24 × 21 ÷ 24.'],
  FAQ_GENERAL[2],
  FAQ_GENERAL[3],
  ['ما هي أوقية الذهب؟', 'الأوقية (أونصة تروي) تساوي 31.1 جرامًا تقريبًا، وهي الوحدة التي يُسعَّر بها الذهب عالميًا بالدولار.'],
];

// ---------------------------------------------------------------- pages
const pages = [];
const usdC = CURRENCIES[0];

pages.push({
  pathKey: '',
  title: `سعر الدولار والذهب اليوم في مصر | ${config.siteName}`,
  description: `سعر الدولار اليوم في مصر ${fmt(cur.rates.USD)} جنيه، وجرام الذهب عيار 21 بـ ${fmt(cur.gold[21], 0)} جنيه. أسعار العملات والذهب مقابل الجنيه المصري مع محوّل عملات، بتحديث تلقائي.`,
  data: clientData,
  body: (link) => `
<section class="hero">
  <h1>سعر الدولار والذهب اليوم في مصر</h1>
  <p class="date">${esc(arDate(now))}</p>
  <div class="grid two">
    ${priceCard({ label: '🇺🇸 الدولار الأمريكي', value: cur.rates.USD, unit: 'جنيه', prevValue: prev?.rates.USD, href: link('usd/'), accent: 'accent' })}
    ${priceCard({ label: 'جرام الذهب عيار 21', value: cur.gold[21], unit: 'جنيه', d: 0, prevValue: prev?.gold[21], href: link('gold/'), accent: 'gold hl' })}
  </div>
  ${updatedLine()}
</section>
${converter('USD', 'EGP', 1)}
<section class="card" aria-labelledby="gold-h">
  <h2 id="gold-h">أسعار الذهب اليوم</h2>
  ${goldGrid(link)}
  <p class="note">بدون المصنعية. <a href="${link('gold/')}">كل أسعار الذهب وحاسبة الذهب ←</a></p>
</section>
<section class="card" id="currencies" aria-labelledby="cur-h">
  <h2 id="cur-h">أسعار العملات مقابل الجنيه المصري</h2>
  ${ratesTable(link)}
</section>
${shareBlock(`سعر الدولار النهارده ${fmt(cur.rates.USD)} جنيه، وجرام الذهب عيار 21 بـ ${fmt(cur.gold[21], 0)} جنيه 👇`)}
${faq(FAQ_GENERAL)}`,
});

pages.push({
  pathKey: 'gold/',
  title: `سعر الذهب اليوم في مصر عيار 21 و24 و18 | ${config.siteName}`,
  description: `سعر جرام الذهب اليوم في مصر: عيار 21 بـ ${fmt(cur.gold[21], 0)} جنيه، وعيار 24 بـ ${fmt(cur.gold[24], 0)} جنيه، والجنيه الذهب بـ ${fmt(cur.gold.pound, 0)} جنيه. مع حاسبة الذهب، بتحديث كل ساعة.`,
  data: clientData,
  body: (link) => `
<section class="hero">
  <h1>سعر الذهب اليوم في مصر</h1>
  <p class="date">${esc(arDate(now))}</p>
  ${goldGrid(link, { full: true })}
  ${updatedLine()}
  <p class="note">الأسعار محسوبة من السعر العالمي للأوقية (${fmt(cur.gold.ounceUsd)} دولار) وسعر الدولار (${fmt(cur.rates.USD)} جنيه)، ولا تشمل المصنعية أو الدمغة.</p>
</section>
<section class="card gold-calc" aria-labelledby="gc-h">
  <h2 id="gc-h">حاسبة الذهب</h2>
  <div class="conv-row">
    <label class="field"><span>الوزن بالجرام</span><input id="gold-grams" type="text" inputmode="decimal" autocomplete="off" value="10"></label>
    <label class="field"><span>العيار</span><select id="gold-karat">${KARATS.map(({ k, label }) => `<option value="${k}"${k === 21 ? ' selected' : ''}>${label}</option>`).join('')}</select></label>
  </div>
  <p class="conv-result" id="gold-result" aria-live="polite">قيمة 10 جرام عيار 21 = <strong><bdi>${fmt(cur.gold[21] * 10, 0)}</bdi> جنيه</strong></p>
  <p class="note">القيمة بدون المصنعية.</p>
</section>
${shareBlock(`سعر جرام الذهب عيار 21 النهارده ${fmt(cur.gold[21], 0)} جنيه، وعيار 24 بـ ${fmt(cur.gold[24], 0)} جنيه 👇`)}
${faq(FAQ_GOLD)}`,
});

const QUICK_FOREIGN = [1, 5, 10, 20, 50, 100, 200, 500, 1000];
const QUICK_EGP = [100, 500, 1000, 2000, 5000, 10000, 50000, 100000];

for (const c of CURRENCIES) {
  const rate = cur.rates[c.code];
  const unitText = c.unit > 1 ? `${c.unit} ${c.short}` : c.short;
  pages.push({
    pathKey: `${c.slug}/`,
    title: `سعر ${c.name} اليوم في مصر مقابل الجنيه | ${config.siteName}`,
    description: `سعر ${c.name} (${c.code}) اليوم مقابل الجنيه المصري: ${c.unit > 1 ? `كل ${c.unit} ${c.short} = ` : ''}${fmt(rate * c.unit)} جنيه. محوّل عملات وجدول تحويل سريع، بتحديث تلقائي.`,
    data: clientData,
    body: (link) => `
<section class="hero">
  <h1>سعر ${c.name} اليوم في مصر</h1>
  <p class="date">${esc(arDate(now))}</p>
  <div class="grid one">
    ${priceCard({ label: `${c.flag} ${c.unit > 1 ? `${c.unit} ${c.short}` : `1 ${c.short}`} بالجنيه المصري`, value: rate * c.unit, unit: 'جنيه', prevValue: prev ? prev.rates[c.code] * c.unit : null, accent: 'accent', full: true })}
  </div>
  ${updatedLine()}
</section>
${converter(c.code, 'EGP', c.unit)}
<section class="card" aria-labelledby="q-h">
  <h2 id="q-h">جدول تحويل سريع</h2>
  <div class="grid two tables">
    <table class="mini-table"><caption>من ${c.short} إلى جنيه</caption><thead><tr><th scope="col">${c.short}</th><th scope="col" class="num">بالجنيه</th></tr></thead><tbody>
      ${QUICK_FOREIGN.map((n) => `<tr><td><bdi>${fmt(n * c.unit, 0)}</bdi></td><td class="num"><bdi>${fmt(n * c.unit * rate)}</bdi></td></tr>`).join('')}
    </tbody></table>
    <table class="mini-table"><caption>من جنيه إلى ${c.short}</caption><thead><tr><th scope="col">جنيه</th><th scope="col" class="num">${c.short}</th></tr></thead><tbody>
      ${QUICK_EGP.map((n) => `<tr><td><bdi>${fmt(n, 0)}</bdi></td><td class="num"><bdi>${fmt(n / rate)}</bdi></td></tr>`).join('')}
    </tbody></table>
  </div>
</section>
<section class="card" aria-labelledby="o-h">
  <h2 id="o-h">عملات أخرى</h2>
  ${ratesTable(link, c.code)}
</section>
${shareBlock(`سعر ${c.name} النهارده: ${unitText} = ${fmt(rate * c.unit)} جنيه 👇`)}`,
  });
}

const textPage = (pathKey, title, description, html) =>
  pages.push({ pathKey, title: `${title} | ${config.siteName}`, description, body: () => `<article class="card prose"><h1>${title}</h1>${html}</article>` });

textPage('about/', 'عن الموقع', `${config.siteName}: موقع مجاني لأسعار الدولار والعملات والذهب في مصر.`, `
<p><strong>${esc(config.siteName)}</strong> موقع مجاني يعرض سعر الدولار والعملات الأجنبية مقابل الجنيه المصري، وأسعار الذهب في مصر بكل العيارات، بدون تسجيل وبدون تطبيقات.</p>
<h2>من أين تأتي الأسعار؟</h2>
<p>أسعار العملات من <a href="https://www.exchangerate-api.com" rel="noopener">ExchangeRate-API</a>، وسعر الذهب العالمي من <a href="https://gold-api.com" rel="noopener">gold-api.com</a>. نحسب سعر جرام الذهب بالجنيه من سعر الأوقية بالدولار وسعر الدولار مقابل الجنيه، ثم حسب نسبة الذهب في كل عيار.</p>
<h2>كم مرة تتحدث الأسعار؟</h2>
<p>يتحدث الموقع تلقائيًا كل ساعة. سعر الذهب العالمي يتغير مع كل تحديث، وأسعار العملات يُحدِّثها المزوّد مرة يوميًا.</p>
<h2>تنبيه</h2>
<p>الأسعار المعروضة استرشادية للمعلومة فقط، وقد تختلف عن أسعار البيع والشراء في البنوك وشركات الصرافة ومحلات الصاغة. الموقع لا يقدم نصائح مالية أو استثمارية.</p>`);

textPage('privacy/', 'سياسة الخصوصية', `سياسة الخصوصية لموقع ${config.siteName}.`, `
<p>نحترم خصوصيتك. توضّح هذه الصفحة البيانات التي قد تُجمع عند استخدامك للموقع.</p>
<h2>لا تسجيل ولا بيانات شخصية</h2>
<p>الموقع لا يطلب منك إنشاء حساب أو إدخال أي بيانات شخصية. اختياراتك في محوّل العملات (مثل آخر عملات استخدمتها) تُحفظ على جهازك فقط داخل المتصفح.</p>
<h2>الإعلانات وملفات تعريف الارتباط (الكوكيز)</h2>
<p>نعرض إعلانات من خلال Google AdSense. تستخدم Google وشركاؤها ملفات تعريف الارتباط لعرض إعلانات بناءً على زياراتك السابقة لهذا الموقع أو لمواقع أخرى. يمكنك إيقاف الإعلانات المخصّصة من <a href="https://adssettings.google.com" rel="noopener">إعدادات الإعلانات في Google</a>، ومعرفة المزيد عن <a href="https://policies.google.com/technologies/partner-sites" rel="noopener">طريقة استخدام Google للبيانات في مواقع الشركاء</a>.</p>
<h2>إحصائيات الزيارات</h2>
<p>قد نستخدم أدوات إحصاء (مثل Google Analytics) لمعرفة عدد الزيارات والصفحات الأكثر استخدامًا بشكل مجمّع، بهدف تحسين الموقع.</p>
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

console.log(`Built ${pages.length} pages → dist/  (USD=${fmt(cur.rates.USD)} EGP, gold21=${fmt(cur.gold[21], 0)} EGP${prev ? `, vs ${prevKey}` : ', no previous day yet'}${PREVIEW ? ', PREVIEW' : ''})`);
