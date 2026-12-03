import { describe, it, expect } from 'vitest';
import ptPt from '@/src/localization/translations/pt-pt.json';
import { matchesActivitySearch } from '@/src/utils/activitySearch';
import { getActivityDescription } from '@/src/components/Timeline/utils';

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
// Local (no Z) so every row renders "Mar 12, 2:30 PM" whatever the test machine's timezone
const when = '2026-03-12T14:30:00';
const bottle = { id: '6', babyId: 'b', time: when, type: 'BOTTLE', amount: 120, unitAbbr: 'ML', bottleType: 'Formula' };
const pump = { id: '7', babyId: 'b', startTime: when, endTime: '2026-03-12T15:00:00', leftAmount: 50, rightAmount: 60, totalAmount: 110, unit: 'ml', pumpAction: 'FED' };
const medicine = { id: '8', babyId: 'b', time: when, doseAmount: 5, medicineId: 'm', unitAbbr: 'ML' };
const food = { id: '9', babyId: 'b', time: when, foodId: 'f', food: { name: 'Banana' }, isFirstTry: true, hadReaction: true };
const play = { id: '10', babyId: 'b', startTime: when, type: 'TUMMY_TIME', activities: 'Blocks', duration: 15 };
const sleep = { ...nap, startTime: when, endTime: '2026-03-12T15:00:00', duration: 30 };
const measured = { ...height, date: when };
const timed = [bottle, pump, medicine, food, play, sleep, measured, { ...diaper, time: when }, { ...bath, time: when }];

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

  it('finds bottle, pump, medicine, food and play rows by translated text', () => {
    expect(matches(bottle, pt('Bottle'))).toBe(true);
    expect(matches(bottle, pt('Formula'))).toBe(true);
    expect(matches(pump, pt('Breast Pumping'))).toBe(true);
    expect(matches(pump, pt('Fed'))).toBe(true);
    expect(matches(medicine, pt('Medicine'))).toBe(true);
    expect(matches(food, pt('First try!'))).toBe(true);
    expect(matches(food, pt('Reaction'))).toBe(true);
    expect(matches(food, 'banana')).toBe(true);
    expect(matches(play, pt('Tummy Time'))).toBe(true);
  });

  it('does not match a row because of when it was logged', () => {
    for (const t of [pt, en]) {
      for (const activity of timed) {
        for (const query of ['mar', '30', 'pm', '2:30', '00:30']) {
          expect(matches(activity, query, t), `${activity.id} "${query}"`).toBe(false);
        }
      }
    }
    const now = new Date().toISOString();
    for (const activity of timed) {
      const logged = { ...activity, time: now, date: now, startTime: now, endTime: now };
      expect(matches(logged, pt('Today')), activity.id).toBe(false);
      expect(matches(logged, 'today', en), activity.id).toBe(false);
    }
  });

  it('ignores the date in every date and time format', () => {
    const settings = { dateFormat: 'DD/MM/YYYY', timeFormat: '24h' } as any;
    for (const activity of timed) {
      for (const query of ['mar', '14:30', '14']) {
        expect(matchesActivitySearch(activity as any, query, settings, pt), `${activity.id} "${query}"`).toBe(false);
      }
    }
  });

  it('still finds rows by a numeric amount', () => {
    expect(matches(bottle, '120')).toBe(true);
    expect(matches(pump, '110')).toBe(true);
    expect(matches(medicine, '5')).toBe(true);
    expect(matches(play, '15')).toBe(true);
    expect(matches({ ...bottle, amount: 30 }, '30')).toBe(true);
  });

  it('leaves the rendered row description untouched', () => {
    expect(getActivityDescription(bottle as any, null, en).details).toBe('Mar 12, 2:30 PM • 120 ml (Formula)');
    expect(getActivityDescription(sleep as any, null, en).details).toBe('(00:30) Mar 12, 2:30 PM - 3:00 PM • Crib • Good');
    expect(getActivityDescription(pump as any, null, en).details).toBe('(00:30) Mar 12, 2:30 PM • Left: 50 ml + Right: 60 ml • Total Amount: 110 ml • Fed');
    expect(getActivityDescription(bottle as any, null, en, false).details).toBe('120 ml (Formula)');
  });

  it('matches everything for an empty query', () => {
    expect(matches(height, '')).toBe(true);
  });
});
