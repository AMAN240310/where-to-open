import { getEnv } from '../config/env.js';
import { defaultCache, hashKey } from '../infra/cache.js';
import { createApiClient, DemoCacheMissError } from './apiClient.js';
import { parseMapsPlaces } from './mapsParser.js';

export const JAIPUR_GEOCODE = {
  city: 'Jaipur',
  state: 'Rajasthan',
  country: 'India',
  center: { lat: 26.9124, lng: 75.7873 },
  bbox: {
    south: 26.82,
    west: 75.7,
    north: 26.99,
    east: 75.88,
  },
  source: 'fallback',
};

function cityEntry(city, state, country, lat, lng, radiusKm = 7) {
  const center = { lat, lng };
  return {
    city,
    state,
    country,
    center,
    bbox: bboxFromPin(center, radiusKm).bbox,
    source: 'fallback',
  };
}

const CITY_FALLBACKS = {
  jaipur: JAIPUR_GEOCODE,
  delhi: {
    city: 'Delhi',
    state: 'Delhi',
    country: 'India',
    center: { lat: 28.6139, lng: 77.209 },
    bbox: { south: 28.52, west: 77.1, north: 28.7, east: 77.32 },
    source: 'fallback',
  },
  'new delhi': {
    city: 'New Delhi',
    state: 'Delhi',
    country: 'India',
    center: { lat: 28.6139, lng: 77.209 },
    bbox: { south: 28.54, west: 77.14, north: 28.67, east: 77.28 },
    source: 'fallback',
  },
  bengaluru: {
    city: 'Bengaluru',
    state: 'Karnataka',
    country: 'India',
    center: { lat: 12.9716, lng: 77.5946 },
    bbox: { south: 12.88, west: 77.5, north: 13.06, east: 77.7 },
    source: 'fallback',
  },
  bangalore: {
    city: 'Bengaluru',
    state: 'Karnataka',
    country: 'India',
    center: { lat: 12.9716, lng: 77.5946 },
    bbox: { south: 12.88, west: 77.5, north: 13.06, east: 77.7 },
    source: 'fallback',
  },
  mumbai: {
    city: 'Mumbai',
    state: 'Maharashtra',
    country: 'India',
    center: { lat: 19.076, lng: 72.8777 },
    bbox: { south: 18.92, west: 72.8, north: 19.22, east: 72.97 },
    source: 'fallback',
  },
  pune: {
    city: 'Pune',
    state: 'Maharashtra',
    country: 'India',
    center: { lat: 18.5204, lng: 73.8567 },
    bbox: { south: 18.45, west: 73.77, north: 18.6, east: 73.94 },
    source: 'fallback',
  },
  hyderabad: {
    city: 'Hyderabad',
    state: 'Telangana',
    country: 'India',
    center: { lat: 17.385, lng: 78.4867 },
    bbox: { south: 17.3, west: 78.38, north: 17.48, east: 78.57 },
    source: 'fallback',
  },
  chennai: cityEntry('Chennai', 'Tamil Nadu', 'India', 13.0827, 80.2707, 9),
  kolkata: cityEntry('Kolkata', 'West Bengal', 'India', 22.5726, 88.3639, 9),
  surat: cityEntry('Surat', 'Gujarat', 'India', 21.1702, 72.8311, 7),
  chandigarh: cityEntry('Chandigarh', 'Chandigarh', 'India', 30.7333, 76.7794, 6),
  indore: cityEntry('Indore', 'Madhya Pradesh', 'India', 22.7196, 75.8577, 7),
  bhopal: cityEntry('Bhopal', 'Madhya Pradesh', 'India', 23.2599, 77.4126, 7),
  lucknow: cityEntry('Lucknow', 'Uttar Pradesh', 'India', 26.8467, 80.9462, 7),
  kanpur: cityEntry('Kanpur', 'Uttar Pradesh', 'India', 26.4499, 80.3319, 7),
  nagpur: cityEntry('Nagpur', 'Maharashtra', 'India', 21.1458, 79.0882, 7),
  kochi: cityEntry('Kochi', 'Kerala', 'India', 9.9312, 76.2673, 6),
  coimbatore: cityEntry('Coimbatore', 'Tamil Nadu', 'India', 11.0168, 76.9558, 6),
  vadodara: cityEntry('Vadodara', 'Gujarat', 'India', 22.3072, 73.1812, 6),
  nashik: cityEntry('Nashik', 'Maharashtra', 'India', 19.9975, 73.7898, 6),
  visakhapatnam: cityEntry('Visakhapatnam', 'Andhra Pradesh', 'India', 17.6868, 83.2185, 7),
  patna: cityEntry('Patna', 'Bihar', 'India', 25.5941, 85.1376, 6),
  bhubaneswar: cityEntry('Bhubaneswar', 'Odisha', 'India', 20.2961, 85.8245, 6),
  guwahati: cityEntry('Guwahati', 'Assam', 'India', 26.1445, 91.7362, 6),
  dehradun: cityEntry('Dehradun', 'Uttarakhand', 'India', 30.3165, 78.0322, 5.5),
  mysuru: cityEntry('Mysuru', 'Karnataka', 'India', 12.2958, 76.6394, 6),
  mysore: cityEntry('Mysuru', 'Karnataka', 'India', 12.2958, 76.6394, 6),
  gurugram: cityEntry('Gurugram', 'Haryana', 'India', 28.4595, 77.0266, 7),
  gurgaon: cityEntry('Gurugram', 'Haryana', 'India', 28.4595, 77.0266, 7),
  noida: cityEntry('Noida', 'Uttar Pradesh', 'India', 28.5355, 77.391, 6.5),
  kota: cityEntry('Kota', 'Rajasthan', 'India', 25.2138, 75.8648, 5.5),
  ajmer: cityEntry('Ajmer', 'Rajasthan', 'India', 26.4499, 74.6399, 5),
  goa: cityEntry('Panaji (Goa)', 'Goa', 'India', 15.4909, 73.8278, 6),
  panaji: cityEntry('Panaji', 'Goa', 'India', 15.4909, 73.8278, 5),
  varanasi: cityEntry('Varanasi', 'Uttar Pradesh', 'India', 25.3176, 82.9739, 6),
  agra: cityEntry('Agra', 'Uttar Pradesh', 'India', 27.1767, 78.0081, 6),
  amritsar: cityEntry('Amritsar', 'Punjab', 'India', 31.634, 74.8723, 6),
  thiruvananthapuram: cityEntry('Thiruvananthapuram', 'Kerala', 'India', 8.5241, 76.9366, 6),
  udaipur: {
    city: 'Udaipur',
    state: 'Rajasthan',
    country: 'India',
    center: { lat: 24.5854, lng: 73.7125 },
    bbox: { south: 24.53, west: 73.66, north: 24.64, east: 73.77 },
    source: 'fallback',
  },
  jodhpur: {
    city: 'Jodhpur',
    state: 'Rajasthan',
    country: 'India',
    center: { lat: 26.2389, lng: 73.0243 },
    bbox: { south: 26.18, west: 72.95, north: 26.31, east: 73.1 },
    source: 'fallback',
  },
  ahmedabad: {
    city: 'Ahmedabad',
    state: 'Gujarat',
    country: 'India',
    center: { lat: 23.0225, lng: 72.5714 },
    bbox: { south: 22.95, west: 72.48, north: 23.1, east: 72.66 },
    source: 'fallback',
  },
};

