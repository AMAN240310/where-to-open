export const PAGE_SIZE = 20;

function parseClosingMinutes(spanStr) {
  const s = String(spanStr || '').trim();
  if (!s) return null;
  if (/open 24 hours/i.test(s)) return 24 * 60;
  const parts = s.split(/[–-]/);
  const closePart = parts[parts.length - 1]?.trim();
  if (!closePart) return null;
  const match = closePart.match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)/i);
  if (!match) return null;
  let hour = Number(match[1]);
  const min = Number(match[2] || 0);
  const mer = match[3].toUpperCase();
  if (mer === 'AM') {
    if (hour === 12) hour = 24; // midnight
    else if (hour <= 4) hour += 24; // post-midnight closing e.g. 1 AM, 2 AM
  } else if (mer === 'PM' && hour !== 12) {
    hour += 12;
  }
  return hour * 60 + min;
}

/**
 * Returns true if any operating day stays open >= 22:30, false if hours exist
 * and close earlier, or null if no hours data is available.
 */
export function isOpenLateHours(hoursData) {
  if (!hoursData) return null;
  const values = [];
  if (Array.isArray(hoursData)) {
    for (const entry of hoursData) {
      if (entry && typeof entry === 'object') {
        values.push(...Object.values(entry));
      }
    }
  } else if (typeof hoursData === 'object') {
    values.push(...Object.values(hoursData));
  }
  if (values.length === 0) return null;

  let parsedAny = false;
  for (const val of values) {
    const mins = parseClosingMinutes(val);
    if (mins !== null) {
      parsedAny = true;
      if (mins >= 22 * 60 + 30) return true;
    }
  }
  return parsedAny ? false : null;
}

/**
 * Parses Scrapingdog /google_maps search_results into the Place data contract.
 * Field paths verified against fixtures/raw/maps_cafe_page0.json.
 */
export function parseMapsPlaces(rawPayload) {
  const list = Array.isArray(rawPayload?.search_results)
    ? rawPayload.search_results
    : [];

  return list.map((item) => ({
    placeId: item.place_id || null,
    dataId: item.data_id || null,
    name: item.title || 'Unknown',
    rating: typeof item.rating === 'number' ? item.rating : null,
    reviewCount: typeof item.reviews === 'number' ? item.reviews : 0,
    address: item.address || '',
    lat:
      typeof item.gps_coordinates?.latitude === 'number'
        ? item.gps_coordinates.latitude
        : null,
    lng:
      typeof item.gps_coordinates?.longitude === 'number'
        ? item.gps_coordinates.longitude
        : null,
    zoneId: null,
    category: item.type || (Array.isArray(item.types) ? item.types[0] : '') || '',
    priceLevel: null,
    openLate: isOpenLateHours(item.operating_hours || item.hours),
  }));
}

export function hasValidCoordinates(place) {
  return (
    typeof place?.lat === 'number' &&
    Number.isFinite(place.lat) &&
    typeof place?.lng === 'number' &&
    Number.isFinite(place.lng)
  );
}

export function computeStudyBounds(zones = []) {
  const valid = (zones || []).filter((z) => z?.bounds);
  if (valid.length === 0) return null;
  return {
    south: Math.min(...valid.map((z) => z.bounds.south)),
    west: Math.min(...valid.map((z) => z.bounds.west)),
    north: Math.max(...valid.map((z) => z.bounds.north)),
    east: Math.max(...valid.map((z) => z.bounds.east)),
  };
}

export function pointInBounds(lat, lng, bounds) {
  if (typeof lat !== 'number' || typeof lng !== 'number' || !bounds) return false;
  return (
    lat >= bounds.south &&
    lat <= bounds.north &&
    lng >= bounds.west &&
    lng <= bounds.east
  );
}

