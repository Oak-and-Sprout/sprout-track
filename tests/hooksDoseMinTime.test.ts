import { describe, expect, it } from 'vitest';
import { normalizeDoseMinTime } from '../app/api/hooks/v1/dose-min-time';

describe('normalizeDoseMinTime', () => {
  it.each([[null], [undefined], [''], ['   ']])('maps %j to null', (value) => {
    expect(normalizeDoseMinTime(value)).toBeNull();
  });

  it.each([
    ['00:04:00', '00:04:00'],
    ['01:12:30', '01:12:30'],
    ['00:00:00', '00:00:00'],
    [' 00:04:00 ', '00:04:00'],
  ])('leaves a valid DD:HH:MM %j as %j', (value, expected) => {
    expect(normalizeDoseMinTime(value)).toBe(expected);
  });

  it.each([
    ['06:00', '00:06:00'],
    ['6:30', '00:06:30'],
    ['36:15', '01:12:15'],
  ])('converts legacy HH:MM %j to %j', (value, expected) => {
    expect(normalizeDoseMinTime(value)).toBe(expected);
  });

  it.each([
    ['abc'], ['4'], ['00:04:00:00'], ['00:24:00'], ['00:04:60'], ['04:60'],
    ['-1:04:00'], ['::'], ['00::00'], ['1.5:00'], ['aa:bb:cc'],
  ])('returns null for unparseable %j', (value) => {
    expect(normalizeDoseMinTime(value)).toBeNull();
  });

  it('returns null for a non-string value', () => {
    expect(normalizeDoseMinTime(240 as unknown as string)).toBeNull();
  });
});
