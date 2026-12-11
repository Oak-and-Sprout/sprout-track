/**
 * Pure aggregation of a day's feed activities for the daily-stats tiles
 * (issue #207): bottle + breast feeds are counted together as "milk" feeds,
 * solids are counted separately so each can render its own tile. Solids come
 * from FOOD LOG activities (the food tracker is the single source of truth
 * now that legacy SOLIDS feeds are converted at startup).
 */

import { convertVolume } from './unit-conversion';
import { groupBreastFeedSessions, BreastFeedLike, breastSessionIds, isLinkedBottleTopUp } from './feedSessionUtils';
import { foodLogAmountsByUnit } from './foodLogUtils';

/** Minimal shape of a feed activity needed for daily-stats aggregation. */
export interface FeedActivityLike {
  type?: string;
  time?: string | Date;
  amount?: number | null;
  unitAbbr?: string | null;
  sessionId?: string | null;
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

  // Bottle top-ups linked to a nursing session count with that session (#261).
  // Use the window so a session that started before midnight still links.
  const linkedIds = breastSessionIds((windowActivities ?? activities) as BreastFeedLike[]);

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
          if (!isLinkedBottleTopUp(activity, linkedIds)) milkFeedCount++;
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
