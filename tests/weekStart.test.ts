import { describe, it, expect } from 'vitest';
import {
  DEFAULT_WEEK_START,
  isValidWeekStart,
  resolveWeekStart,
  leadingDays,
  trailingDays,
  orderedDayNames,
} from '@/src/utils/weekStart';

describe('isValidWeekStart', () => {
  it('accepts the two supported values', () => {
    expect(isValidWeekStart('SUNDAY')).toBe(true);
    expect(isValidWeekStart('MONDAY')).toBe(true);
  });

  it('rejects anything else', () => {
    for (const value of ['sunday', 'Monday', 'SATURDAY', '', ' MONDAY', 1, null, undefined, {}]) {
      expect(isValidWeekStart(value)).toBe(false);
    }
  });
});

describe('resolveWeekStart', () => {
  it('passes valid values through', () => {
    expect(resolveWeekStart('MONDAY')).toBe('MONDAY');
    expect(resolveWeekStart('SUNDAY')).toBe('SUNDAY');
  });

  it('falls back to Sunday, the pre-existing behavior', () => {
    expect(DEFAULT_WEEK_START).toBe('SUNDAY');
    expect(resolveWeekStart(undefined)).toBe('SUNDAY');
    expect(resolveWeekStart(null)).toBe('SUNDAY');
    expect(resolveWeekStart('garbage')).toBe('SUNDAY');
  });
});

describe('leadingDays', () => {
  it('equals getDay() when the week starts on Sunday', () => {
    for (let day = 0; day < 7; day++) {
      expect(leadingDays(day, 'SUNDAY')).toBe(day);
    }
  });

  it('shifts by one when the week starts on Monday', () => {
    expect(leadingDays(1, 'MONDAY')).toBe(0); // Monday is the first column
    expect(leadingDays(2, 'MONDAY')).toBe(1);
    expect(leadingDays(6, 'MONDAY')).toBe(5);
  });

  it('puts Sunday in the last column when the week starts on Monday', () => {
    expect(leadingDays(0, 'MONDAY')).toBe(6);
  });
});

describe('trailingDays', () => {
  it('counts the days left in the week', () => {
    expect(trailingDays(6, 'SUNDAY')).toBe(0); // Saturday ends a Sunday week
    expect(trailingDays(0, 'SUNDAY')).toBe(6);
    expect(trailingDays(0, 'MONDAY')).toBe(0); // Sunday ends a Monday week
    expect(trailingDays(1, 'MONDAY')).toBe(6);
  });

  it('always completes a 7-day row with leadingDays', () => {
    for (const weekStart of ['SUNDAY', 'MONDAY'] as const) {
      for (let day = 0; day < 7; day++) {
        expect(leadingDays(day, weekStart) + trailingDays(day, weekStart)).toBe(6);
      }
    }
  });
});

describe('orderedDayNames', () => {
  it('starts on Sunday by default order', () => {
    expect(orderedDayNames('SUNDAY')).toEqual(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
  });

  it('rotates so Monday is first and Sunday last', () => {
    expect(orderedDayNames('MONDAY')).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
  });
});

describe('month grid layout', () => {
  // The same arithmetic both calendars use to lay out a month.
  const grid = (year: number, month: number, weekStart: 'SUNDAY' | 'MONDAY') => {
    const lead = leadingDays(new Date(year, month, 1).getDay(), weekStart);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const trail = trailingDays(new Date(year, month, daysInMonth).getDay(), weekStart);
    return { lead, trail, total: lead + daysInMonth + trail };
  };

  it('lays out a month starting on Sunday (November 2026)', () => {
    expect(grid(2026, 10, 'SUNDAY')).toEqual({ lead: 0, trail: 5, total: 35 });
    expect(grid(2026, 10, 'MONDAY')).toEqual({ lead: 6, trail: 6, total: 42 });
  });

  it('lays out a month starting on Monday (June 2026)', () => {
    expect(grid(2026, 5, 'SUNDAY')).toEqual({ lead: 1, trail: 4, total: 35 });
    expect(grid(2026, 5, 'MONDAY')).toEqual({ lead: 0, trail: 5, total: 35 });
  });

  it('always fills whole weeks', () => {
    for (const weekStart of ['SUNDAY', 'MONDAY'] as const) {
      for (let month = 0; month < 24; month++) {
        expect(grid(2026, month, weekStart).total % 7).toBe(0);
      }
    }
  });
});
