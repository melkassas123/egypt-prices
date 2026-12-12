// One-off probe #2: look inside the Bank of Alexandria page for the rates table.
import fs from 'node:fs/promises';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const out = [];
for (const [name, url] of [['alexbank', 'https://www.alexbank.com/en/retail/currencies-exchange-rates.html'], ['nbe-root', 'https://www.nbe.com.eg/NBE/E/']]) {
  const r = { name };
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    const body = await res.text();
    r.status = res.status; r.len = body.length;
    const idx = [...body.matchAll(/US Dollar|USD/g)].map((m) => m.index).filter((i) => i > 5000).slice(0, 6);
    r.snippets = idx.map((i) => body.slice(i - 400, i + 700).replace(/\s+/g, ' '));
  } catch (e) { r.error = String(e.cause?.code || e.message); }
  out.push(r);
}
await fs.writeFile('probe-results.json', JSON.stringify(out, null, 1));
