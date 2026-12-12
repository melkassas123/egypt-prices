// One-off probe: which Egyptian local gold price pages can be read from GitHub's servers?
import fs from 'node:fs/promises';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const T = [
  ['isagha-prices', 'https://market.isagha.com/prices'],
  ['isagha-home', 'https://isagha.com/'],
  ['edahab', 'https://edahabapp.com/'],
  ['masrawy', 'https://www.masrawy.com/Gold'],
  ['btc', 'https://www.btcegyptgold.com/'],
  ['dahabmasr', 'https://dahabmasr.com/'],
];
await fs.mkdir('probe-out', { recursive: true });
const summary = [];
for (const [name, url] of T) {
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 20000);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': UA, 'Accept-Language': 'ar,en;q=0.8' } });
    const body = await r.text();
    await fs.writeFile(`probe-out/${name}.html`, body);
    const text = body.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
    const hits = [...text.matchAll(/21/g)].slice(0, 8).map((m) => text.slice(Math.max(0, m.index - 60), m.index + 90));
    summary.push({ name, url, status: r.status, finalUrl: r.url, bytes: body.length, hits });
  } catch (e) { summary.push({ name, url, error: String(e.message || e) }); }
  finally { clearTimeout(t); }
}
await fs.writeFile('probe-out/summary.json', JSON.stringify(summary, null, 1));
console.log(JSON.stringify(summary.map(({ hits, ...s }) => s), null, 1));
