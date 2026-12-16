import { describe, expect, it } from 'vitest';
import { nextDose, normalizeDoseMinTime } from '../app/api/hooks/v1/dose-min-time';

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

describe('nextDose', () => {
  const last = new Date('2026-03-12T10:00:00.000Z');
  const at = (iso: string) => new Date(iso);

  it('returns null when there is no usable interval', () => {
    expect(nextDose(null, last, last)).toBeNull();
    expect(nextDose('', last, last)).toBeNull();
    expect(nextDose('abc', last, last)).toBeNull();
  });

  it('adds a DD:HH:MM interval to the last dose', () => {
    expect(nextDose('01:04:30', last, last)?.nextDoseAllowedAt.toISOString()).toBe('2026-03-13T14:30:00.000Z');
  });

  it('accepts legacy HH:MM', () => {
    expect(nextDose('06:00', last, last)?.nextDoseAllowedAt.toISOString()).toBe('2026-03-12T16:00:00.000Z');
  });

  it('counts remaining minutes up, so 0 only once the dose is allowed', () => {
    expect(nextDose('00:04:00', last, at('2026-03-12T12:00:00.000Z'))?.minutesRemaining).toBe(120);
    expect(nextDose('00:04:00', last, at('2026-03-12T13:59:30.000Z'))?.minutesRemaining).toBe(1);
    expect(nextDose('00:04:00', last, at('2026-03-12T14:00:00.000Z'))?.minutesRemaining).toBe(0);
    expect(nextDose('00:04:00', last, at('2026-03-12T18:00:00.000Z'))?.minutesRemaining).toBe(0);
  });
});
