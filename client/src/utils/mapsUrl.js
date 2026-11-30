/**
 * Build a direct Google Maps URL for a shop, competitor, or related business.
 * Uses Google Maps Search API parameters (`api=1`, `query`, and `query_place_id`
 * when a valid Place ID is present) and falls back to name/address or coordinates.
 */
export function buildGoogleMapsPlaceUrl(place) {
  if (!place || typeof place !== 'object') return null;

  const name = String(place.name || place.placeName || '').trim();
  const address = String(place.address || '').trim();
  const hasCoords =
    typeof place.lat === 'number' &&
    Number.isFinite(place.lat) &&
    typeof place.lng === 'number' &&
    Number.isFinite(place.lng);

  const queryText =
    [name, address].filter(Boolean).join(', ') ||
    (hasCoords ? `${place.lat},${place.lng}` : '');

  if (!queryText) return null;

  const params = new URLSearchParams({
    api: '1',
    query: queryText,
  });

  const rawPlaceId = String(place.placeId || '').trim();
  // Only attach real Google Place IDs (avoid hex dataId pairs like 0x...:0x...)
  if (rawPlaceId && !rawPlaceId.includes(':')) {
    params.set('query_place_id', rawPlaceId);
  }

  return `https://www.google.com/maps/search/?${params.toString()}`;
}
