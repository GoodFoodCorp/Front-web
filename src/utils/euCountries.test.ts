import { describe, expect, it } from 'vitest';
import { countryName, EU_COUNTRIES } from './euCountries';

describe('EU countries', () => {
  it('lists the 27 member states once each', () => {
    expect(EU_COUNTRIES).toHaveLength(27);
    expect(new Set(EU_COUNTRIES.map((c) => c.code)).size).toBe(27);
    expect(new Set(EU_COUNTRIES.map((c) => c.name)).size).toBe(27);
  });

  // user-service refuses any other code: the form must not offer one
  it('has the same codes as the delivery zone of user-service', () => {
    const served = 'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE'.split(' ');
    expect(EU_COUNTRIES.map((c) => c.code).sort()).toEqual([...served].sort());
  });

  it('uses ISO codes and non-empty French names', () => {
    for (const c of EU_COUNTRIES) {
      expect(c.code).toMatch(/^[A-Z]{2}$/);
      expect(c.name.trim()).not.toBe('');
    }
  });

  it('gives the name of a code, the code itself when unknown, and nothing for nothing', () => {
    expect(countryName('FR')).toBe('France');
    expect(countryName('BE')).toBe('Belgique');
    expect(countryName('US')).toBe('US');
    expect(countryName(undefined)).toBe('');
  });
});
