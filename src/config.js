// App-wide settings. Values starting with VITE_ come from a .env file (see .env.example).

const env = (typeof import.meta !== 'undefined' && import.meta.env) || {};

export const SUPABASE_URL = env.VITE_SUPABASE_URL || '';
/** The publishable key (sb_publishable_…) is meant to be public; row-level security protects the data. */
export const SUPABASE_KEY = env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY || '';

/** 'supabase' when keys are configured, otherwise 'demo' (data stays in this browser). */
export const BACKEND_MODE = SUPABASE_URL && SUPABASE_KEY ? 'supabase' : 'demo';

/**
 * Default presence rules for posting, confirming and changing codes (used in demo mode).
 * With Supabase, the app reads the live values from the database's presence_radius_m()
 * and max_accuracy_m() at start-up, so the database is the single source of truth.
 */
export const PRESENCE_RADIUS_M = 150;
export const MAX_ACCURACY_M = 100;

/** The rules in force right now. Read these at call time; setPresenceRules() updates them. */
export const presenceRules = { radius: PRESENCE_RADIUS_M, maxAccuracy: MAX_ACCURACY_M };

export function setPresenceRules({ radius, maxAccuracy } = {}) {
  if (Number.isFinite(radius) && radius > 0) presenceRules.radius = radius;
  if (Number.isFinite(maxAccuracy) && maxAccuracy > 0) presenceRules.maxAccuracy = maxAccuracy;
}

/** A code with no on-site confirmation for this long is shown as "may be outdated". */
export const CODE_STALE_DAYS = 60;

/** Don't query OpenStreetMap below this zoom (the area would be too large). */
export const MIN_FETCH_ZOOM = 14;

/** Preview build for sandboxed hosts: no OpenStreetMap requests, sample data only. */
export const OFFLINE_PREVIEW = env.VITE_OFFLINE_PREVIEW === 'true';

export const OVERPASS_URL = env.VITE_OVERPASS_URL || 'https://overpass-api.de/api/interpreter';

/**
 * Base map: CARTO Positron. CARTO asks for a free key (carto.com/basemaps/apikey); without one
 * the tiles may carry an "API key required" watermark. The key is public by design (it's in
 * every tile URL). Set VITE_TILE_URL to override, or to "none" to hide the base map.
 */
export const CARTO_KEY = env.VITE_CARTO_KEY || '';
export const TILE_URL =
  env.VITE_TILE_URL ||
  `https://basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png${CARTO_KEY ? `?key=${encodeURIComponent(CARTO_KEY)}` : ''}`;
const OSM_CREDIT = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
export const TILE_ATTRIBUTION = env.VITE_TILE_URL ? OSM_CREDIT : `${OSM_CREDIT}, &copy; <a href="https://carto.com/attribution/">CARTO</a>`;

/** Used if the base map's tiles can't load at all, so the map never goes blank. */
export const FALLBACK_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const FALLBACK_TILE_ATTRIBUTION = OSM_CREDIT;

/** Map starts here when location isn't available (Harvard Yard). */
export const DEFAULT_CENTER = [42.3744, -71.1169];
export const DEFAULT_ZOOM = 16;
