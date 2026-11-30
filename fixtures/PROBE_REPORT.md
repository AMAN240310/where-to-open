# Phase 0 API Probe Report

Generated from live responses saved in `fixtures/raw/` (with `api_key` values redacted and reviewer PII fields stripped from `maps_reviews.json` before saving).

---

## 1. Critical API Discrepancies vs. Brief Assumptions

1. **Scrapingdog `/google_maps` requires `query`, NOT `q`:**
   - Passing `q=cafe` caused Scrapingdog to search Google Maps for `"Undefined"`, returning 1 result in Hamilton, Canada (`"title": "Undefined"`).
   - Switching to `query=cafe` returned 20 Jaipur cafes centered around `@26.9124,75.7873,14z`.
   - **Action for Phase 1:** Use `query` (not `q`) for `/google_maps`.

2. **Scrapingdog `/google_trends` returned HTTP 400:**
   - Both `data_type=TIMESERIES` and `data_type=GEO_MAP_0` with `query=cafe&geo=IN` returned:
     `{"message": "Something went wrong, please try again", "status": 400}`.
   - **Action needed before using Trends:** Confirm Scrapingdog's `/google_trends` parameter names (e.g. `q` vs `query`, or supported `data_type`) or treat Trends as optional/non-blocking.

3. **Nominatim (`nominatim.openstreetmap.org`) timed out (`ETIMEDOUT`):**
   - `GET https://nominatim.openstreetmap.org/search?q=Jaipur,+India&format=jsonv2&limit=1` timed out after 10s on this machine/network.
   - **Action for Phase 1:** Keep Nominatim with a short timeout and rely cleanly on the hardcoded Jaipur bounding-box fallback (plus map-pin input).

4. **Embedded `api_key` in Scrapingdog response URLs:**
   - `/google_maps` and `/google_maps/places` include `reviews_link`, `photos_link`, `posts_link` with `api_key=...` embedded in the JSON.
   - `/google` includes `google_goto_link` with `api_key=...` embedded.
   - `/google_maps/reviews` includes `pagination.next` with `api_key=...` embedded.
   - **Action for Phase 1:** Redact `api_key` from any response URLs in the API wrapper before caching or returning data.

---

## 2. Phase 0 Question-by-Question Answers

