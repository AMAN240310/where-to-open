import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGoogleMapsPlaceUrl } from '../src/utils/mapsUrl.js';

test('buildGoogleMapsPlaceUrl builds direct Google Maps link with query_place_id when valid', () => {
  const url = buildGoogleMapsPlaceUrl({
    placeId: 'ChIJfw8u8Qy3bTkRZI8WbHpjUqc',
    name: 'Tapri Central',
    address: 'MI Road, Jaipur',
    lat: 26.9124,
    lng: 75.7873,
  });

  assert.ok(url);
  const parsed = new URL(url);
  assert.equal(parsed.origin + parsed.pathname, 'https://www.google.com/maps/search/');
  assert.equal(parsed.searchParams.get('api'), '1');
  assert.equal(parsed.searchParams.get('query'), 'Tapri Central, MI Road, Jaipur');
  assert.equal(parsed.searchParams.get('query_place_id'), 'ChIJfw8u8Qy3bTkRZI8WbHpjUqc');
});

test('buildGoogleMapsPlaceUrl omits query_place_id for hex dataId values and falls back cleanly', () => {
  const url = buildGoogleMapsPlaceUrl({
    placeId: '0x396db70cf12e0f7f:0xa752637a6c168f64',
    placeName: 'Corner Bakery',
  });

  assert.ok(url);
  const parsed = new URL(url);
  assert.equal(parsed.searchParams.get('query'), 'Corner Bakery');
  assert.equal(parsed.searchParams.get('query_place_id'), null);
});

test('buildGoogleMapsPlaceUrl falls back to coordinates when name and address are missing', () => {
  const url = buildGoogleMapsPlaceUrl({ lat: 26.9124, lng: 75.7873 });
  assert.ok(url);
  const parsed = new URL(url);
  assert.equal(parsed.searchParams.get('query'), '26.9124,75.7873');
});

test('buildGoogleMapsPlaceUrl returns null for empty or invalid place records', () => {
  assert.equal(buildGoogleMapsPlaceUrl(null), null);
  assert.equal(buildGoogleMapsPlaceUrl({}), null);
});
