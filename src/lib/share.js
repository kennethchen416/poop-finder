// Links to a single bathroom: https://…/poop-finder/#b=node%2F3003@42.37410,-71.12010
// The coordinates let the map open in the right place before the data loads.

export function shareHash(place) {
  return `#b=${encodeURIComponent(place.key)}@${Number(place.lat).toFixed(5)},${Number(place.lon).toFixed(5)}`;
}

export function shareUrl(place, loc = globalThis.location) {
  return `${loc.origin}${loc.pathname}${shareHash(place)}`;
}

/** @returns {{key: string, lat: number, lon: number}|null} */
export function parseShareHash(hash) {
  const m = String(hash ?? '').match(/^#b=([^@]+)@(-?\d{1,3}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)$/);
  if (!m) return null;
  let key;
  try {
    key = decodeURIComponent(m[1]);
  } catch {
    return null;
  }
  const lat = Number(m[2]);
  const lon = Number(m[3]);
  if (!/^(?:(?:node|way|relation)\/\d+|app\/[0-9a-zA-Z-]+)$/.test(key)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { key, lat, lon };
}
