import { describe, it, expect } from 'vitest';
import { shareHash, shareUrl, parseShareHash } from '../../src/lib/share.js';

const cafe = { key: 'node/3003', lat: 42.3741, lon: -71.1201 };

describe('share links', () => {
  it('round-trips a bathroom through a link', () => {
    expect(shareHash(cafe)).toBe('#b=node%2F3003@42.37410,-71.12010');
    expect(shareUrl(cafe, { origin: 'https://kennethchen416.github.io', pathname: '/poop-finder/' }))
      .toBe('https://kennethchen416.github.io/poop-finder/#b=node%2F3003@42.37410,-71.12010');
    expect(parseShareHash(shareHash(cafe))).toEqual({ key: 'node/3003', lat: 42.3741, lon: -71.1201 });
    const own = { key: 'app/1b4e28ba-2fa1-11d2-883f-0016d3cca427', lat: -33.9, lon: 151.2 };
    expect(parseShareHash(shareHash(own))).toEqual({ ...own, lat: -33.9, lon: 151.2 });
  });

  it('rejects anything else', () => {
    for (const h of ['', '#', '#b=', '#b=node%2F1@95,0', '#b=node%2F1@1,181', '#b=user%2Fx@1,1', '#b=%E0%A4%A@1,1', '#b=node%2Fabc@1,1', '#other=1']) {
      expect(parseShareHash(h), h).toBeNull();
    }
  });
});
