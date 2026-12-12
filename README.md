# سعر النهارده — Egypt currency & gold prices

A free, Arabic, mobile-first website that shows the US dollar and 15 other currencies against the Egyptian pound, plus gold prices per gram (24/22/21/18/14), the gold pound and the ounce. No sign-up and no login. There's one ad at the top of each page and one at the bottom.

## How it works

```
every hour (GitHub Actions, free)
  └─ scripts/fetch-data.mjs   → gets prices, checks them, saves data/latest.json + data/history.json
  └─ scripts/build.mjs        → generates plain HTML pages into dist/
  └─ deploys dist/ to GitHub Pages (free hosting)
```

- **No server to maintain.** The site is static HTML, so it's fast and costs nothing to host.
- **Safe by design.** Every price is sanity-checked, each data source has a fallback, and if all sources fail the site keeps the last good prices and shows a small "couldn't update" notice. It never publishes broken numbers.
- **Change arrows** (▲▼ vs yesterday) appear automatically from the second day onwards, once there's a previous day in `data/history.json`.

### Pages generated (21)
| Page | What it targets in search |
|---|---|
| `/` | سعر الدولار والذهب اليوم في مصر |
| `/gold/` | سعر الذهب اليوم في مصر (+ gold calculator) |
| `/usd/`, `/sar/`, `/eur/`, `/kwd/` … (16) | سعر الريال السعودي اليوم في مصر, etc. (+ converter + quick conversion tables) |
| `/about/`, `/privacy/`, `/contact/` | Required for AdSense approval |

Also: `sitemap.xml`, `robots.txt`, `manifest.webmanifest` (lets people add the site to their phone's home screen), `ads.txt` (created automatically once you add your AdSense ID), and a 404 page.

## Going live (one-time setup)

### 1. Put the code on GitHub
Create a **public** repository (GitHub Pages is free for public repos) and push this folder to the `main` branch.

### 2. Turn on GitHub Pages
Repo → **Settings → Pages → Build and deployment → Source: GitHub Actions**.

### 3. Run it once
Repo → **Actions → "Update prices & deploy" → Run workflow**. After about a minute the site is live at `https://<your-username>.github.io/<repo-name>/`. From then on it updates itself every hour.

### 4. Connect your domain (needed for AdSense)
1. Buy a domain (e.g. from Namecheap or Cloudflare; a `.com` costs about $10–15 a year).
2. At your domain provider, add these DNS records:
   - `A` records for `@` → `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
   - `CNAME` record for `www` → `<your-username>.github.io`
3. Repo → **Settings → Pages → Custom domain** → enter your domain → Save, then tick **Enforce HTTPS** once it's available.
4. In `site.config.json`, set `"siteUrl": "https://yourdomain.com"` and commit.

### 5. Turn on ads (Google AdSense)
1. Sign up at <https://adsense.google.com> with your own Google account and add your domain. Approval usually takes from a few days to a few weeks.
2. Copy your publisher ID (looks like `ca-pub-1234567890123456`) into `site.config.json` → `adsense.client` and commit. This adds the verification code and `ads.txt` automatically.
3. After approval, create **two Display ad units** in AdSense (e.g. "Top" and "Bottom"), then put their slot IDs into `adsense.slotTop` and `adsense.slotBottom`.
4. **Don't turn on "Auto ads"** in AdSense. Auto ads would place extra ads all over the page, and the site is designed for just the two fixed slots.
5. If you get visitors from Europe or the UK, turn on Google's consent message in AdSense → **Privacy & messaging**. No code change is needed.

The ad slots have a fixed reserved height so the page doesn't jump when an ad loads, and they hide themselves if Google has no ad to show.

## Settings — `site.config.json`
| Key | What it does |
|---|---|
| `siteName` | Name shown in the header, titles and share messages |
| `siteUrl` | Your live URL (used for canonical links, sitemap and social sharing) |
| `contactEmail` | Shown on the contact and privacy pages |
| `adsense.client` / `slotTop` / `slotBottom` | Your AdSense IDs (leave empty until you have them) |
| `googleAnalyticsId` | Optional, e.g. `G-XXXXXXX` |

To add or remove currencies, edit `scripts/lib/currencies.mjs`.

## Data sources
- **Exchange rates:** [ExchangeRate-API](https://www.exchangerate-api.com) open access. It's free, allows commercial use, updates once a day, and **requires the attribution link** that's already in the footer (don't remove it). The fallback is the free [fawazahmed0 currency API](https://github.com/fawazahmed0/exchange-api) (CC0).
- **Gold:** [gold-api.com](https://gold-api.com) live gold price in USD per ounce (commercial use allowed), with the fawazahmed0 API as fallback. The EGP price per gram = ounce price × USD/EGP ÷ 31.1035 × karat/24.

### Known limitations
- Currency rates update **once a day** (that's what the free source provides). Gold updates **every hour**. Paid data plans can update more often if you need that later.
- The rates shown are mid-market. Banks show separate buy/sell prices, which differ slightly.
- Gold prices are calculated from the **global** price. Prices at gold shops in Egypt add workmanship (مصنعية), a hallmark fee (دمغة) and the dealer's margin, and the local market can sit slightly above or below the global price. The site explains this to visitors.

## Run it on your computer (optional)
Requires Node.js 20 or newer; there are no packages to install.
```bash
node scripts/fetch-data.mjs   # get fresh prices
node scripts/build.mjs        # build into dist/
npm run preview               # build with ad placeholders and open a local server
```

## Project layout
```
site.config.json              ← your settings
scripts/fetch-data.mjs        ← gets and validates prices
scripts/build.mjs             ← generates all pages
scripts/lib/currencies.mjs    ← currency list, karats
src/assets/                   ← CSS, JS, fonts (Cairo, OFL licence), icons
data/latest.json              ← latest prices (updated hourly by the bot)
data/history.json             ← one snapshot per day (for ▲▼ arrows)
.github/workflows/update-and-deploy.yml ← the hourly job
```
