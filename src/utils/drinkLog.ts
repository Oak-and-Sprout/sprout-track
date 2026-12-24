import { normalizeBottleUnit } from './defaultBottleUnit';
import { convertVolume } from './unit-conversion';

/** Drink log (#332): water, tea, juice and other drinks that aren't milk feeds. */
export const DRINK_TYPES = ['Water', 'Tea', 'Juice'] as const;
export const DRINK_UNITS = ['OZ', 'ML'] as const;
export const MAX_DRINK_TYPE_LENGTH = 50;

export interface DrinkFields {
  drinkType?: string;
  drinkAmount?: number | null;
  unitAbbr?: string | null;
  notes?: string | null;
}

type StoredDrink = { drinkAmount: number | null; unitAbbr: string | null };

type ParseResult =
  | { ok: true; data: DrinkFields }
  | { ok: false; field: keyof DrinkFields; error: string };

/**
 * Timeline rows carry no type tag; 'drinkType' is the column only DrinkLog has.
 * DrinkLog has no 'amount' or 'type', so it never passes for a feed.
 */
export const isDrinkActivity = <T extends object>(activity: T): activity is Extract<T, { drinkType: string }> =>
  'drinkType' in activity;

/** Built-in drinks get their canonical casing; any other name is the family's own. */
export const normalizeDrinkType = (value: string): string => {
  const name = value.trim();
  return DRINK_TYPES.find((type) => type.toLowerCase() === name.toLowerCase()) ?? name;
};

/** Built-in drinks are translated, the family's own names are shown as typed. */
export const drinkTypeLabel = (drinkType: string, t: (key: string) => string): string =>
  (DRINK_TYPES as readonly string[]).includes(drinkType) ? t(drinkType) : drinkType;

/** The family's own drink names, without the built-ins and case variants. */
export function customDrinkTypes(names: string[]): string[] {
  const seen = new Set<string>(DRINK_TYPES.map((type) => type.toLowerCase()));
  return names.filter((name) => {
    const key = name.trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Reads the drink fields of a request, keeping only what a caller may set.
 * Without `existing` it is a new entry and drinkType is required; with it, any
 * subset. A unit is only stored with an amount: an amount without a unit keeps
 * the stored one or falls back to `defaultUnit`, clearing the amount clears it.
 */
export function parseDrinkFields(body: Record<string, unknown>, defaultUnit: string, existing?: StoredDrink): ParseResult {
  const { drinkType, drinkAmount, unitAbbr, notes } = body;
  const data: DrinkFields = {};

  if (drinkType !== undefined || !existing) {
    if (typeof drinkType !== 'string' || !drinkType.trim()) return { ok: false, field: 'drinkType', error: 'drinkType is required' };
    data.drinkType = normalizeDrinkType(drinkType);
    if (data.drinkType.length > MAX_DRINK_TYPE_LENGTH) {
      return { ok: false, field: 'drinkType', error: `drinkType must be at most ${MAX_DRINK_TYPE_LENGTH} characters` };
    }
  }

  const unit = normalizeBottleUnit(unitAbbr);
  if (unitAbbr !== undefined && unitAbbr !== null && !unit) {
    return { ok: false, field: 'unitAbbr', error: `unitAbbr must be one of: ${DRINK_UNITS.join(', ')}` };
  }

  if (drinkAmount !== undefined && drinkAmount !== null) {
    const amount = typeof drinkAmount === 'string' && drinkAmount.trim() ? Number(drinkAmount) : drinkAmount;
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
      return { ok: false, field: 'drinkAmount', error: 'amount must be a positive number' };
    }
    data.drinkAmount = amount;
    data.unitAbbr = unit ?? existing?.unitAbbr ?? defaultUnit;
  } else if (drinkAmount === null || !existing) {
    data.drinkAmount = null;
    data.unitAbbr = null;
  } else if (unit) {
    if (existing.drinkAmount === null) return { ok: false, field: 'unitAbbr', error: 'unitAbbr needs an amount' };
    data.unitAbbr = unit;
  }

  if (notes !== undefined) {
    if (notes !== null && typeof notes !== 'string') return { ok: false, field: 'notes', error: 'notes must be a string' };
    data.notes = notes?.trim() || null;
  }

  return { ok: true, data };
}

/** OZ to one decimal, ML to whole numbers. */
export const roundVolume = (amount: number, unit: string): number =>
  unit.toUpperCase() === 'ML' ? Math.round(amount) : Math.round(amount * 10) / 10;

export interface DrinkTotals {
  count: number;
  /** Total volume in the requested unit; entries without an amount only count. */
  amount: number;
  byType: { drinkType: string; count: number; amount: number }[];
}

/** Adds up drinks in one unit, most logged drink first. */
export function sumDrinks(drinks: ({ drinkType: string } & StoredDrink)[], unit: string): DrinkTotals {
  const byType = new Map<string, DrinkTotals['byType'][number]>();
  let total = 0;
  for (const { drinkType, drinkAmount, unitAbbr } of drinks) {
    const amount = drinkAmount ? convertVolume(drinkAmount, unitAbbr || unit, unit) : 0;
    const key = drinkType.toLowerCase();
    const entry = byType.get(key) ?? { drinkType, count: 0, amount: 0 };
    entry.count += 1;
    entry.amount += amount;
    byType.set(key, entry);
    total += amount;
  }
  return {
    count: drinks.length,
    amount: total,
    byType: Array.from(byType.values()).sort((a, b) => b.count - a.count || b.amount - a.amount),
  };
}
