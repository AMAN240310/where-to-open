# Where to Open

**Where to Open** helps someone starting a local business choose a location. It compares areas of a city by nearby competitors and places that bring foot traffic, shows what customers complain about, and estimates break-even.

> **Disclaimer:** Decision support, not a guarantee. Demand anchors are footfall proxies, review price mentions are indicative only, and cost/rent figures are editable assumptions.

## Try the demo (no API keys needed)

```bash
npm ci
npm run build -w client
DEMO_MODE=true npm run start -w server
```

Open `http://localhost:3001` and choose **Jaipur Demo**: a saved cafe scan of 9 neighbourhoods. On Windows PowerShell, run `$env:DEMO_MODE="true"` before the start command.

## Background and reused components

First version built for a 24-hour hackathon; commits start on 30 November 2026. It uses React, Vite, Tailwind CSS, Leaflet, Express, jsPDF, Scrapingdog, OpenStreetMap and Esri map tiles, and Google's Gemini API. AI coding tools helped write it, as recorded in [AI_LOG.md](./AI_LOG.md).

## 1. Setup

1. **Requirements:** Node.js 20+ (tested on Node v24.13.0) and npm.
2. **Install dependencies:**
   ```bash
   npm install
   ```
3. **Configure environment:**
   ```bash
   cp .env.example .env
   ```
   Fill in:
   - `SCRAPINGDOG_API_KEY`: Your Scrapingdog API key.
   - `GEMINI_API_KEY`: Your Google AI Studio Gemini API key.
   - `LLM_MODEL`: Model ID from your AI Studio dashboard (for example `gemini-2.5-flash` or `gemma-4-26b-a4b-it`; never hardcoded).
   - `LLM_PROVIDER`: Defaults to `gemini`.
   - `PORT`: Backend Express port (default `3001`).
   - `DEMO_MODE`: Set `true` to forbid all external network calls and serve strictly from cache / demo fixtures.
   - `MAX_CREDITS_PER_SCAN`: Safety cap per scan or deep check (default `700`).
   - `CONCURRENCY`: `p-limit` concurrency for external calls (default `5`).

4. **Optional scripts:**
   - Probe live Scrapingdog endpoints into `/fixtures/raw`: `npm run probe`
   - Pre-cache the Jaipur cafe demo + snapshot (`fixtures/demo_jaipur_cafe.json`): `npm run precache`
   - Run all unit tests: `npm test`

5. **Start the app:**
   ```bash
   npm run dev
   ```
   - Client: `http://localhost:5173` (proxies `/api` to Express)
   - Server: `http://localhost:3001`

## Render Deployment (Single Web Service)

React (`client/dist`) and Express (`/api`) deploy together from the repository root as one Render Node Web Service so the frontend and API share a single origin.

### Render Service Settings (`render.yaml`)

- **Root Directory:** repository root (`.`)
- **Build Command:** `npm ci --include=dev && npm run build -w client`
- **Start Command:** `npm run start -w server`
- **Health Check Path:** `/api/health`

Express binds to `0.0.0.0` on `PORT` (`process.env.PORT || 3001`), registers all `/api/*` endpoints first, returns `404` for unknown `/api/*` paths and missing static assets, and serves `client/dist/index.html` for React navigation routes.

### Server-Side Environment Variables

Set secrets only in Render's Environment dashboard (never commit `.env` to GitHub and never expose keys via `VITE_*` in the client bundle):

| Variable | Scope | Notes |
| --- | --- | --- |
| `NODE_ENV` | Production | Set to `production` on Render |
| `PORT` | Production | Injected by Render (defaults to `3001` locally) |
| `AUTH_SECRET` | Production | Optional HMAC secret for user session signing (`generateValue: true` in `render.yaml`) |
| `DEMO_MODE` | Demo Mode | `false` for live scans; `true` to forbid outbound calls and serve cached / Jaipur demo data |
| `SCRAPINGDOG_API_KEY` | Scrapingdog | Server-only API key (`sync: false` in `render.yaml`) |
| `MAX_CREDITS_PER_SCAN` | Scrapingdog | Credit limit per scan / deep check (default `700`) |
| `MAX_CREDITS_PER_PROPERTY_LOOKUP` | Scrapingdog | Credit limit per property lookup (defaults to `MAX_CREDITS_PER_SCAN` / `700`) |
| `CONCURRENCY` | Scrapingdog | External call concurrency limit (default `5`) |
| `GEMINI_API_KEY` | Gemini | Server-only Google AI Studio API key (`sync: false` in `render.yaml`) |
| `LLM_PROVIDER` | Gemini | Defaults to `gemini` |
| `LLM_MODEL` | Gemini | Model ID from your Google AI Studio dashboard (for example `gemini-2.5-flash`) |

Run the single-origin production server locally after building:
```bash
npm run build -w client
npm run start -w server
```

## 2. Architecture

