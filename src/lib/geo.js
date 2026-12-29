import { presenceRules } from '../config.js';

const EARTH_RADIUS_M = 6371000;
const toRad = (deg) => (deg * Math.PI) / 180;

/** Great-circle distance in metres between {lat, lon} points (same formula as the SQL). */
export function distanceMeters(a, b) {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

/**
 * Client-side copy of the server's presence rule, so we can explain problems before
 * sending anything. The server re-checks; this is only for a faster, friendlier answer.
 * @param {{lat:number, lon:number, accuracy:number}|null} position
 * @param {{lat:number, lon:number}} place
 */
export function checkPresence(position, place, { radius = presenceRules.radius, maxAccuracy = presenceRules.maxAccuracy } = {}) {
  if (!position || !Number.isFinite(position.lat) || !Number.isFinite(position.lon) || !Number.isFinite(position.accuracy)) {
    return { ok: false, reason: 'no_location' };
  }
  if (position.accuracy > maxAccuracy) {
    return { ok: false, reason: 'poor_accuracy', accuracy: Math.round(position.accuracy) };
  }
  const distance = Math.round(distanceMeters(position, place));
  if (distance > radius) {
    return { ok: false, reason: 'too_far', distance };
  }
  return { ok: true, distance };
}

/** Human-friendly distance: "45 m", "1.2 km". */
export function formatDistance(meters) {
  if (!Number.isFinite(meters)) return '';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(meters < 10000 ? 1 : 0).replace(/\.0$/, '')} km`;
}

/**
 * Expand a bounding box outward to a grid so small pans reuse the same request.
 * @param {{south:number, west:number, north:number, east:number}} bbox
 * @param {number} step grid size in degrees
 */
export function snapBbox(bbox, step = 0.01) {
  const down = (v) => Math.floor(v / step) * step;
  const up = (v) => Math.ceil(v / step) * step;
  const fix = (v) => Number(v.toFixed(6));
  return {
    south: fix(Math.max(-90, down(bbox.south))),
    west: fix(Math.max(-180, down(bbox.west))),
    north: fix(Math.min(90, up(bbox.north))),
    east: fix(Math.min(180, up(bbox.east))),
  };
}

export function bboxKey(b) {
  return [b.south, b.west, b.north, b.east].join(',');
}

export function bboxContains(outer, inner) {
  return inner.south >= outer.south && inner.north <= outer.north && inner.west >= outer.west && inner.east <= outer.east;
}
