import { AppError } from '../lib/errors.js';

/**
 * Ask the browser for the current position.
 * Geolocation only works on https:// pages (or localhost).
 * maximumAge defaults to 0 so on-site checks always use a fresh fix.
 * @returns {Promise<{lat:number, lon:number, accuracy:number}>}
 */
export function getPosition({ timeout = 15000, maximumAge = 0 } = {}) {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new AppError('no_location'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy }),
      (err) => reject(new AppError(err.code === 1 ? 'location_denied' : 'no_location')),
      { enableHighAccuracy: true, timeout, maximumAge },
    );
  });
}