const JAIPUR_PINCODE_CENTERS = {
  '302001': { name: 'Ashok Nagar / C-Scheme, Jaipur', lat: 26.9025, lng: 75.7955 },
  '302002': { name: 'Pink City / Bapu Bazaar, Jaipur', lat: 26.9239, lng: 75.8267 },
  '302003': { name: 'Johari Bazaar / Ghat Gate, Jaipur', lat: 26.9158, lng: 75.8335 },
  '302004': { name: 'Raja Park / Adarsh Nagar, Jaipur', lat: 26.895, lng: 75.8305 },
  '302006': { name: 'Civil Lines / Sodala, Jaipur', lat: 26.9065, lng: 75.781 },
  '302012': { name: 'Jhotwara, Jaipur', lat: 26.9465, lng: 75.736 },
  '302015': { name: 'Tonk Phatak / Lalkothi, Jaipur', lat: 26.883, lng: 75.802 },
  '302016': { name: 'Bani Park, Jaipur', lat: 26.927, lng: 75.79 },
  '302017': { name: 'Malviya Nagar / Jagatpura, Jaipur', lat: 26.854, lng: 75.824 },
  '302018': { name: 'Durgapura / Gopalpura, Jaipur', lat: 26.856, lng: 75.796 },
  '302019': { name: 'Shyam Nagar / Ajmer Rd, Jaipur', lat: 26.892, lng: 75.758 },
  '302020': { name: 'Mansarovar, Jaipur', lat: 26.856, lng: 75.768 },
  '302021': { name: 'Vaishali Nagar, Jaipur', lat: 26.912, lng: 75.743 },
  '302033': { name: 'Pratap Nagar, Jaipur', lat: 26.803, lng: 75.818 },
  '302039': { name: 'Vidyadhar Nagar, Jaipur', lat: 26.963, lng: 75.783 },
};

