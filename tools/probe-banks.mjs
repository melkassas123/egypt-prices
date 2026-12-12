// One-off probe #3: which Egyptian bank pages can be parsed from GitHub's servers?
import fs from 'node:fs/promises';
import { parseBoard } from '../scripts/lib/bank-parse.mjs';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const mid = { USD: 54.24, EUR: 58.8, GBP: 70.5, SAR: 14.46, AED: 14.77, KWD: 174, QAR: 14.9, OMR: 141, BHD: 144.2, JOD: 76.5, CHF: 63, CAD: 37.8, AUD: 35.4, CNY: 8.1 };
const T = [
  ['hdb', 'https://www.hdb-egy.com/en/modern_currency'],
  ['egbank', 'https://www.eg-bank.com/'],
  ['egbank-rates', 'https://www.eg-bank.com/En/ExchangeRates'],
  ['ca', 'https://www.ca-egypt.com/'],
  ['ca-rates', 'https://www.ca-egypt.com/en/personal-banking/exchange-rates/'],
  ['adcb', 'https://www.adcb.com.eg/'],
  ['abk', 'https://www.abkegypt.com/en/Business/Treasury/Currency-Converter-and-Exchange-Rates'],
  ['albaraka', 'https://www.albaraka.com.eg/personal/exchange-rates/'],
  ['fabmisr', 'https://www.fabmisr.com.eg/en/fx-rates'],
  ['nbk', 'https://www.nbk.com/egypt/personal/currency-rates.html'],
  ['saib', 'https://www.saib.com.eg/'],
  ['faisal', 'https://www.faisalbank.com.eg/'],
  ['scb', 'https://www.scbank.com.eg/'],
  ['enbd', 'https://www.emiratesnbd.com.eg/'],
  ['nxt', 'https://www.banknxt.com/'],
  ['aibank', 'https://www.aibank.com.eg/'],
  ['ubeg', 'https://www.ubeg.com/'],
  ['midbank', 'https://www.midbank.com.eg/'],
  ['attijari', 'https://www.attijariwafabank.com.eg/'],
  ['arabbank', 'https://www.arabbank.com.eg/'],
  ['ebank', 'https://www.ebank.com.eg/'],
  ['aaib', 'https://www.aaib.com/'],
  ['alexbank', 'https://www.alexbank.com/en/retail/currencies-exchange-rates.html'],
  ['nbe', 'https://www.nbe.com.eg/NBE/E/'],
  ['cib', 'https://www.cibeg.com/en/currency-converter'],
  ['bdc', 'https://www.bdc.com.eg/bdcwebsite/home/currencies.html'],
];
const out = [];
async function get(url) {
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 20000);
  try { const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': UA, 'Accept-Language': 'en,ar;q=0.8' } }); return { status: r.status, url: r.url, body: await r.text() }; }
  finally { clearTimeout(t); }
}
for (const [name, url] of T) {
  const r = { name, url };
  try {
    const res = await get(url);
    r.status = res.status; r.final = res.url; r.len = res.body.length;
    r.parsed = parseBoard(res.body, mid);
    r.n = Object.keys(r.parsed).length;
    if (!r.n) {
      const body = res.body;
      r.links = [...new Set([...body.matchAll(/href="([^"]*(?:rate|Rate|currenc|Currenc|exchange|Exchange|fx|FX)[^"]*)"/g)].map((m) => m[1]))].slice(0, 12);
      r.api = [...new Set([...body.matchAll(/["'`]((?:https?:\/\/[^"'`]+)?\/[^"'`\s]*(?:api|Api|API|asmx|svc|json|Json|Rates|rates|Currenc|currenc)[^"'`\s]*)["'`]/g)].map((m) => m[1]))].slice(0, 20);
      r.scripts = [...body.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1]).slice(0, 15);
      const i = body.search(/US ?Dollar|USD|دولار/i); r.snip = i >= 0 ? body.slice(Math.max(0, i - 200), i + 500).replace(/\s+/g, ' ') : '';
    }
  } catch (e) { r.error = String(e.cause?.code || e.message); }
  out.push(r);
  console.log(name.padEnd(13), String(r.status ?? r.error).padEnd(12), 'parsed:', r.n ?? 0, r.parsed?.USD ? `USD ${r.parsed.USD.buy}/${r.parsed.USD.sell}` : '');
}
// NBE / CIB / AlexBank: look inside their JavaScript for the address the page loads rates from
for (const name of ['nbe', 'cib', 'alexbank']) {
  const r = out.find((x) => x.name === name);
  if (!r?.scripts?.length) continue;
  r.jsHints = [];
  for (const src of r.scripts.slice(0, 8)) {
    try {
      const abs = new URL(src, r.final || r.url).href;
      const js = (await get(abs)).body;
      const hits = [...new Set([...js.matchAll(/["'`]([^"'`\s]{0,80}(?:Rate|rate|Currenc|currenc|Exchange|exchange)[^"'`\s]{0,80})["'`]/g)].map((m) => m[1]))].filter((h) => h.includes('/')).slice(0, 15);
      if (hits.length) r.jsHints.push({ src: abs, hits });
    } catch (e) {}
  }
}
await fs.writeFile('probe-results.json', JSON.stringify(out, null, 1));
