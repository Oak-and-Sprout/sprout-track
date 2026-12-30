import { describe, it, expect } from 'vitest';
import { aggregateFeedStats, aggregateSolids } from '@/src/utils/feedStatsUtils';

// Issue #207: the daily stats bar splits bottle/breast ("milk") feeds from
// solid feeds so each renders its own tile with its own count. Solids come
// from food-log activities (foodId) now that legacy SOLIDS feeds are
// converted into food logs at startup.
const at = (iso: string) => new Date(iso);

const startOfDay = at('2026-07-10T00:00:00.000Z');
const endOfDay = at('2026-07-10T23:59:59.999Z');

describe('aggregateFeedStats', () => {
  it('counts a bottle-only day under milkFeedCount with no solids', () => {
    const activities = [
      { type: 'BOTTLE', time: at('2026-07-10T08:00:00Z'), amount: 4, unitAbbr: 'OZ' },
      { type: 'BOTTLE', time: at('2026-07-10T12:00:00Z'), amount: 3, unitAbbr: 'OZ' },
    ];
    const stats = aggregateFeedStats(activities, undefined, startOfDay, endOfDay, 'OZ');
    expect(stats.milkFeedCount).toBe(2);
    expect(stats.bottleFeedTotal).toBe(7);
    expect(stats.solidsCount).toBe(0);
    expect(stats.solidsAmounts).toEqual({});
  });

  it('counts a food-log-only day under solidsCount with no milk feeds', () => {
    const activities = [
      { foodId: 'banana', time: at('2026-07-10T09:00:00Z'), amount: 45, unitAbbr: 'G' },
      { foodId: 'carrot', time: at('2026-07-10T17:00:00Z'), amount: 30, unitAbbr: 'G' },
    ];
    const stats = aggregateFeedStats(activities, undefined, startOfDay, endOfDay, 'OZ');
    expect(stats.solidsCount).toBe(2);
    expect(stats.solidsAmounts).toEqual({ g: 75 });
    expect(stats.milkFeedCount).toBe(0);
    expect(stats.bottleFeedTotal).toBe(0);
  });

  it('splits a mixed day: bottle + breast count as milk, food logs separately', () => {
    const activities = [
      { type: 'BOTTLE', time: at('2026-07-10T08:00:00Z'), amount: 4, unitAbbr: 'OZ' },
      { type: 'BREAST', time: at('2026-07-10T11:00:00Z'), side: 'LEFT', feedDuration: 480 },
      { foodId: 'banana', time: at('2026-07-10T13:00:00Z'), amount: 45, unitAbbr: 'G' },
    ];
    const stats = aggregateFeedStats(activities, undefined, startOfDay, endOfDay, 'OZ');
    expect(stats.milkFeedCount).toBe(2);
    expect(stats.solidsCount).toBe(1);
    expect(stats.leftBreastMinutes).toBe(8);
    expect(stats.rightBreastMinutes).toBe(0);
    expect(stats.solidsAmounts).toEqual({ g: 45 });
  });

  it('accumulates food-log amounts per lowercase unit, defaulting missing units to g', () => {
    const activities = [
      { foodId: 'banana', time: at('2026-07-10T09:00:00Z'), amount: 45, unitAbbr: 'G' },
      { foodId: 'carrot', time: at('2026-07-10T12:00:00Z'), amount: 2, unitAbbr: 'TBSP' },
      { foodId: 'pear', time: at('2026-07-10T17:00:00Z'), amount: 15 },
      // Logs without an amount still count toward solidsCount
      { foodId: 'apple', time: at('2026-07-10T18:00:00Z') },
    ];
    const stats = aggregateFeedStats(activities, undefined, startOfDay, endOfDay, 'OZ');
    expect(stats.solidsCount).toBe(4);
    expect(stats.solidsAmounts).toEqual({ g: 60, tbsp: 2 });
  });

  it('excludes soft-deleted food logs and unconverted SOLIDS feeds', () => {
    const activities = [
      { foodId: 'banana', time: at('2026-07-10T09:00:00Z'), amount: 45, unitAbbr: 'G', deletedAt: at('2026-07-11T00:00:00Z') },
      // Defensive: an unconverted SOLIDS feed no longer counts (food logs are
      // the single source of truth for solids)
      { type: 'SOLIDS', time: at('2026-07-10T12:00:00Z'), amount: 30, unitAbbr: 'G' },
    ];
    const stats = aggregateFeedStats(activities, undefined, startOfDay, endOfDay, 'OZ');
    expect(stats.solidsCount).toBe(0);
    expect(stats.solidsAmounts).toEqual({});
    expect(stats.milkFeedCount).toBe(0);
  });

  it('converts bottle amounts to the preferred unit, defaulting missing units to OZ', () => {
    const activities = [
      { type: 'BOTTLE', time: at('2026-07-10T08:00:00Z'), amount: 1, unitAbbr: 'OZ' },
      { type: 'BOTTLE', time: at('2026-07-10T12:00:00Z'), amount: 30, unitAbbr: 'ML' },
      { type: 'BOTTLE', time: at('2026-07-10T16:00:00Z'), amount: 1 },
    ];
    const stats = aggregateFeedStats(activities, undefined, startOfDay, endOfDay, 'ML');
    expect(stats.milkFeedCount).toBe(3);
    // 1 oz + 30 ml + 1 oz = 29.5735 + 30 + 29.5735 ml
    expect(stats.bottleFeedTotal).toBeCloseTo(89.147, 3);
  });

  it('groups breast rows into sessions and attributes each to its start day', () => {
    // One session spanning midnight into the 10th's window; grouping needs the
    // surrounding days' rows (windowActivities)
    const windowActivities = [
      { type: 'BREAST', time: at('2026-07-10T23:50:00Z'), side: 'LEFT', feedDuration: 600 },
      { type: 'BREAST', time: at('2026-07-11T00:10:00Z'), side: 'RIGHT', feedDuration: 480 },
    ];
    const stats = aggregateFeedStats([], windowActivities, startOfDay, endOfDay, 'OZ');
    expect(stats.milkFeedCount).toBe(1);
    expect(stats.leftBreastMinutes).toBe(10);
    expect(stats.rightBreastMinutes).toBe(8);

    // The same session belongs to the 10th, not the 11th
    const nextDay = aggregateFeedStats(
      [],
      windowActivities,
      at('2026-07-11T00:00:00.000Z'),
      at('2026-07-11T23:59:59.999Z'),
      'OZ'
    );
    expect(nextDay.milkFeedCount).toBe(0);
  });

  it('ignores feeds outside the day window and non-feed activities', () => {
    const activities = [
      { type: 'BOTTLE', time: at('2026-07-09T23:00:00Z'), amount: 4, unitAbbr: 'OZ' },
      { foodId: 'banana', time: at('2026-07-11T09:00:00Z'), amount: 45, unitAbbr: 'G' },
      // Breast-milk adjustment: has amount but no type — must never count
      { time: at('2026-07-10T10:00:00Z'), amount: 5, reason: 'donation' },
      // Diaper: has type but no amount
      { type: 'WET', time: at('2026-07-10T10:00:00Z'), condition: 'NORMAL' },
    ];
    const stats = aggregateFeedStats(activities, undefined, startOfDay, endOfDay, 'OZ');
    expect(stats.milkFeedCount).toBe(0);
    expect(stats.solidsCount).toBe(0);
    expect(stats.bottleFeedTotal).toBe(0);
  });

  it('returns all zeros for empty input', () => {
    const stats = aggregateFeedStats([], undefined, startOfDay, endOfDay, 'OZ');
    expect(stats).toEqual({
      milkFeedCount: 0,
      bottleFeedTotal: 0,
      leftBreastMinutes: 0,
      rightBreastMinutes: 0,
      solidsCount: 0,
      solidsAmounts: {},
    });
  });
});

