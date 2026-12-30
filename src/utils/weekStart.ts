/**
 * Pure helpers for the family's "week starts on" setting, shared by both
 * calendars (the date-picker popup and the monthly calendar page).
 */

export type WeekStartSetting = 'SUNDAY' | 'MONDAY';

export const DEFAULT_WEEK_START: WeekStartSetting = 'SUNDAY';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export function isValidWeekStart(value: unknown): value is WeekStartSetting {
  return value === 'SUNDAY' || value === 'MONDAY';
}

export function resolveWeekStart(value: unknown): WeekStartSetting {
  return isValidWeekStart(value) ? value : DEFAULT_WEEK_START;
}

const startIndex = (weekStart: WeekStartSetting) => (weekStart === 'MONDAY' ? 1 : 0);

/**
 * Number of days between the start of the week and `dayOfWeek`
 * (a `Date.getDay()` value) — i.e. the column a day sits in.
 */
export function leadingDays(dayOfWeek: number, weekStart: WeekStartSetting): number {
  return (dayOfWeek - startIndex(weekStart) + 7) % 7;
}

/** Number of days between `dayOfWeek` and the end of its week. */
export function trailingDays(dayOfWeek: number, weekStart: WeekStartSetting): number {
  return 6 - leadingDays(dayOfWeek, weekStart);
}

/**
 * Bucket key for the week containing `date`: the week's first day as a
 * local-time `YYYY-MM-DD` string.
 */
export function weekStartKey(date: Date, weekStart: WeekStartSetting): string {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() - leadingDays(date.getDay(), weekStart)
  ).toLocaleDateString('en-CA');
}

/** Short day names in column order for the given week start. */
export function orderedDayNames(weekStart: WeekStartSetting): string[] {
  const start = startIndex(weekStart);
  return [...DAY_NAMES.slice(start), ...DAY_NAMES.slice(0, start)];
}
