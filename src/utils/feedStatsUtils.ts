/**
 * Pure aggregation of a day's feed activities for the daily-stats tiles
 * (issue #207): bottle + breast feeds are counted together as "milk" feeds,
 * solids are counted separately so each can render its own tile. Solids come
 * from FOOD LOG activities (the food tracker is the single source of truth
 * now that legacy SOLIDS feeds are converted at startup).
 */

import { convertVolume } from './unit-conversion';
import { groupBreastFeedSessions, BreastFeedLike } from './feedSessionUtils';
import { foodLogAmountsByUnit, isFoodLogActivity, resolveFoodItemDetails, sumAmountsByUnit } from './foodLogUtils';

/** Minimal shape of a feed activity needed for daily-stats aggregation. */
export interface FeedActivityLike {
  type?: string;
  time?: string | Date;
  amount?: number | null;
  unitAbbr?: string | null;
}

/** Minimal shape of a food-log activity needed for daily-stats aggregation. */
export interface FoodLogActivityLike {
  foodId?: string | null;
  /** Multi-food items JSON; may carry per-food amounts (#271). */
  foods?: string | null;
  time: string | Date;
  amount?: number | null;
  unitAbbr?: string | null;
  deletedAt?: string | Date | null;
}

export interface FeedStats {
  /** Bottle feeds plus breast-feed sessions (issue #198 grouping). */
  milkFeedCount: number;
  /** Total bottle volume in the preferred unit. */
  bottleFeedTotal: number;
  leftBreastMinutes: number;
  rightBreastMinutes: number;
  /** Food logs on the day (was: SOLIDS feed count before the conversion). */
  solidsCount: number;
  /** Solids totals keyed by lowercase unit abbreviation (e.g. { g: 45 }). */
  solidsAmounts: Record<string, number>;
}

/**
 * Aggregate feed stats for the day between startOfDay and endOfDay.
 * `windowActivities` (the surrounding days too) is used for breast-session
 * grouping so sessions that span midnight group correctly; each session is
 * attributed to the day it started. Falls back to `activities`.
 */
export function aggregateFeedStats(
  activities: unknown[],
  windowActivities: unknown[] | undefined,
  startOfDay: Date,
  endOfDay: Date,
  preferredUnit: string
): FeedStats {
  let milkFeedCount = 0;
  let bottleFeedTotal = 0;
  let leftBreastMinutes = 0;
  let rightBreastMinutes = 0;
  let solidsCount = 0;
  const solidsAmounts: Record<string, number> = {};

  for (const raw of activities) {
    if (!raw || typeof raw !== 'object') continue;

    // Solids: food logs (foodId / foods / foodItems); soft-deleted logs excluded
    if ('foodId' in raw || 'foods' in raw || 'foodItems' in raw) {
      const foodLog = raw as FoodLogActivityLike;
      if (foodLog.deletedAt != null) continue;
      const time = new Date(foodLog.time as string | Date);
      if (time >= startOfDay && time <= endOfDay) {
        solidsCount++;
        // Per-food amounts (#271) when recorded, else the row-level amount
        for (const [unit, total] of Object.entries(foodLogAmountsByUnit(foodLog))) {
          solidsAmounts[unit] = (solidsAmounts[unit] || 0) + total;
        }
      }
      continue;
    }

    const activity = raw as FeedActivityLike;
    if ('amount' in activity && 'type' in activity) {
      const time = new Date(activity.time as string | Date);
      if (time >= startOfDay && time <= endOfDay) {
        if (activity.type === 'BOTTLE') {
          milkFeedCount++;
          const entryUnit = activity.unitAbbr || 'OZ';
          const amount = activity.amount || 0;
          bottleFeedTotal += convertVolume(amount, entryUnit, preferredUnit);
        }
      }
    }
  }

  // Breast feeds: group per-side rows into nursing sessions (issue #198). The
  // grouping window spans midnight, so use the surrounding days' activities
  // and attribute each session (count and minutes) to the day it started.
  const breastRows = ((windowActivities ?? activities) as BreastFeedLike[])
    .filter(a => a && 'type' in a && a.type === 'BREAST');
  for (const session of groupBreastFeedSessions(breastRows)) {
    if (session.time >= startOfDay && session.time <= endOfDay) {
      milkFeedCount++;
      leftBreastMinutes += Math.floor(session.leftDuration / 60);
      rightBreastMinutes += Math.floor(session.rightDuration / 60);
    }
  }

  return { milkFeedCount, bottleFeedTotal, leftBreastMinutes, rightBreastMinutes, solidsCount, solidsAmounts };
}

/**
 * One solids feed as the reports read it (issue #295): a food log — one per
 * meal — or an unconverted legacy SOLIDS feed. Soft-deleted rows are not one.
 */
export interface SolidsEntry {
  time: Date;
  /** Totals keyed by lowercase unit abbreviation (e.g. { g: 45 }). */
  amounts: Record<string, number>;
  /** Each food with its own amount (null when none, or a shared meal amount). */
  foods: { name: string; amount: number | null; unitAbbr: string | null }[];
}

/** The solids feed an activity represents, or null. */
export function toSolidsEntry(activity: unknown): SolidsEntry | null {
  if (!activity || typeof activity !== 'object') return null;
  const a = activity as any;
  if (a.deletedAt != null) return null;
  if (a.type === 'SOLIDS') {
    return {
      time: new Date(a.time),
      amounts: sumAmountsByUnit([a]),
      foods: [{ name: a.food || 'Uncategorized', amount: a.amount ?? null, unitAbbr: a.unitAbbr ?? null }],
    };
  }
  if (!isFoodLogActivity(activity)) return null;
  // Names: the timeline's foodItems (multi-food meals), else the joined food
  const names = new Map<string, string>((a.foodItems ?? []).map((i: any) => [i.foodId, i.name]));
  if (a.food?.id && !names.get(a.food.id)) names.set(a.food.id, a.food.name);
  return {
    time: new Date(a.time),
    amounts: foodLogAmountsByUnit(a),
    foods: resolveFoodItemDetails(a).map(i => ({
      name: names.get(i.foodId) || 'Uncategorized',
      amount: i.amount ?? null,
      unitAbbr: i.unitAbbr ?? null,
    })),
  };
}

/** Solids count, per-unit totals and per-food averages over activities. */
export function aggregateSolids(activities: unknown[]) {
  let count = 0;
  const amounts: Record<string, number> = {};
  const byFood: Record<string, { count: number; totalAmount: number; unit: string }> = {};
  for (const raw of activities) {
    const entry = toSolidsEntry(raw);
    if (!entry) continue;
    count++;
    for (const [unit, total] of Object.entries(entry.amounts)) amounts[unit] = (amounts[unit] || 0) + total;
    for (const food of entry.foods) {
      if (!food.amount) continue;
      const f = (byFood[food.name] ??= { count: 0, totalAmount: 0, unit: food.unitAbbr || 'g' });
      f.count++;
      f.totalAmount += food.amount;
    }
  }
  const avgByFood = Object.entries(byFood)
    .map(([food, d]) => ({ food, avgAmount: d.totalAmount / d.count, unit: d.unit, count: d.count }))
    .sort((a, b) => b.count - a.count);
  return { count, amounts, avgByFood };
}
