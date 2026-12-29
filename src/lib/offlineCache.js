// Keeps what you've recently seen on this device, so the app still helps with no signal
// (bathrooms are often in basements): the bathrooms in the last area you loaded, and the
// codes and reviews of the bathrooms you opened most recently. Everything here is already
// public; nothing about you is stored.

const KEY = 'poop-finder-offline-v1';
export const MAX_SAVED_PLACES = 40;
export const MAX_AREA_PLACES = 400;

function browserStorage() {
  try {
    const s = globalThis.localStorage;
    s.setItem('__probe', '1');
    s.removeItem('__probe');
    return s;
  } catch {
    return null;
  }
}

/** Only the fields the app needs to draw a pin and a details sheet. */
function slim(place) {
  const { key, osmRef, appId, kind, name, lat, lon, access, details, summary } = place;
  return { key, osmRef, appId, kind, name, lat, lon, access, details, summary };
}

/**
 * @param {{storage?: Storage|null, now?: () => number}} options
 */
export function createOfflineCache({ storage = browserStorage(), now = () => Date.now() } = {}) {
  const empty = () => ({ details: {}, area: null });

  function read() {
    if (!storage) return empty();
    try {
      const data = JSON.parse(storage.getItem(KEY));
      return data && typeof data === 'object' && data.details ? data : empty();
    } catch {
      return empty();
    }
  }

  function write(data) {
    if (!storage) return;
    try {
      storage.setItem(KEY, JSON.stringify(data));
    } catch {
      // Storage full: keep the newest half of the saved bathrooms and try once more.
      const keep = Object.entries(data.details)
        .sort((a, b) => b[1].savedAt - a[1].savedAt)
        .slice(0, Math.floor(MAX_SAVED_PLACES / 2));
      try {
        storage.setItem(KEY, JSON.stringify({ ...data, details: Object.fromEntries(keep) }));
      } catch {
        /* give up quietly: offline copies are a convenience */
      }
    }
  }

  return {
    /** Remember an opened bathroom's codes and reviews. */
    saveDetails(place, codes, reviews) {
      const data = read();
      data.details[place.key] = { place: slim(place), codes, reviews, savedAt: now() };
      const entries = Object.entries(data.details).sort((a, b) => b[1].savedAt - a[1].savedAt);
      data.details = Object.fromEntries(entries.slice(0, MAX_SAVED_PLACES));
      write(data);
    },

    /** @returns {{place: object, codes: Array, reviews: Array, savedAt: number}|null} */
    getDetails(key) {
      return read().details[key] ?? null;
    },

    /** Remember the bathrooms shown on the map (a fresh load replaces the old area). */
    saveArea(places) {
      if (!places.length) return;
      const data = read();
      data.area = { places: places.slice(0, MAX_AREA_PLACES).map(slim), savedAt: now() };
      write(data);
    },

    /** @returns {{places: Array, savedAt: number}|null} */
    getArea() {
      return read().area;
    },

    /** Bathrooms to show while offline: the last area plus any opened bathroom not in it. */
    offlinePlaces() {
      const data = read();
      const byKey = new Map((data.area?.places ?? []).map((p) => [p.key, p]));
      for (const { place } of Object.values(data.details)) if (!byKey.has(place.key)) byKey.set(place.key, place);
      const times = [data.area?.savedAt, ...Object.values(data.details).map((d) => d.savedAt)].filter(Boolean);
      return { places: [...byKey.values()], savedAt: times.length ? Math.max(...times) : null };
    },

    clear() {
      storage?.removeItem(KEY);
    },
  };
}
