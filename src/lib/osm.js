// Reading bathrooms from OpenStreetMap via the Overpass API.
// Data © OpenStreetMap contributors, ODbL — attribution is shown on the map.

import { OVERPASS_URL } from '../config.js';

/**
 * Overpass query for a bounding box:
 *  - dedicated toilets (amenity=toilets)
 *  - cafés, shops, libraries… that have a toilet visitors can use (toilets=yes)
 */
export function buildOverpassQuery({ south, west, north, east }) {
  const bbox = `${south},${west},${north},${east}`;
  return `[out:json][timeout:25];
(
  nwr["amenity"="toilets"](${bbox});
  nwr["toilets"="yes"](${bbox});
);
out center tags;`;
}

const NO_ACCESS = new Set(['private', 'no', 'staff', 'employees']);
const PUBLIC_ACCESS = new Set(['yes', 'public', 'permissive', 'designated']);
const CUSTOMER_ACCESS = new Set(['customers', 'permit', 'destination']);

/**
 * Who can use this bathroom, from OSM tags.
 * @returns {'public'|'customers'|'private'|'unknown'}
 */
export function classifyAccess(tags, kind) {
  const raw = (kind === 'venue' ? tags['toilets:access'] ?? tags.access : tags.access ?? tags['toilets:access']) || '';
  const value = raw.split(';')[0].trim().toLowerCase();
  if (NO_ACCESS.has(value)) return 'private';
  if (PUBLIC_ACCESS.has(value)) return 'public';
  if (CUSTOMER_ACCESS.has(value)) return 'customers';
  // A toilet inside a café or shop is usually for customers unless tagged otherwise.
  if (kind === 'venue') return 'customers';
  return 'unknown';
}

function yesNo(value) {
  if (value == null) return null;
  const v = String(value).toLowerCase();
  if (['yes', 'designated', 'limited'].includes(v)) return v === 'limited' ? 'limited' : true;
  if (v === 'no') return false;
  return null;
}

function feeValue(tags, kind) {
  const v = kind === 'venue' ? tags['toilets:fee'] ?? tags.fee : tags.fee ?? tags['toilets:fee'];
  return yesNo(v);
}

function defaultName(kind, tags) {
  if (kind === 'venue') return 'Unnamed place';
  if (tags.operator) return `Restroom (${tags.operator})`;
  return 'Public restroom';
}

/**
 * Turn an Overpass JSON response into bathroom places. Private/staff-only toilets are dropped.
 * @returns {Array<object>}
 */
export function parseOverpass(json) {
  const seen = new Set();
  const places = [];
  for (const el of json?.elements ?? []) {
    if (!el || !['node', 'way', 'relation'].includes(el.type)) continue;
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const ref = `${el.type}/${el.id}`;
    if (seen.has(ref)) continue;
    seen.add(ref);

    const tags = el.tags ?? {};
    const kind = tags.amenity === 'toilets' ? 'toilets' : 'venue';
    const access = classifyAccess(tags, kind);
    if (access === 'private') continue;

    places.push({
      key: ref,
      osmRef: ref,
      appId: null,
      kind,
      name: (tags.name || defaultName(kind, tags)).slice(0, 120),
      lat,
      lon,
      access,
      details: {
        wheelchair: yesNo(kind === 'venue' ? tags['toilets:wheelchair'] ?? tags.wheelchair : tags.wheelchair ?? tags['toilets:wheelchair']),
        changingTable: yesNo(tags.changing_table ?? tags['toilets:changing_table']),
        fee: feeValue(tags, kind),
        unisex: yesNo(tags.unisex) === true || yesNo(tags.gender_segregated) === false ? true : null,
        openingHours: tags.opening_hours || null,
        level: tags.level ?? null,
        description: tags.description || null,
      },
      summary: null,
    });
  }
  return places;
}

export function osmUrl(ref) {
  return `https://www.openstreetmap.org/${ref}`;
}

/**
 * Fetch bathrooms in a bounding box. Throws OverpassError on HTTP errors.
 * @param {{south:number, west:number, north:number, east:number}} bbox
 */
export async function fetchOsmPlaces(bbox, { fetchImpl = globalThis.fetch, url = OVERPASS_URL, signal } = {}) {
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `data=${encodeURIComponent(buildOverpassQuery(bbox))}`,
    signal,
  });
  if (!res.ok) {
    throw new OverpassError(res.status);
  }
  return parseOverpass(await res.json());
}

export class OverpassError extends Error {
  constructor(status) {
    super(status === 429 || status === 504 ? 'OpenStreetMap is busy right now. Try again in a minute.' : `Couldn't load bathrooms (error ${status}).`);
    this.name = 'OverpassError';
    this.status = status;
  }
}