Monorepo using npm workspaces:
- `/client`: Vite + React + Tailwind CSS + `react-leaflet` + `jsPDF`
  - `SearchForm`: business type, City / Pincode / Drop Pin map, and pre-run Demo Picker
  - `PlanEditor`: editable competitor queries, anchor queries + weights, grid resolution (`2×2`–`4×4`), starting cost assumptions
  - `ScanProgress`: live grid cells filling in as zones complete
  - `ResultsView`: overlapping red/amber/green zone circles on real street/satellite maps, competitor pins, Top 3 Shortlist, instant client-side weight re-ranking via `/shared/score.js`, and 1-page PDF export (`jsPDF` vector map)
  - `ZoneDetailPanel`: score breakdown, clickable competitor review complaints & evidence quotes, positioning suggestion, and editable break-even calculator via `/shared/estimate.js`
- `/server`: Node ES modules + Express
  - `infra/cache.js`: JSON-file cache (`server/data/cache/<sha256>.json`) replacing `better-sqlite3` (which failed native build on Node 24 without Visual Studio C++ build tools) behind the same `get`/`set`/`stats` interface
  - `services/apiClient.js`: Scrapingdog wrappers with `sha256` caching, `p-limit`, exponential backoff (`429`/`5xx`), `MAX_CREDITS_PER_SCAN` budget cap, `DEMO_MODE` network block, `api_key` URL redaction, and review PII stripping before caching
  - `services/geocode.js`: rate-limited (1 req/s) Nominatim geocoder with local Indian city & Jaipur pincode fallbacks + cached Maps centroid fallback
  - `services/llm.js`: provider-swappable `llmJson(prompt, zodSchema)` with JSON mode, retry-once validation, and prompt-hash caching
  - `services/planner.js`, `scanPipeline.js`, `deepcheck.js`, `costLookup.js`
  - `prompts/`: plain-text prompts (`planner.txt`, `review_extract.txt`, `zone_merge.txt`, `rent_extract.txt`)
- `/shared`: Pure JS `score.js` and `estimate.js` imported by both server and client
- `/fixtures`: Phase 0 raw responses (`/fixtures/raw`), `/fixtures/PROBE_REPORT.md`, contract samples (`/fixtures/contracts`), and pre-cached demo snapshot (`demo_jaipur_cafe.json`)

## 3. API-to-Feature Mapping

| API / Service | Endpoint / Method | Feature Powered | Cost / Notes |
| --- | --- | --- | --- |
| Scrapingdog Maps Search | `GET /google_maps` (`query`, `ll`, `page`) | Competitor scan (up to 3 pages/query) & demand anchor counts per zone | 5 credits/call; `PAGE_SIZE = 20`; Phase 0 confirmed `query=` param |
| Scrapingdog Maps Places | `GET /google_maps/places` | Business verification during top-3 deep check | 5 credits/call; `priceLevel` absent (`null`) |
| Scrapingdog Maps Reviews | `GET /google_maps/reviews` | Competitor complaint/strength extraction & indicative price mentions | 10 credits/call; reviewer names/links/photos/owner replies stripped before caching |
| Scrapingdog Google Search | `GET /google` | Commercial rent snippet search (2 queries/top zone) | 5 credits/call; snippets only (never scrapes portals) |
| Scrapingdog Brave Search | `GET /brave/search` | Direct-URL rent & discussion snippets (1 query/top zone) | 5 credits/call; 100% direct links |
| OpenStreetMap Nominatim | `GET /search` | City & pincode bounding box | Free, 1 req/s, cached, with city/pincode fallbacks |
| Gemini REST API | `generateContent` (`responseMimeType: application/json`) | Search plan generation, review extraction, zone merge, rent figure extraction | Cached by prompt hash; falls back cleanly on error |

## 4. Known Limits

- **No commercial rent API:** Rent lookup relies on search snippets and an LLM extractor, assigns a code-computed confidence (`high`/`medium`/`low`/`none`), links sources, and lets owners override rent directly. We never scrape property portals.
- **No Reddit API:** Community discussions come from Brave/Google search results; coverage varies by locality.
- **Indicative review pricing:** Google Maps Places and Search in India did not return `price_level`, so price hints come only from explicit review text mentions.
- **Demand anchors are proxies:** Nearby colleges/offices/parks approximate footfall, not measured foot traffic.
- **Dense-zone pagination cap:** Competitor queries cap at 3 pages (`60` results/query); zones hitting the cap are flagged `capped: true` with `low` confidence.
- **External network quirks observed in Phase 0:** `nominatim.openstreetmap.org` and `tile.openstreetmap.org` timed out (`ETIMEDOUT`) on our local network, so map street tiles use OpenStreetMap France (`tile.openstreetmap.fr/osmfr`) + Esri Satellite/Labels, and geocoding includes built-in Indian city/pincode fallbacks. `/google_trends` returned HTTP 400 in Phase 0 and was left unused.

## 5. AI Usage Log

All AI-assisted generations, tool choices, and human adjustments per phase are documented in [AI_LOG.md](./AI_LOG.md).
