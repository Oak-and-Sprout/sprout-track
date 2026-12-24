import { describe, expect, it } from 'vitest';
import {
  MAX_DRINK_TYPE_LENGTH, customDrinkTypes, drinkTypeLabel, isDrinkActivity, normalizeDrinkType, parseDrinkFields, roundVolume, sumDrinks,
} from '@/src/utils/drinkLog';
import { getActivityVariant } from '@/src/components/ui/activity-tile/activity-tile-utils';
import { getActivityEndpoint } from '@/src/components/Timeline/utils';
import { matchesActivitySearch } from '@/src/utils/activitySearch';
import { mergeMissingActivityTiles } from '@/src/utils/activityTileOrder';

const drink = { id: 'd1', babyId: 'b', time: '2026-12-01T10:00:00Z', drinkType: 'Water', drinkAmount: 60, unitAbbr: 'ML', notes: 'from a cup' };
const bottle = { id: 'f1', babyId: 'b', time: '2026-12-01T10:00:00Z', type: 'BOTTLE', amount: 60, unitAbbr: 'ML', bottleType: 'Formula' };
const german = (key: string) => (key === 'Water' ? 'Wasser' : key);

describe('parseDrinkFields', () => {
  it('reads a new drink, trimming and canonicalising its fields', () => {
    expect(parseDrinkFields({ drinkType: ' water ', drinkAmount: '60', unitAbbr: 'ml', notes: ' warm ' }, 'OZ')).toEqual({
      ok: true, data: { drinkType: 'Water', drinkAmount: 60, unitAbbr: 'ML', notes: 'warm' },
    });
  });

  it('falls back to the default unit, and stores none without an amount', () => {
    expect(parseDrinkFields({ drinkType: 'Tea', drinkAmount: 2 }, 'OZ')).toMatchObject({ data: { drinkAmount: 2, unitAbbr: 'OZ' } });
    expect(parseDrinkFields({ drinkType: 'Tea', unitAbbr: 'ML' }, 'OZ')).toMatchObject({ data: { drinkAmount: null, unitAbbr: null } });
  });

  it.each([
    [{}, 'drinkType'],
    [{ drinkType: '   ' }, 'drinkType'],
    [{ drinkType: 'x'.repeat(MAX_DRINK_TYPE_LENGTH + 1) }, 'drinkType'],
    [{ drinkType: 'Tea', drinkAmount: 0 }, 'drinkAmount'],
    [{ drinkType: 'Tea', drinkAmount: '' }, 'drinkAmount'],
    [{ drinkType: 'Tea', drinkAmount: 'lots' }, 'drinkAmount'],
    [{ drinkType: 'Tea', drinkAmount: true }, 'drinkAmount'],
    [{ drinkType: 'Tea', drinkAmount: 1, unitAbbr: 'TBSP' }, 'unitAbbr'],
    [{ drinkType: 'Tea', notes: 1 }, 'notes'],
  ])('rejects %j', (body, field) => {
    expect(parseDrinkFields(body, 'OZ')).toMatchObject({ ok: false, field });
  });

  it('updates only the given fields of an existing drink', () => {
    const existing = { drinkAmount: 60, unitAbbr: 'ML' };
    expect(parseDrinkFields({}, 'OZ', existing)).toEqual({ ok: true, data: {} });
    expect(parseDrinkFields({ drinkAmount: 90 }, 'OZ', existing)).toEqual({ ok: true, data: { drinkAmount: 90, unitAbbr: 'ML' } });
    expect(parseDrinkFields({ unitAbbr: 'OZ' }, 'OZ', existing)).toEqual({ ok: true, data: { unitAbbr: 'OZ' } });
    expect(parseDrinkFields({ drinkAmount: null }, 'OZ', existing)).toEqual({ ok: true, data: { drinkAmount: null, unitAbbr: null } });
    expect(parseDrinkFields({ unitAbbr: 'OZ' }, 'OZ', { drinkAmount: null, unitAbbr: null })).toMatchObject({ ok: false, field: 'unitAbbr' });
  });
});

describe('drink names', () => {
  it('keeps custom names as typed and translates only the built-ins', () => {
    expect(normalizeDrinkType(' Oat milk ')).toBe('Oat milk');
    expect(drinkTypeLabel('Water', german)).toBe('Wasser');
    expect(drinkTypeLabel('Notes', () => 'translated')).toBe('Notes');
  });

  it('offers each custom name once, without the built-ins', () => {
    expect(customDrinkTypes(['Broth', 'broth', 'TEA', ' ', 'Smoothie'])).toEqual(['Broth', 'Smoothie']);
  });
});

describe('sumDrinks', () => {
  it('converts units and counts drinks without an amount', () => {
    const totals = sumDrinks([
      { drinkType: 'Water', drinkAmount: 60, unitAbbr: 'ML' },
      { drinkType: 'water', drinkAmount: 2, unitAbbr: 'OZ' },
      { drinkType: 'Broth', drinkAmount: null, unitAbbr: null },
    ], 'ML');
    expect(totals.count).toBe(3);
    expect(roundVolume(totals.amount, 'ML')).toBe(119);
    expect(totals.byType.map(({ drinkType, count }) => [drinkType, count])).toEqual([['Water', 2], ['Broth', 1]]);
  });

  it('is empty without drinks, and rounds by unit', () => {
    expect(sumDrinks([], 'OZ')).toEqual({ count: 0, amount: 0, byType: [] });
    expect(roundVolume(2.04, 'OZ')).toBe(2);
    expect(roundVolume(2.06, 'oz')).toBe(2.1);
  });
});

describe('drinks among the other activities', () => {
  it('are recognised as drinks, not feeds', () => {
    expect(isDrinkActivity(drink)).toBe(true);
    expect(isDrinkActivity(bottle)).toBe(false);
    expect(getActivityVariant(drink as any)).toBe('drink');
    expect(getActivityVariant(bottle as any)).toBe('feed');
    expect(getActivityEndpoint(drink as any)).toBe('drink-log');
  });

  it('are found by stored and localized name, amount and notes', () => {
    const matches = (query: string) => matchesActivitySearch(drink as any, query, null, german);
    expect(['wasser', 'water', '60', 'cup'].every(matches)).toBe(true);
    expect(matches('juice')).toBe(false);
  });

  it('get a visible tile right after food in an already saved tile order', () => {
    const { order, visible } = mergeMissingActivityTiles({ order: ['sleep', 'feed', 'diaper', 'food', 'note'], visible: ['sleep'] });
    expect(order.slice(0, 6)).toEqual(['sleep', 'feed', 'diaper', 'food', 'drink', 'note']);
    expect(visible).toContain('drink');
  });

  it('keep the place the user gave their tile', () => {
    const order = [...mergeMissingActivityTiles({ order: [] }).order].filter((tile) => tile !== 'drink').concat('drink');
    expect(mergeMissingActivityTiles({ order, visible: ['sleep'] })).toEqual({ order, visible: ['sleep'] });
  });
});