let lastNominatimCallAt = 0;
let nominatimQueue = Promise.resolve();

function scheduleNominatim(fn) {
  const next = nominatimQueue.then(async () => {
    const elapsed = Date.now() - lastNominatimCallAt;
    if (elapsed < 1050) {
      await new Promise((resolve) => setTimeout(resolve, 1050 - elapsed));
    }
    lastNominatimCallAt = Date.now();
    return fn();
  });
  nominatimQueue = next.catch(() => {});
  return next;
}

export function bboxFromPin({ lat, lng }, radiusKm = 3.5) {
  const dLat = radiusKm / 111;
  const dLng = radiusKm / (111 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  return {
    center: { lat, lng },
    bbox: {
      south: Number((lat - dLat).toFixed(6)),
      west: Number((lng - dLng).toFixed(6)),
      north: Number((lat + dLat).toFixed(6)),
      east: Number((lng + dLng).toFixed(6)),
    },
    source: 'pin',
  };
}

function lookupCityFallback(cityText) {
  const clean = String(cityText || '').trim().toLowerCase();
  const base = clean.split(',')[0].trim();
  if (CITY_FALLBACKS[base]) {
    return structuredClone(CITY_FALLBACKS[base]);
  }
  if (/\bjaipur\b/i.test(clean)) {
    return structuredClone(JAIPUR_GEOCODE);
  }
  return null;
}

function radiusForCity(population = 0, featureCode = '') {
  if (population >= 5000000) return 10;
  if (population >= 1500000) return 8;
  if (population >= 400000) return 6;
  if (String(featureCode).startsWith('PPLC') || String(featureCode).startsWith('PPLA')) {
    return 6;
  }
  return 4.5;
}

function formatFallbackSearchItem(entry) {
  return {
    name: entry.city,
    displayName: [entry.city, entry.state, entry.country].filter(Boolean).join(', '),
    state: entry.state || '',
    country: entry.country || '',
    countryCode: 'IN',
    center: { ...entry.center },
    bbox: { ...entry.bbox },
    source: entry.source || 'fallback',
  };
}

function searchLocalFallbackCities(query, limit = 6) {
  const seen = new Set();
  const uniqueEntries = [];
  for (const entry of Object.values(CITY_FALLBACKS)) {
    if (seen.has(entry.city)) continue;
    seen.add(entry.city);
    uniqueEntries.push(entry);
  }

  const q = String(query || '').trim().toLowerCase();
  if (!q) {
    const popularOrder = [
      'Jaipur',
      'Bengaluru',
      'Delhi',
      'Mumbai',
      'Pune',
      'Hyderabad',
      'Chennai',
      'Kolkata',
    ];
    return popularOrder
      .map((name) => uniqueEntries.find((e) => e.city === name))
      .filter(Boolean)
      .slice(0, limit)
      .map(formatFallbackSearchItem);
  }

  const starts = [];
  const contains = [];
  for (const [alias, entry] of Object.entries(CITY_FALLBACKS)) {
    const hay = `${alias} ${entry.city.toLowerCase()} ${(entry.state || '').toLowerCase()}`;
    if (entry.city.toLowerCase().startsWith(q) || alias.startsWith(q)) {
      starts.push(entry);
    } else if (hay.includes(q)) {
      contains.push(entry);
    }
  }

  const deduped = [];
  const added = new Set();
  for (const item of [...starts, ...contains]) {
    if (added.has(item.city)) continue;
    added.add(item.city);
    deduped.push(formatFallbackSearchItem(item));
    if (deduped.length >= limit) break;
  }
  return deduped;
}

async function searchOpenMeteo(query, { cache, fetchImpl, count = 8 }) {
  const clean = String(query || '').trim();
  if (!clean) return [];

  const cacheKey = hashKey('open-meteo-geocode', { q: clean.toLowerCase(), count });
  const cached = await cache.get(cacheKey);
  if (cached.hit) {
    return cached.value;
  }

  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.searchParams.set('name', clean);
  url.searchParams.set('count', String(count));
  url.searchParams.set('language', 'en');
  url.searchParams.set('format', 'json');

  const res = await fetchImpl(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) {
    throw new Error(`Open-Meteo geocoding HTTP ${res.status}`);
  }
  const data = await res.json();
  const rawResults = Array.isArray(data?.results) ? data.results : [];

  // Prefer settlements/regions over airports or stations when settlements exist
  const settlements = rawResults.filter(
    (r) => !r.feature_code || /^(PPL|ADM)/i.test(r.feature_code),
  );
  const chosen = settlements.length > 0 ? settlements : rawResults;

  const mapped = chosen.map((item) => {
    const center = {
      lat: Number(Number(item.latitude).toFixed(6)),
      lng: Number(Number(item.longitude).toFixed(6)),
    };
    const radiusKm = radiusForCity(item.population, item.feature_code);
    return {
      name: item.name,
      displayName: [item.name, item.admin1, item.country].filter(Boolean).join(', '),
      state: item.admin1 || '',
      country: item.country || '',
      countryCode: item.country_code || '',
      center,
      bbox: bboxFromPin(center, radiusKm).bbox,
      population: item.population || 0,
      source: 'open-meteo',
    };
  });

  await cache.set(cacheKey, mapped, { query: clean });
  return mapped;
}

/**
 * Searches for cities matching a partial or full query using local Indian city
 * fallbacks plus Open-Meteo's geocoding API (cached, free, no key required).
 */
export async function searchCities(
  query,
  { cache = defaultCache, env = getEnv(), fetchImpl = fetch, limit = 6 } = {},
) {
  const clean = String(query || '').trim();
  const localMatches = searchLocalFallbackCities(clean, limit);
  if (!clean) return localMatches;

  // Support "City, State" searches by also querying the city token before the comma
  const searchTerm = clean.split(',')[0].trim() || clean;
  let remoteMatches = [];
  if (!env.DEMO_MODE && searchTerm.length >= 2) {
    try {
      remoteMatches = await searchOpenMeteo(searchTerm, {
        cache,
        fetchImpl,
      });
    } catch {
      remoteMatches = [];
    }
  }

  const merged = [];
  const seenKeys = new Set();
  for (const item of [...localMatches, ...remoteMatches]) {
    const key = `${item.name.toLowerCase()}::${(item.country || '').toLowerCase()}`;
    const coordKey = `${item.center.lat.toFixed(1)},${item.center.lng.toFixed(1)}`;
    if (seenKeys.has(key) || seenKeys.has(coordKey)) continue;
    seenKeys.add(key);
    seenKeys.add(coordKey);
    merged.push(item);
    if (merged.length >= limit) break;
  }
  return merged;
}

async function geocodeViaNominatim(queryText, isPin, fetchImpl) {
  return scheduleNominatim(async () => {
    const url = new URL('https://nominatim.openstreetmap.org/search');
    if (isPin) {
      url.searchParams.set('postalcode', queryText);
      url.searchParams.set('country', 'India');
    } else {
      url.searchParams.set('q', queryText);
    }
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('limit', '1');

    const res = await fetchImpl(url, {
      headers: {
        'User-Agent': 'WhereToOpen/0.1 (hackathon-location-intelligence)',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) {
      throw new Error(`Nominatim HTTP ${res.status}`);
    }
    const list = await res.json();
    if (!Array.isArray(list) || list.length === 0) {
      throw new Error(`No geocoding result for "${queryText}"`);
    }
    const hit = list[0];
    const [south, north, west, east] = hit.boundingbox.map(Number);
    return {
      city: isPin ? `Pincode ${queryText}` : queryText,
      center: { lat: Number(hit.lat), lng: Number(hit.lon) },
      bbox: { south, west, north, east },
      source: 'nominatim',
    };
  });
}

async function geocodeViaMapsSearch(query, { cache, env, fetchImpl }) {
  if (!env.SCRAPINGDOG_API_KEY || env.DEMO_MODE) return null;
  const client = createApiClient({ cache, env, fetchImpl });
  const res = await client.mapsSearch({
    query,
    ll: '@22.9734,78.6569,5z',
    page: 0,
    domain: 'google.co.in',
    language: 'en',
  });
  const places = parseMapsPlaces(res.data).filter(
    (p) => typeof p.lat === 'number' && typeof p.lng === 'number',
  );
  if (places.length === 0) return null;

  const avgLat = places.reduce((s, p) => s + p.lat, 0) / places.length;
  const avgLng = places.reduce((s, p) => s + p.lng, 0) / places.length;
  const radiusKm = /^\d{6}$/.test(query.trim()) ? 2.5 : 7;
  const geo = bboxFromPin({ lat: Number(avgLat.toFixed(6)), lng: Number(avgLng.toFixed(6)) }, radiusKm);
  return {
    city: query,
    ...geo,
    source: 'maps-fallback',
  };
}

/**
 * Geocodes a city or pincode via local tables, Open-Meteo Geocoding, Nominatim
 * (1 req/sec, cached), or a cached Maps centroid fallback.
 */
export async function geocodeLocation(
  { city, pincode, center, bbox } = {},
  { cache = defaultCache, env = getEnv(), fetchImpl = fetch } = {},
) {
  if (bbox && center) {
    return { city: city || 'Pinned Area', center, bbox, source: 'provided' };
  }
  if (center && typeof center.lat === 'number' && typeof center.lng === 'number') {
    const pinGeo = bboxFromPin(center);
    return { city: city || `${center.lat.toFixed(4)}, ${center.lng.toFixed(4)}`, ...pinGeo };
  }

  const cleanPin = String(pincode || '').trim();
  const cleanCity = String(city || '').trim();
  const queryText = cleanPin || cleanCity;

  if (!queryText) {
    throw new Error('Provide a city, pincode, or map pin');
  }

  if (cleanPin && JAIPUR_PINCODE_CENTERS[cleanPin]) {
    const p = JAIPUR_PINCODE_CENTERS[cleanPin];
    const geo = bboxFromPin({ lat: p.lat, lng: p.lng }, 2.2);
    return { city: `${p.name} (${cleanPin})`, ...geo, source: 'pincode-table' };
  }

  if (!cleanPin) {
    const fb = lookupCityFallback(cleanCity);
    if (fb) return fb;
  }

  const cacheKey = hashKey('geocode', { q: queryText.toLowerCase(), isPin: Boolean(cleanPin) });
  const cached = await cache.get(cacheKey);
  if (cached.hit) {
    return cached.value;
  }

  if (env.DEMO_MODE) {
    throw new DemoCacheMissError(`geocode:${queryText}`);
  }

  let lastErr;
  if (!cleanPin) {
    try {
      const candidates = await searchOpenMeteo(cleanCity.split(',')[0].trim(), {
        cache,
        fetchImpl,
      });
      if (candidates.length > 0) {
        const qLower = cleanCity.toLowerCase();
        const best =
          candidates.find((c) => c.displayName.toLowerCase() === qLower) ||
          candidates.find((c) => qLower.includes(c.name.toLowerCase())) ||
          candidates[0];
        const result = {
          city: best.displayName || cleanCity,
          center: best.center,
          bbox: best.bbox,
          source: 'open-meteo',
        };
        await cache.set(cacheKey, result, { query: queryText });
        return result;
      }
    } catch (err) {
      lastErr = err;
    }
  }

  try {
    const result = await geocodeViaNominatim(queryText, Boolean(cleanPin), fetchImpl);
    await cache.set(cacheKey, result, { query: queryText });
    return result;
  } catch (err) {
    lastErr = err;
  }

  const mapsGeo = await geocodeViaMapsSearch(
    cleanPin ? `${cleanPin}, India` : cleanCity,
    { cache, env, fetchImpl },
  ).catch(() => null);
  if (mapsGeo) {
    await cache.set(cacheKey, mapsGeo, { query: queryText, via: 'maps-fallback' });
    return mapsGeo;
  }

  throw lastErr || new Error(`Could not locate "${queryText}"`);
}