// Issue #295: Reports > Nutrition statistics and the monthly report counted only
// legacy SOLIDS feeds, which no longer exist once converted into food logs, so
// the Solids counter stayed 0. aggregateSolids counts both.
describe('aggregateSolids', () => {
  it('counts a food log as one solids feed, with per-food averages by catalog name', () => {
    const activities = [
      { foodId: 'banana', foods: null, time: '2026-07-10T09:00:00Z', amount: 40, unitAbbr: 'G', food: { id: 'banana', name: 'Banana' } },
      { foodId: 'banana', foods: null, time: '2026-07-11T09:00:00Z', amount: 20, unitAbbr: 'G', food: { id: 'banana', name: 'Banana' } },
    ];
    const solids = aggregateSolids(activities);
    expect(solids.count).toBe(2);
    expect(solids.amounts).toEqual({ g: 60 });
    expect(solids.avgByFood).toEqual([{ food: 'Banana', avgAmount: 30, unit: 'G', count: 2 }]);
  });

  it('counts a multi-food meal once and averages each food by its own amount', () => {
    const meal = {
      foodId: null,
      foods: JSON.stringify([
        { foodId: 'carrot', amount: 15, unitAbbr: 'G' },
        { foodId: 'pea', amount: 2, unitAbbr: 'TBSP' },
      ]),
      time: '2026-07-10T12:00:00Z',
      amount: null,
      unitAbbr: null,
      foodItems: [
        { foodId: 'carrot', name: 'Carrot', amount: 15, unitAbbr: 'G' },
        { foodId: 'pea', name: 'Pea', amount: 2, unitAbbr: 'TBSP' },
      ],
    };
    const solids = aggregateSolids([meal]);
    expect(solids.count).toBe(1);
    expect(solids.amounts).toEqual({ g: 15, tbsp: 2 });
    expect(solids.avgByFood.map(f => f.food).sort()).toEqual(['Carrot', 'Pea']);
  });

  it('still counts unconverted legacy SOLIDS feeds and ignores milk feeds and deleted logs', () => {
    const activities = [
      { type: 'SOLIDS', time: '2026-07-10T09:00:00Z', amount: 10, unitAbbr: 'G', food: 'Apple' },
      { type: 'BOTTLE', time: '2026-07-10T10:00:00Z', amount: 4, unitAbbr: 'OZ' },
      { type: 'BREAST', time: '2026-07-10T11:00:00Z', side: 'LEFT', feedDuration: 300 },
      { foodId: 'pear', time: '2026-07-10T12:00:00Z', deletedAt: '2026-07-10T13:00:00Z' },
    ];
    const solids = aggregateSolids(activities);
    expect(solids.count).toBe(1);
    expect(solids.avgByFood).toEqual([{ food: 'Apple', avgAmount: 10, unit: 'G', count: 1 }]);
  });

  it('counts logs without an amount but leaves them out of the averages', () => {
    const solids = aggregateSolids([{ foodId: 'apple', time: '2026-07-10T09:00:00Z' }]);
    expect(solids.count).toBe(1);
    expect(solids.amounts).toEqual({});
    expect(solids.avgByFood).toEqual([]);
  });
});
