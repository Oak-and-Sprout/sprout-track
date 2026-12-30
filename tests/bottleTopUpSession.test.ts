import { describe, it, expect } from 'vitest';
import { breastSessionIds } from '@/src/utils/feedSessionUtils';
import { aggregateFeedStats } from '@/src/utils/feedStatsUtils';

// Issue #261: a bottle top-up linked to a nursing session (same sessionId as
// at least one BREAST row) is part of that feed, so the daily summary counts
// the session once. The bottle's amount still adds to the bottle total.
const at = (iso: string) => new Date(iso);
const startOfDay = at('2026-07-10T00:00:00.000Z');
const endOfDay = at('2026-07-10T23:59:59.999Z');

const left = (iso: string, sessionId: string | null) =>
  ({ type: 'BREAST', side: 'LEFT', time: at(iso), feedDuration: 600, amount: null, sessionId });
const right = (iso: string, sessionId: string | null) =>
  ({ type: 'BREAST', side: 'RIGHT', time: at(iso), feedDuration: 300, amount: null, sessionId });
const bottle = (iso: string, amount: number, sessionId: string | null) =>
  ({ type: 'BOTTLE', time: at(iso), amount, unitAbbr: 'OZ', sessionId });

describe('breastSessionIds', () => {
  it('returns only session ids that a BREAST row carries', () => {
    const ids = breastSessionIds([
      left('2026-07-10T08:00:00Z', 's1'),
      bottle('2026-07-10T08:20:00Z', 2, 's1'),
      bottle('2026-07-10T12:00:00Z', 3, 'only-bottles'),
      bottle('2026-07-10T12:05:00Z', 1, 'only-bottles'),
      left('2026-07-10T15:00:00Z', null),
    ]);
    expect([...ids]).toEqual(['s1']);
  });
});

describe('aggregateFeedStats with bottle top-ups (#261)', () => {
  it('counts a nursing session plus its linked top-up as one feed', () => {
    const activities = [
      left('2026-07-10T08:00:00Z', 's1'),
      right('2026-07-10T08:12:00Z', 's1'),
      bottle('2026-07-10T08:20:00Z', 2, 's1'),
    ];
    const stats = aggregateFeedStats(activities, undefined, startOfDay, endOfDay, 'OZ');
    expect(stats.milkFeedCount).toBe(1);
    expect(stats.bottleFeedTotal).toBe(2);
    expect(stats.leftBreastMinutes).toBe(10);
    expect(stats.rightBreastMinutes).toBe(5);
  });

  it('still counts an unlinked bottle as its own feed', () => {
    const activities = [
      left('2026-07-10T08:00:00Z', 's1'),
      bottle('2026-07-10T08:20:00Z', 2, null),
      bottle('2026-07-10T11:00:00Z', 4, 'unlinked-unique'),
    ];
    const stats = aggregateFeedStats(activities, undefined, startOfDay, endOfDay, 'OZ');
    expect(stats.milkFeedCount).toBe(3);
    expect(stats.bottleFeedTotal).toBe(6);
  });

  it('does not merge bottles that share an id with no breast row', () => {
    const activities = [
      bottle('2026-07-10T12:00:00Z', 3, 'only-bottles'),
      bottle('2026-07-10T12:05:00Z', 1, 'only-bottles'),
    ];
    const stats = aggregateFeedStats(activities, undefined, startOfDay, endOfDay, 'OZ');
    expect(stats.milkFeedCount).toBe(2);
  });

  it('counts the feed on the day the session started, the amount on the bottle day', () => {
    const lateSession = left('2026-07-09T23:50:00Z', 's2');
    const topUp = bottle('2026-07-10T00:10:00Z', 3, 's2');
    const stats = aggregateFeedStats([topUp], [lateSession, topUp], startOfDay, endOfDay, 'OZ');
    expect(stats.milkFeedCount).toBe(0);
    expect(stats.bottleFeedTotal).toBe(3);
  });
});
