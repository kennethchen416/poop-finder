import { describe, it, expect } from 'vitest';
import { parseOpeningHours, openStatus, openLabel } from '../../src/lib/hours.js';

// 2026-12-21 is a Monday. Local time (no Z) so tests behave the same in any timezone.
const at = (day, hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(2026, 11, 21 + day, h, m);
};
const MON = 0, TUE = 1, FRI = 4, SAT = 5, SUN = 6;

describe('opening hours', () => {
  it('handles 24/7', () => {
    expect(openLabel('24/7', at(SUN, '03:00'))).toEqual({ open: true, text: 'Open 24 hours' });
  });

  it('handles a plain daily range', () => {
    expect(openLabel('06:00-22:00', at(MON, '12:00'))).toEqual({ open: true, text: 'Open until 22:00' });
    expect(openLabel('06:00-22:00', at(MON, '05:00'))).toEqual({ open: false, text: 'Closed · opens 06:00' });
    expect(openLabel('06:00-22:00', at(MON, '22:00'))).toEqual({ open: false, text: 'Closed now' });
  });

  it('applies weekday rules and "off"', () => {
    const h = 'Mo-Fr 08:00-18:00; Sa 09:00-14:00; Su off';
    expect(openStatus(parseOpeningHours(h), at(TUE, '17:59')).open).toBe(true);
    expect(openStatus(parseOpeningHours(h), at(SAT, '14:30')).open).toBe(false);
    expect(openStatus(parseOpeningHours(h), at(SUN, '12:00')).open).toBe(false);
    expect(openLabel(h, at(SAT, '08:00')).text).toBe('Closed · opens 09:00');
  });

  it('supports split ranges, day lists and wrap-around day ranges', () => {
    expect(openStatus(parseOpeningHours('Mo-Fr 08:00-12:00,13:00-17:00'), at(MON, '12:30')).open).toBe(false);
    expect(openStatus(parseOpeningHours('Mo-Fr 08:00-12:00,13:00-17:00'), at(MON, '13:30')).open).toBe(true);
    expect(openStatus(parseOpeningHours('Mo,We,Fr 10:00-16:00'), at(TUE, '12:00')).open).toBe(false);
    expect(openStatus(parseOpeningHours('Mo,We,Fr 10:00-16:00'), at(FRI, '12:00')).open).toBe(true);
    expect(openStatus(parseOpeningHours('Fr-Mo 10:00-16:00'), at(SUN, '12:00')).open).toBe(true);
    expect(openStatus(parseOpeningHours('Fr-Mo 10:00-16:00'), at(TUE, '12:00')).open).toBe(false);
  });

  it('handles ranges past midnight', () => {
    const h = 'Fr 18:00-02:00';
    expect(openLabel(h, at(FRI, '23:00'))).toEqual({ open: true, text: 'Open until 02:00' });
    expect(openLabel(h, at(SAT, '01:30'))).toEqual({ open: true, text: 'Open until 02:00' });
    expect(openStatus(parseOpeningHours(h), at(SAT, '02:30')).open).toBe(false);
  });

  it('later rules override earlier ones; comma rules add to them', () => {
    const override = 'Mo-Su 08:00-20:00; Su 10:00-16:00';
    expect(openStatus(parseOpeningHours(override), at(SUN, '09:00')).open).toBe(false);
    expect(openStatus(parseOpeningHours(override), at(SAT, '09:00')).open).toBe(true);
    const additional = 'Mo-Fr 08:00-12:00, Mo 14:00-16:00';
    expect(openStatus(parseOpeningHours(additional), at(MON, '15:00')).open).toBe(true);
    expect(openStatus(parseOpeningHours(additional), at(MON, '10:00')).open).toBe(true);
    expect(openStatus(parseOpeningHours(additional), at(TUE, '15:00')).open).toBe(false);
  });

  it('skips holiday rules and ends at midnight', () => {
    expect(openStatus(parseOpeningHours('Mo-Fr 08:00-18:00; PH off'), at(MON, '09:00')).open).toBe(true);
    expect(openLabel('Mo-Su 18:00-24:00', at(MON, '23:00')).text).toBe('Open until midnight');
    expect(openLabel('8:00-9:30', at(MON, '9:00')).text).toBe('Open until 09:30');
  });

  it('returns null for missing or unsupported values', () => {
    for (const h of [null, '', 'sunrise-sunset', 'Jan-Mar 08:00-12:00', 'Mo-Fr 08:00-18:00 "ask staff"', '25:00-26:00', 'Mo-Fr', 'yes']) {
      expect(openLabel(h, at(MON, '12:00')), String(h)).toBeNull();
    }
  });
});
