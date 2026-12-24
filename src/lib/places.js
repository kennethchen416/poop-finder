import { distanceMeters } from './geo.js';

// Combining OpenStreetMap bathrooms with our own data (codes, reviews, user-added spots).

/**
 * @param {Array<object>} osmPlaces from parseOverpass()
 * @param {Array<object>} appRows from backend.placesInBbox()
 * @returns {Array<object>} one entry per bathroom, OSM details + our summary
 */
export function mergePlaces(osmPlaces, appRows) {
  const byKey = new Map(osmPlaces.map((p) => [p.key, { ...p }]));
  for (const row of appRows) {
    const summary = {
      codeCount: row.code_count ?? 0,
      reviewCount: row.review_count ?? 0,
      avgCleanliness: row.avg_cleanliness == null ? null : Number(row.avg_cleanliness),
      avgOverall: row.avg_overall == null ? null : Number(row.avg_overall),
    };
    const key = row.osm_ref || `app/${row.id}`;
    const existing = byKey.get(key);
    if (existing) {
      existing.appId = row.id;
      existing.summary = summary;
    } else {
      // A user-added spot, or an OSM element we hold data for but didn't get back this time.
      byKey.set(key, {
        key,
        osmRef: row.osm_ref || null,
        appId: row.id,
        kind: row.osm_ref ? 'toilets' : 'user',
        name: row.name || 'Restroom',
        lat: row.lat,
        lon: row.lon,
        access: row.access || 'unknown',
        details: {},
        summary,
      });
    }
  }
  return [...byKey.values()];
}

export const FILTERS = {
  all: 'All',
  public: 'Free & public',
  codes: 'Has code',
  accessible: 'Accessible',
  rated: 'Rated 4+',
};

export function matchesFilter(place, filter) {
  switch (filter) {
    case 'public':
      return place.access === 'public' && place.details?.fee !== true;
    case 'codes':
      return (place.summary?.codeCount ?? 0) > 0;
    case 'accessible':
      return place.details?.wheelchair === true;
    case 'rated':
      return (place.summary?.avgOverall ?? 0) >= 4;
    default:
      return true;
  }
}

export const ACCESS_LABELS = {
  public: 'Public',
  customers: 'Customers only',
  unknown: 'Access unknown',
};

/** Marker style key for a place. */
export function markerKind(place) {
  if ((place.summary?.codeCount ?? 0) > 0) return 'code';
  if (place.access === 'public') return 'public';
  if (place.access === 'customers') return 'customers';
  return 'unknown';
}

export function directionsUrl(place) {
  return `https://www.google.com/maps/dir/?api=1&destination=${place.lat},${place.lon}&travelmode=walking`;
}

/**
 * Closest places to an origin, nearest first.
 * @param {Array<object>} places merged places
 * @param {{lat:number, lon:number}} origin
 * @returns {Array<{place: object, distance: number}>}
 */
export function nearestPlaces(places, origin, { limit = 30, filter = 'all' } = {}) {
  return places
    .filter((p) => matchesFilter(p, filter))
    .map((place) => ({ place, distance: distanceMeters(origin, place) }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, limit);
}

/** Rough walking time at about 80 m a minute: "1 min walk", "12 min walk". */
export function walkingTime(meters) {
  const minutes = Math.max(1, Math.round(meters / 80));
  return `${minutes} min walk`;
}