function closestZoneId(place, zones) {
  let bestId = null;
  let bestDist = Infinity;
  for (const zone of zones) {
    if (!zone?.center) continue;
    const dLat = place.lat - zone.center.lat;
    const dLng = place.lng - zone.center.lng;
    const dist = dLat * dLat + dLng * dLng;
    if (dist < bestDist) {
      bestDist = dist;
      bestId = zone.id;
    }
  }
  return bestId;
}

/**
 * Assigns a place to a zone inside studyBounds:
 * - Known coordinates outside studyBounds are excluded (`excluded: true`, `zoneId: null`).
 * - Missing coordinates are handled explicitly (`coordinatesMissing: true`).
 */
export function assignPlaceToZone(
  place,
  zones,
  fallbackZoneId,
  { studyBounds = null, allowMissingCoordinates = true } = {},
) {
  if (!hasValidCoordinates(place)) {
    if (!allowMissingCoordinates || !fallbackZoneId) {
      return {
        excluded: true,
        reason: 'missing_coordinates',
        zoneId: null,
        coordinatesMissing: true,
      };
    }
    return {
      excluded: false,
      reason: null,
      zoneId: fallbackZoneId,
      coordinatesMissing: true,
    };
  }

  const area = studyBounds || computeStudyBounds(zones);
  if (area && !pointInBounds(place.lat, place.lng, area)) {
    return {
      excluded: true,
      reason: 'out_of_bounds',
      zoneId: null,
      coordinatesMissing: false,
    };
  }

  for (const zone of zones) {
    if (pointInBounds(place.lat, place.lng, zone.bounds)) {
      return {
        excluded: false,
        reason: null,
        zoneId: zone.id,
        coordinatesMissing: false,
      };
    }
  }

  // Inside studyBounds on an exact boundary rounding seam: snap to nearest cell in studyBounds
  const nearest = closestZoneId(place, zones);
  if (nearest) {
    return {
      excluded: false,
      reason: null,
      zoneId: nearest,
      coordinatesMissing: false,
    };
  }

  return {
    excluded: true,
    reason: 'out_of_bounds',
    zoneId: null,
    coordinatesMissing: false,
  };
}

/**
 * Assigns a place to the zone containing its coordinates within the study area,
 * returning null if known coordinates lie outside the study area.
 */
export function assignZoneId(place, zones, fallbackZoneId, studyBounds = null) {
  const res = assignPlaceToZone(place, zones, fallbackZoneId, {
    studyBounds,
    allowMissingCoordinates: fallbackZoneId !== null && fallbackZoneId !== undefined,
  });
  return res.zoneId;
}

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isGenericLocalitySegment(segment, cityToken = '') {
  const clean = String(segment || '').trim();
  if (!clean) return true;
  const low = clean.toLowerCase();
  if (/^\d{5,6}$/.test(low)) return true;
  if (low === 'india' || low === 'new delhi' || low === 'delhi') return true;
  if (/(nagar nigam|municipal|suburban|\bdistrict\b|\bdivision\b)/i.test(low)) return true;
  if (cityToken) {
    if (low === cityToken || low === `new ${cityToken}`) return true;
    const dirPattern = new RegExp(
      `^(north|south|east|west|central|north\\s*east|north\\s*west|south\\s*east|south\\s*west)\\s+${escapeRegExp(cityToken)}$`,
      'i',
    );
    if (dirPattern.test(low)) return true;
  }
  return false;
}

/**
 * Extracts the neighborhood/locality segment from an address, skipping generic
 * metro/district wrappers (like "New Delhi", "South Delhi", or "Nagar Nigam Area")
 * when a more specific neighborhood precedes them.
 */
