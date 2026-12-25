# HKPopLive

**Hong Kong's resident population, estimated live — births, deaths and net migration at a glance.**

Live site: <https://hkpoplive.henrylok.me/>
GitHub Pages mirror: <https://henrylok0.github.io/HKPopLive/>

HKPopLive is a static, dependency-free website (vanilla HTML/CSS/JS, no build
step) that runs identically on GitHub Pages and Cloudflare Pages. Every live
figure is a transparent model estimate anchored to official Hong Kong open
data — never a claimed real-time headcount. Each number on the site is
labelled **official baseline**, **model estimate**, or **Immigration
Department actual**.

## Features

- **Population clock** — resident population projected second by second from
  the Census and Statistics Department (C&SD) mid-2026 provisional population
  of 7,518,300, decomposed into births, deaths and net migration. Counting
  births minus deaths alone would point the wrong way (natural decrease of
  20,400 in mid-2025 to mid-2026 was outweighed by net inflow of 39,800), so
  the three flows are always shown separately, with a waterfall breakdown.
- **Deterministic seeded model** — births/deaths/net migration are
  non-homogeneous Poisson processes (month, weekday and hour-of-day weights)
  discretised into 5-minute slots drawn from a seeded hash. Every visitor at
  the same instant sees identical numbers; refreshing never resets counters.
  Today's counters carry approximate 95% Poisson uncertainty ranges.
- **Single-age pyramid** — population by sex and single year of age (0–84 plus
  85+) from C&SD Table 110-01002, with an include/exclude foreign domestic
  helpers toggle (Table 110-01002A), age-range selector with counts and
  shares, hover tooltips, and live adjustment for birthdays and today's flows.
- **Year playback 1961 → 2046** — official single-age history to 2026, then a
  cohort-component model anchored to the C&SD 2046 projected total of
  8,190,400, with two-year overlay comparison. Model years are labelled as
  projections, not official single-age forecasts.
- **"How big is your generation?"** — birth-year cohort lookup: cohort size,
  share of Hong Kong, rank among single-age cohorts, sex ratio.
- **18 districts** — 2025 land-based non-institutional population, median age,
  elderly share, land area and density (C&SD Tables 110-06811, 110-06831,
  110-02001), with a detail panel per district.
- **Border crossings, kept separate** — Immigration Department daily
  passenger trips by resident/visitor category and busiest control points.
  Trips are not people, so they never adjust the resident population.
- **Live indicators** — median age, sex ratio, dependency ratios, 65+
  population and share, centenarian model estimate, official life expectancy.
- **Trilingual UI** — Traditional Chinese (Hong Kong, default), Simplified
  Chinese and English, with browser-language detection and a remembered
  manual override. Tasteful event ticker with an off switch.
- **Shareability** — downloadable/shareable PNG share card with today's
  numbers (Web Share API where available), next-10,000 milestone ETA,
  human-scale stats, and cohort share links (`?cohort=YYYY`).
- **Official-statistics backdrop** — marriages/divorces, births by mother's
  age (estimated from age-specific fertility rates, method documented in
  `data/extra.json`), top 10 causes of death, labour force/unemployment and
  households, each with year and source.
- **2046 what-if sliders** — fertility multiplier and net migration per year
  drive the same cohort model; a scenario tool, not a forecast.
- **District choropleth** — real Home Affairs Department 18-district
  boundaries (simplified, lazy-loaded) coloured by population, elderly
  share, density or median age; click a district for details.
