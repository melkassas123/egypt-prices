// One-off probe: which bank rate pages can be read from GitHub's servers? Writes probe-results.json.
import fs from 'node:fs/promises';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const targets = [
  ['cbe-official', 'https://www.cbe.org.eg/en/economic-research/statistics/cbe-exchange-rates'],
  ['cbe-market', 'https://www.cbe.org.eg/en/economic-research/statistics/exchange-rates'],
  ['banquemisr', 'https://www.banquemisr.com/en/Home/CAPITAL-MARKETS/Exchange-Rates-and-Currencies'],
  ['nbe-spa', 'https://www.nbe.com.eg/NBE/E/#/EN/ExchangeRatesAndCurrency'],
  ['nbe-old', 'https://www.nbe.com.eg/en/ExchangeRate.aspx'],
  ['cib-page', 'https://www.cibeg.com/en/currency-converter'],
  ['cib-old-api', 'https://www.cibeg.com/_layouts/15/LINKDev.CIB.CurrenciesFunds/FundsCurrencies.aspx/GetCurrencies', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"lang":"en"}' }],
  ['alexbank', 'https://www.alexbank.com/en/retail/currencies-exchange-rates.html'],
  ['qnb', 'https://bebasata.qnb.com.eg/en/interest-fx-rates/currency-rates'],
  ['adib', 'https://www.adib.eg/Foreign-Currencies'],
  ['hsbc', 'https://www.hsbc.com.eg/foreign-exchange/rates/'],
  ['bdc', 'https://www.bdc.com.eg/bdcwebsite/home/currencies.html'],
  ['aaib', 'https://aaib.com/services/rates'],
];
const out = [];
for (const [name, url, opts = {}] of targets) {
  const r = { name, url };
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 20000);
    const res = await fetch(url, { redirect: 'follow', signal: ctrl.signal, ...opts, headers: { 'User-Agent': UA, 'Accept-Language': 'en,ar;q=0.8', ...(opts.headers || {}) } });
    clearTimeout(t);
    const body = await res.text();
    r.status = res.status; r.finalUrl = res.url; r.type = res.headers.get('content-type'); r.len = body.length;
    r.server = res.headers.get('server'); r.cf = !!res.headers.get('cf-ray');
    const i = body.search(/US Dollar|USD|دولار/i);
    r.hits = (body.match(/US Dollar|USD|دولار/gi) || []).length;
    r.snippet = i >= 0 ? body.slice(Math.max(0, i - 300), i + 1500).replace(/\s+/g, ' ') : body.slice(0, 600).replace(/\s+/g, ' ');
    // scripts/api hints for SPAs
    r.apiHints = [...new Set((body.match(/["'](\/[^"']*(?:api|Api|API|asmx|svc|json|Rates|rates|Currenc)[^"']*)["']/g) || []).slice(0, 25))];
  } catch (e) {
    r.error = String(e.cause?.code || e.message);
  }
  out.push(r);
  console.log(name, r.status ?? r.error, r.len ?? '', 'hits=' + (r.hits ?? 0));
}
await fs.writeFile('probe-results.json', JSON.stringify(out, null, 1));