export function extractLocality(address, city = '') {
  if (!address) return null;
  const parts = String(address)
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 2) return null;

  const cityToken = String(city || '')
    .split(',')[0]
    .trim()
    .toLowerCase();

  if (cityToken) {
    const cityIdx = parts.findIndex((seg) => {
      const low = seg.toLowerCase();
      return low === cityToken || low.startsWith(`${cityToken} `);
    });
    if (cityIdx > 0) {
      let idx = cityIdx - 1;
      while (idx > 0 && isGenericLocalitySegment(parts[idx], cityToken)) {
        idx -= 1;
      }
      if (!isGenericLocalitySegment(parts[idx], cityToken)) {
        return parts[idx];
      }
      return parts[cityIdx - 1];
    }
  }

  // Fallback for addresses missing an explicit city match: skip country/state/pin tail
  if (parts.length >= 4) {
    let idx = parts.length - 4;
    while (idx > 0 && isGenericLocalitySegment(parts[idx], cityToken)) {
      idx -= 1;
    }
    return parts[idx];
  }
  return null;
}

function getRankedLocalities(places, city) {
  const counts = new Map();
  for (const place of places) {
    const loc = extractLocality(place.address, city);
    if (!loc) continue;
    counts.set(loc, (counts.get(loc) || 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([loc]) => loc);
}

/**
 * Picks the most common locality among places in a zone, falling back to "Zone N".
 */
export function nameZoneFromPlaces(zoneIndex, places, city) {
  const ranked = getRankedLocalities(places, city);
  return ranked[0] || `Zone ${zoneIndex + 1}`;
}

function cardinalLabelForZone(zone, allZones) {
  if (!zone?.center || allZones.length <= 1) return '';
  const lats = allZones.map((z) => z.center?.lat).filter((v) => typeof v === 'number');
  const lngs = allZones.map((z) => z.center?.lng).filter((v) => typeof v === 'number');
  if (!lats.length || !lngs.length) return zone.id;

  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const latSpan = maxLat - minLat || 1;
  const lngSpan = maxLng - minLng || 1;

  const latNorm = (zone.center.lat - minLat) / latSpan;
  const lngNorm = (zone.center.lng - minLng) / lngSpan;

  const ns = latNorm > 0.66 ? 'N' : latNorm < 0.34 ? 'S' : '';
  const ew = lngNorm > 0.66 ? 'E' : lngNorm < 0.34 ? 'W' : '';
  return `${ns}${ew}` || 'Central';
}

/**
 * Ensures zones on the same map do not collapse onto identical generic names
 * by picking alternative zone-specific localities or adding a cardinal suffix.
 */
export function disambiguateZoneNames(zones, placesByZoneId, city) {
  const nameCounts = new Map();
  for (const z of zones) {
    const key = String(z.name || '').toLowerCase();
    nameCounts.set(key, (nameCounts.get(key) || 0) + 1);
  }

  const used = new Set();
  for (const z of zones) {
    const key = String(z.name || '').toLowerCase();
    if ((nameCounts.get(key) || 0) === 1) {
      used.add(key);
    }
  }

  return zones.map((z) => {
    const key = String(z.name || '').toLowerCase();
    if ((nameCounts.get(key) || 0) <= 1) return z;

    const candidates = getRankedLocalities(placesByZoneId.get(z.id) || [], city);
    const uniqueCandidate = candidates.find(
      (loc) =>
        !used.has(loc.toLowerCase()) &&
        !isGenericLocalitySegment(loc, String(city || '').split(',')[0].trim().toLowerCase()),
    );
    if (uniqueCandidate) {
      used.add(uniqueCandidate.toLowerCase());
      return { ...z, name: uniqueCandidate };
    }

    const dir = cardinalLabelForZone(z, zones);
    let candidateName = dir ? `${z.name} (${dir})` : `${z.name} (${z.id})`;
    if (used.has(candidateName.toLowerCase())) {
      candidateName = `${z.name} (${z.id})`;
    }
    used.add(candidateName.toLowerCase());
    return { ...z, name: candidateName };
  });
}

export function dedupeKeyForPlace(place) {
  return place.dataId || place.placeId || `${place.name}:${place.lat}:${place.lng}`;
}