- **Dark mode** (follows system first visit, remembered) and a mobile
  sticky mini-counter. Sister site:
  [HKPulseLive](https://hkpulselive.henrylok.me/) miniature Hong Kong.
- **Open data out** — static JSON API (`api.json`, `data/*.json`), CSV
  download of the baseline pyramid, and an embeddable counter widget
  (`embed.html`).
- **Privacy** — no trackers, no cookies; only `localStorage` language/ticker
  preferences. PWA manifest and offline-capable service worker (network-first).
  Accessible: keyboard-operable controls, ARIA labels, reduced-motion support,
  mobile responsive.

## Data sources

| Data | Source | Vintage |
| --- | --- | --- |
| Population by sex and single age | C&SD Table 110-01002 (web-table API) | Mid-2026 provisional, released 2026-08-18 |
| Population excluding FDHs by sex and age | C&SD Table 110-01002A | Mid-2026 provisional |
| Births / deaths / net migration flows | C&SD mid-2026 population release | Mid-2025 to mid-2026: 29,700 / 50,100 / +39,800 |
| Birth and death sex splits, life expectancy | C&SD vital statistics | 2025 |
| District population, median age, area, density | C&SD Tables 110-06811, 110-06831, 110-02001 | 2025 |
| Daily border passenger traffic | Immigration Department via DATA.GOV.HK | Updated daily by GitHub Actions |
| Marriages / divorces | C&SD Tables 115-01015, 115-92001 | 2025 |
| Births by mother's age | C&SD Table 115-01016 ASFR × Table 110-01002A, scaled to Table 115-01012A total | 2025, estimated |
| Top causes of death | Department of Health / CHP leading causes (ICD-10) | 2025 |
| Labour force / unemployment | C&SD Table 210-06101 | Sep–Nov 2026 provisional |
| Domestic households / size | C&SD Tables 130-06601, 130-06602 | 2026 Q3 |
| District boundaries | Home Affairs Department via DATA.GOV.HK, simplified | Dataset updated 2026-09-12 |
| 2046 projection anchor | C&SD *Hong Kong Population Projections 2022–2046* | Total 8,190,400; 65+ share 36% excl. FDHs |

C&SD publishes thousands to one decimal; the build converts to persons. The
single-age sums reconcile exactly with the official headline sex totals
(3,411,200 male / 4,107,100 female), so no rounding adjustment was needed.

Methodology, model assumptions (Gompertz-style age/sex mortality normalised
to official deaths, working-age migration profile with an assumed 47:53 sex
split, fertility-rebound path, calibrated net migration for the 2046 anchor)
and known limitations are documented on the site itself and in
`assets/engine.js`.

## Repository layout

```
index.html                  Main page
embed.html                  Embeddable counter widget
api.json                    Static API index
population-by-age-sex.csv   Baseline pyramid download
assets/engine.js            Deterministic population model (pure, testable)
assets/i18n.js              zh-HK / zh-CN / en strings
assets/app.js               Browser UI
assets/style.css            Styles
data/population.json        Baseline + 1961–2026 history (incl./excl. FDH)
data/border.json            Latest border flows (auto-updated daily)
data/districts.json         18-district statistics
scripts/build_data.py       Rebuild data files from raw downloads in data-raw/
scripts/update_border.py    Fetch + validate ImmD CSV, rebuild data/border.json
tests/run-tests.js          Node test suite (data, model, i18n, hygiene)
docs/workflows/ci.yml            Tests on push/PR (copy to .github/workflows/)
docs/workflows/update-data.yml   Daily border-data update (commits only on change)
docs/workflows/pages.yml         GitHub Pages deployment
```

## Run locally

```bash
python3 -m http.server 8000
# open http://localhost:8000
node tests/run-tests.js
```

## Deployment

### GitHub Pages

Fastest route (no workflows needed, the site is plain static files at the
repository root):

1. Repository **Settings → Pages**.
2. Under **Build and deployment → Source**, choose **Deploy from a branch**.
3. Branch: **`main`**, folder: **`/ (root)`**, then **Save**.

> Note on workflow files: the three GitHub Actions workflows live in
> `docs/workflows/` because the automation that published this repository
> does not hold GitHub's `workflows` permission and cannot write to
> `.github/workflows/`. To activate CI, the daily data update and the
> Actions-based Pages deployment, copy the three files into
> `.github/workflows/` (GitHub web UI: **Add file → Create new file**, name it
> e.g. `.github/workflows/ci.yml`, paste the contents of
> `docs/workflows/ci.yml`; repeat for the other two), or grant the Muse
> GitHub App the workflows permission and ask Muse to push them. If you use
> the Actions Pages workflow, switch the Pages source to **GitHub Actions**.

The site then serves at `https://henrylok0.github.io/HKPopLive/`.
To use the custom domain on GitHub Pages instead: Settings → Pages → Custom
domain → `hkpoplive.henrylok.me`, and add a DNS `CNAME` record
`hkpoplive → henrylok0.github.io` (remove any conflicting A/AAAA records).

### Cloudflare Pages (recommended primary)

1. Cloudflare dashboard → **Workers & Pages → Create → Pages → Connect to Git**.
2. Select the `HenryLok0/HKPopLive` repository and the `main` branch.
3. Build settings: **Framework preset: None**, **Build command: (leave empty)**,
   **Build output directory: `/`** (repository root).
4. Deploy. To keep previews private and save quota, disable preview-branch
   deployments under **Settings → Builds & deployments** (production from
   `main` only), matching the HKPulseLive setup.
5. Custom domain: Pages project → **Custom domains → Set up a custom domain**
   → `hkpoplive.henrylok.me`. If `henrylok.me` DNS is on Cloudflare, the
   record is created for you; otherwise add a `CNAME` from `hkpoplive` to the
   project's `*.pages.dev` hostname.

Daily data commits from the update workflow trigger a fresh production
deployment automatically on both platforms.

### Repository metadata, social preview and search (owner manual steps)

The publishing automation cannot set these; the repository owner can in
about two minutes:

1. Repo home → gear icon beside **About**: description
   "Hong Kong population live estimate — births, deaths, net migration,
   single-age pyramid, 18 districts (open data)"; website
   `https://hkpoplive.henrylok.me/`; topics: `hong-kong`, `population`,
   `open-data`, `demographics`, `data-visualisation`, `cloudflare-pages`.
2. **Settings → General → Social preview → Upload** `docs/social-preview.png`
   (1200×630, already in this repo and referenced by the site's OG tags).
3. Google Search Console: add property `hkpoplive.henrylok.me` (domain
   property, verify by the DNS TXT record it gives you), then
   **Sitemaps → submit** `sitemap.xml`. Bing Webmaster Tools: import from
   Search Console or add the site and submit the same sitemap.

## Embed widget

```html
<iframe src="https://hkpoplive.henrylok.me/embed.html" width="340" height="150"
        style="border:0" title="HKPopLive"></iframe>
```

## Licence

Site code: all rights reserved. Data: © the respective Hong Kong Government
departments, reused under Hong Kong open-data terms with attribution as
listed above. HKPopLive is an unofficial project and is not affiliated with
the Census and Statistics Department or the Immigration Department.
