/**
 * Computes an appropriate Google Maps zoom level for a cell width in degrees.
 */
export function zoomForSpan(latSpan, lngSpan) {
  const span = Math.max(latSpan, lngSpan);
  if (span >= 0.08) return 13;
  if (span >= 0.025) return 14;
  return 15;
}

export function formatLl(center, zoom = 14) {
  return `@${center.lat.toFixed(6)},${center.lng.toFixed(6)},${zoom}z`;
}

/**
 * Splits a bounding box into a gridSize x gridSize array of zone scaffolds.
 */
export function buildGrid(bbox, gridSize = 3) {
  const size = Math.max(2, Math.min(5, Number(gridSize) || 3));
  const latStep = (bbox.north - bbox.south) / size;
  const lngStep = (bbox.east - bbox.west) / size;
  const zoom = zoomForSpan(latStep, lngStep);

  const zones = [];
  let index = 1;

  for (let row = 0; row < size; row += 1) {
    // Top-to-bottom (north to south)
    const cellNorth = bbox.north - row * latStep;
    const cellSouth = cellNorth - latStep;

    for (let col = 0; col < size; col += 1) {
      const cellWest = bbox.west + col * lngStep;
      const cellEast = cellWest + lngStep;
      const center = {
        lat: Number(((cellSouth + cellNorth) / 2).toFixed(6)),
        lng: Number(((cellWest + cellEast) / 2).toFixed(6)),
      };

      zones.push({
        id: `z${index}`,
        name: `Zone ${index}`,
        bounds: {
          south: Number(cellSouth.toFixed(6)),
          west: Number(cellWest.toFixed(6)),
          north: Number(cellNorth.toFixed(6)),
          east: Number(cellEast.toFixed(6)),
        },
        center,
        ll: formatLl(center, zoom),
        competitorCount: 0,
        avgRating: 0,
        totalReviews: 0,
        lowRatedShare: 0,
        anchorCounts: {},
        capped: false,
        score: 0,
        verdict: 'maybe',
        reasons: [],
        confidence: 'low',
      });
      index += 1;
    }
  }

  return zones;
}
