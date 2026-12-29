import { describe, it, expect } from 'vitest';
import { createOfflineCache, MAX_SAVED_PLACES } from '../../src/lib/offlineCache.js';

function memoryStorage({ limit = Infinity } = {}) {
  const m = new Map();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => {
      if (v.length > limit) throw new Error('QuotaExceededError');
      m.set(k, v);
    },
    removeItem: (k) => m.delete(k),
  };
}

const place = (n) => ({ key: `node/${n}`, osmRef: `node/${n}`, appId: `a${n}`, kind: 'venue', name: `Cafe ${n}`, lat: 42 + n / 1000, lon: -71, access: 'customers', details: {}, summary: null, extra: 'dropped' });
const code = { id: 'c1', code: '2580#', confirms: 1, fails: 0, created_at: '2026-12-29T00:00:00Z' };

describe('offline cache', () => {
  it('saves and returns an opened bathroom with its codes and reviews', () => {
    let t = 1000;
    const cache = createOfflineCache({ storage: memoryStorage(), now: () => t });
    cache.saveDetails(place(1), [code], [{ id: 'r1', cleanliness: 4, overall: 5 }]);
    const saved = cache.getDetails('node/1');
    expect(saved).toMatchObject({ codes: [code], reviews: [{ id: 'r1' }], savedAt: 1000 });
    expect(saved.place).not.toHaveProperty('extra');
    expect(cache.getDetails('node/2')).toBeNull();
  });

  it('keeps only the most recently opened bathrooms', () => {
    let t = 0;
    const cache = createOfflineCache({ storage: memoryStorage(), now: () => ++t });
    for (let i = 0; i < MAX_SAVED_PLACES + 5; i++) cache.saveDetails(place(i), [], []);
    expect(cache.getDetails('node/0')).toBeNull();
    expect(cache.getDetails('node/4')).toBeNull();
    expect(cache.getDetails('node/5')).not.toBeNull();
    expect(cache.getDetails(`node/${MAX_SAVED_PLACES + 4}`)).not.toBeNull();
  });

  it('combines the last area with opened bathrooms for offline use', () => {
    let t = 10;
    const cache = createOfflineCache({ storage: memoryStorage(), now: () => t });
    cache.saveArea([place(1), place(2)]);
    t = 20;
    cache.saveDetails(place(3), [code], []);
    cache.saveDetails(place(1), [code], []);
    const { places, savedAt } = cache.offlinePlaces();
    expect(places.map((p) => p.key).sort()).toEqual(['node/1', 'node/2', 'node/3']);
    expect(savedAt).toBe(20);
    cache.saveArea([]); // an empty load doesn't wipe the saved area
    expect(cache.getArea().places).toHaveLength(2);
  });

  it('survives missing, broken or full storage', () => {
    expect(createOfflineCache({ storage: null }).getDetails('x')).toBeNull();
    expect(createOfflineCache({ storage: null }).offlinePlaces()).toEqual({ places: [], savedAt: null });
    const broken = memoryStorage();
    broken.setItem('poop-finder-offline-v1', '{not json');
    expect(createOfflineCache({ storage: broken }).getArea()).toBeNull();
    const tiny = createOfflineCache({ storage: memoryStorage({ limit: 50 }) });
    expect(() => tiny.saveDetails(place(1), [code], [])).not.toThrow();
  });
});