### A. Google Maps Search (`/google_maps`)
- **Fixtures:** [maps_cafe_page0.json](file:///d:/antigravity1/where-to-open/fixtures/raw/maps_cafe_page0.json), [maps_cafe_page20.json](file:///d:/antigravity1/where-to-open/fixtures/raw/maps_cafe_page20.json)
- **Results per page (`PAGE_SIZE`):** **20**. Both `page=0` and `page=20` returned `search_results` arrays of length `20`. Note: 1 place (`place_id`) overlapped between page 0 and page 20 (19 new + 1 duplicate), confirming deduplication across pages is required.
- **Field mapping inside `search_results[i]`:**
  - `lat`: `gps_coordinates.latitude` (number)
  - `lng`: `gps_coordinates.longitude` (number)
  - `data_id`: `data_id` (string, e.g. `"0x396db70cf12e0f7f:0xa752637a6c168f64"`)
  - `place_id`: `place_id` (string, e.g. `"ChIJfw8u8Qy3bTkRZI8WbHpjUqc"`)
  - `name`: `title` (string)
  - `rating`: `rating` (number)
  - `reviewCount`: `reviews` (number)
  - `address`: `address` (string)
  - `category`: `type` (string) and `types` (`string[]`)
  - `priceLevel`: **Not present** on `search_results` items (`null`).
- **Do places lie outside the `ll` area?**
  - **Yes.** With `ll=@26.9124,75.7873,14z`, returned coordinates spanned `lat 26.8696..26.9615` and `lng 75.7227..75.8380` (~10 km × 11.5 km across Raja Park, C Scheme, Amer Rd, Pink City, Vaishali Nagar, and Jhotwara). Places frequently fall outside a single grid cell's bounds, confirming Phase 1 must assign each place by its own `gps_coordinates` and dedupe by `dataId` / `placeId`.

### B. Google Maps Places (`/google_maps/places`)
- **Fixture:** [maps_places.json](file:///d:/antigravity1/where-to-open/fixtures/raw/maps_places.json)
- **Top-level key:** `place_results` (object).
- **Does Places have a price level?**
  - **No.** Neither `price`, `price_level`, nor a price extension appeared in `place_results` (`extensions` only contained `accessibility`; `rating_summary`, `hours`, `open_state`, `type`, `type_ids`, `address`, `gps_coordinates`, `rating`, `reviews` are present). Set `priceLevel: null` when absent.

### C. Google Maps Reviews (`/google_maps/reviews`)
- **Fixture:** [maps_reviews.json](file:///d:/antigravity1/where-to-open/fixtures/raw/maps_reviews.json)
- **Top-level keys:** `locationDetails`, `topics`, `reviews_results` (10 items on page 1), `pagination` (`next`, `next_page_token`).
- **Does Reviews have `topics` and a price topic?**
  - On the probed Jaipur cafe (`Sequoia Café`), `topics` was `[]` (empty array), so **`topics` cannot be relied upon to exist or contain a price topic**.
  - **Useful alternative found:** 7 of the 10 items in `reviews_results` include `details.price_per_person` (e.g. `"₹600–800"`, `"₹400–600"`, `"₹1,600–1,800"`, `"₹2,000+"`).
- **Review object fields (before PII strip):** `link`, `rating`, `date`, `iso_date`, `iso_date_of_last_edit`, `images`, `source`, `review_id`, `user`, `snippet`, `details`, `response`.
  - Note: Individual review items have no `language` field; `language` comes from the request param (`language=en`).
  - Stripped before storage: `user`, `link`, `images` (and any `author`/`reviewer`/`name`/`avatar`/`thumbnail`/`photo` keys). Kept: `review_id`, `rating`, `snippet`, `date`, `iso_date`, `details`, `source`, `response`.

### D. Google Search (`/google`) vs. Brave Search (`/brave/search`)
- **Fixtures:** [google_search_rent.json](file:///d:/antigravity1/where-to-open/fixtures/raw/google_search_rent.json), [google_search_reddit.json](file:///d:/antigravity1/where-to-open/fixtures/raw/google_search_reddit.json), [brave_search_rent.json](file:///d:/antigravity1/where-to-open/fixtures/raw/brave_search_rent.json), [brave_search_reddit.json](file:///d:/antigravity1/where-to-open/fixtures/raw/brave_search_reddit.json)
- **Are search links direct or redirects?**
  - **Google Search (`/google`):** Mixed, mostly redirects.
    - Rent query (10 results): 2 direct `link`s (ranks 1–2), 8 `https://www.google.com/url?...` redirect `link`s with `google_goto_link` (pointing to `https://api.scrapingdog.com/google_goto?...`) and `retry_after_seconds` (13s–61s). `displayed_link` is always present for domain display.
    - `site:reddit.com` query (9 results): 1 direct `link`, 8 `google.com/url` redirect `link`s with `google_goto_link`.
  - **Brave Search (`/brave/search`):** **100% direct `link` URLs** on all 18 rent results and all 20 Reddit results (each item also provides a separate `redirect_link`, `displayed_link`, `source`, `date`, and `snippet` when available).
- **Do Brave discussions return usable Jaipur threads?**
  - **Yes — significantly better than `/google` for Reddit.** `brave_search_reddit.json` returned 20 `reddit.com/r/jaipur` threads with direct URLs and clear titles (e.g. *"Guide to Jaipur's Cafes, Snacks, and Hangout Spots"*, *"The Best Cafe Detailed Guideee"*, *"Cafes in Jaipur where one can do office work for 3-4 hours"*, *"Open all Night | Jaipur cafes that never sleep"*). Note that only some Brave Reddit results include a `snippet` field; many carry only `title`, `link`, `displayed_link`, `source`.
  - **Note on rent queries:** Both Google and Brave rent searches returned commercial listings on property portals (MagicBricks, 99acres, Housing, OLX, PropertyWala, Quikr) containing per-sqft and monthly figures in the search `snippet`s. Per Hard Rule #2, we must **never scrape property portals** directly — only use search snippets/titles/domains or target non-portal commercial-rent articles/discussions in Phase 6.
