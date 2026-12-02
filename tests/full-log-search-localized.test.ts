import { describe, it, expect } from 'vitest';
import ptPt from '@/src/localization/translations/pt-pt.json';
import { matchesActivitySearch } from '@/src/utils/activitySearch';

// Issue #305: the Full Log search compared the query against raw stored values
// (HEIGHT, WET, NAP...), so it only worked in English. It must also match the
// localized text the row actually displays.
const pt = (key: string) => (ptPt as Record<string, string>)[key] || key;
const en = (key: string) => key;
const matches = (activity: object, query: string, t = pt) =>
  matchesActivitySearch(activity as any, query, null, t);

const height = { id: '1', babyId: 'b', date: '2026-12-01T10:00:00Z', type: 'HEIGHT', value: 60, unit: 'cm' };
const nap = { id: '2', babyId: 'b', startTime: '2026-12-01T10:00:00Z', endTime: '2026-12-01T11:00:00Z', duration: 60, type: 'NAP', location: 'Crib', quality: 'GOOD' };
const diaper = { id: '3', babyId: 'b', time: '2026-12-01T10:00:00Z', type: 'DIRTY', condition: 'LOOSE', color: 'GREEN' };
const breast = { id: '4', babyId: 'b', time: '2026-12-01T10:00:00Z', type: 'BREAST', amount: 10, side: 'LEFT' };
const bath = { id: '5', babyId: 'b', time: '2026-12-01T10:00:00Z', soapUsed: true, shampooUsed: false };

describe('Full Log search matches localized text (issue #305)', () => {
  it('finds a measurement by its translated type', () => {
    expect(matches(height, 'altura')).toBe(true);
    expect(matches(height, 'ALTURA')).toBe(true);
  });

  it('finds activities by translated type and detail values', () => {
    expect(matches(nap, pt('Nap'))).toBe(true);
    expect(matches(nap, pt('Good'))).toBe(true);
    expect(matches(diaper, pt('Dirty'))).toBe(true);
    expect(matches(diaper, pt('Green'))).toBe(true);
    expect(matches(breast, pt('Left'))).toBe(true);
    expect(matches(bath, pt('Bath'))).toBe(true);
    expect(matches(bath, pt('Soap'))).toBe(true);
  });

  it('still matches the stored English values', () => {
    expect(matches(height, 'height')).toBe(true);
    expect(matches(height, 'height', en)).toBe(true);
    expect(matches(diaper, 'green')).toBe(true);
  });

  it('does not match unrelated text', () => {
    expect(matches(height, pt('Weight'))).toBe(false);
    expect(matches(bath, 'altura')).toBe(false);
  });

  it('matches everything for an empty query', () => {
    expect(matches(height, '')).toBe(true);
  });
});
