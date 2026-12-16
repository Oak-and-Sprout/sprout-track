import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  return {
    prisma: {
      apiKey: {
        findUnique: vi.fn(),
        update: vi.fn(),
      },
      baby: {
        findFirst: vi.fn(),
      },
      medicine: {
        findMany: vi.fn(),
      },
      sleepLog: {
        findMany: vi.fn(),
      },
      settings: {
        findFirst: vi.fn(),
      },
      playLog: {
        findMany: vi.fn(),
      },
      unit: {
        findMany: vi.fn(),
      },
      food: {
        findMany: vi.fn(),
      },
    },
  };
});

vi.mock('../app/api/db', () => ({
  default: mocks.prisma,
}));

import { GET } from '../app/api/hooks/v1/babies/[babyId]/reference/route';

const routeContext = {
  params: Promise.resolve({ babyId: 'baby-1' }),
};

function getRequest(query = '') {
  return new Request(`http://localhost/api/hooks/v1/babies/baby-1/reference${query}`, {
    method: 'GET',
    headers: { authorization: 'Bearer st_live_test' },
  });
}

async function json(response: Response) {
  return response.json() as Promise<Record<string, any>>;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.prisma.apiKey.findUnique.mockResolvedValue({
    id: `key-${crypto.randomUUID()}`,
    familyId: 'family-1',
    babyId: null,
    scopes: JSON.stringify(['read', 'write']),
    revoked: false,
    expiresAt: null,
  });
  mocks.prisma.apiKey.update.mockResolvedValue({});
  mocks.prisma.baby.findFirst.mockResolvedValue({ id: 'baby-1', familyId: 'family-1' });
  mocks.prisma.medicine.findMany.mockResolvedValue([]);
  mocks.prisma.sleepLog.findMany.mockResolvedValue([]);
  mocks.prisma.settings.findFirst.mockResolvedValue(null);
  mocks.prisma.playLog.findMany.mockResolvedValue([]);
  mocks.prisma.unit.findMany.mockResolvedValue([
    { unitAbbr: 'ML', unitName: 'Milliliters' },
    { unitAbbr: 'OZ', unitName: 'Ounces' },
  ]);
  mocks.prisma.food.findMany.mockResolvedValue([]);
});

describe('hooks reference route', () => {
  describe('new reference types', () => {
    it('returns the canonical diaper conditions', async () => {
      const response = await GET(getRequest('?type=diaper-conditions') as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(200);
      expect(payload.data.diaperConditions).toEqual(['NORMAL', 'LOOSE', 'FIRM', 'OTHER']);
    });

    it('returns the canonical diaper colors', async () => {
      const response = await GET(getRequest('?type=diaper-colors') as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(200);
      expect(payload.data.diaperColors).toEqual(['YELLOW', 'BROWN', 'GREEN', 'BLACK', 'RED', 'OTHER']);
    });

    it('returns the canonical sleep qualities', async () => {
      const response = await GET(getRequest('?type=sleep-qualities') as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(200);
      expect(payload.data.sleepQualities).toEqual(['POOR', 'FAIR', 'GOOD', 'EXCELLENT']);
    });

    it('returns the canonical bath types', async () => {
      const response = await GET(getRequest('?type=bath-types') as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(200);
      expect(payload.data.bathTypes).toEqual(['Full Bath', 'Sponge Bath', 'Wipe Down']);
    });

    it('returns units from the Unit table', async () => {
      const response = await GET(getRequest('?type=units') as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(200);
      expect(payload.data.units).toEqual([
        { unitAbbr: 'ML', unitName: 'Milliliters' },
        { unitAbbr: 'OZ', unitName: 'Ounces' },
      ]);
    });

    it('returns the potty outcomes and contents', async () => {
      const response = await GET(getRequest('?type=potty-outcomes') as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(200);
      expect(payload.data.pottyOutcomes).toEqual(['SUCCESS', 'ACCIDENT', 'ATTEMPT']);
      const whatResponse = await GET(getRequest('?type=potty-what') as any, routeContext);
      expect((await json(whatResponse)).data.pottyWhat).toEqual(['WET', 'DIRTY', 'BOTH']);
    });

    it('includes all new types in an unfiltered request', async () => {
      const response = await GET(getRequest() as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(200);
      expect(payload.data).toHaveProperty('diaperConditions');
      expect(payload.data).toHaveProperty('diaperColors');
      expect(payload.data).toHaveProperty('sleepQualities');
      expect(payload.data).toHaveProperty('bathTypes');
      expect(payload.data).toHaveProperty('units');
      expect(payload.data).toHaveProperty('foods');
      expect(payload.data).toHaveProperty('foodEnjoyments');
    });
  });

  describe('food reference types (#284)', () => {
    it("lists the family's non-deleted food catalog, scoped by the API key's family", async () => {
      mocks.prisma.food.findMany.mockResolvedValue([{ id: 'food-1', name: 'Banana', commonAllergen: false, notes: null }]);

      const response = await GET(getRequest('?type=foods') as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(200);
      expect(payload.data).toEqual({ foods: [{ id: 'food-1', name: 'Banana', commonAllergen: false, notes: null }] });
      expect(mocks.prisma.food.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: { familyId: 'family-1', deletedAt: null },
        orderBy: { name: 'asc' },
      }));
    });

    it('returns the enjoyment values accepted by POST type food', async () => {
      const response = await GET(getRequest('?type=food-enjoyments') as any, routeContext);
      const payload = await json(response);

      expect(payload.data).toEqual({ foodEnjoyments: ['HATED', 'DISLIKED', 'NEUTRAL', 'LIKED', 'LOVED'] });
    });
  });

  describe('medicine reference types (#298)', () => {
    it('includes doseMinTime so clients can tell when the next dose is allowed', async () => {
      const tylenol = { id: 'med-1', name: 'Infant Tylenol', typicalDoseSize: 1.25, unitAbbr: 'ML', doseMinTime: '00:04:00', isSupplement: false };
      mocks.prisma.medicine.findMany.mockResolvedValue([tylenol]);

      const response = await GET(getRequest('?type=medicines') as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(200);
      expect(payload.data).toEqual({ medicines: [tylenol] });
      expect(mocks.prisma.medicine.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: { familyId: 'family-1', deletedAt: null, active: true, isSupplement: false },
        select: expect.objectContaining({ doseMinTime: true }),
      }));
    });

    it('normalizes stored doseMinTime shapes to the documented DD:HH:MM or null', async () => {
      const row = { name: 'x', typicalDoseSize: 1, unitAbbr: 'ML', isSupplement: false };
      mocks.prisma.medicine.findMany.mockResolvedValue([
        { ...row, id: 'med-1', doseMinTime: '' },
        { ...row, id: 'med-2', doseMinTime: '06:00' },
        { ...row, id: 'med-3', doseMinTime: null },
      ]);

      const response = await GET(getRequest('?type=medicines') as any, routeContext);
      const payload = await json(response);

      expect(payload.data.medicines).toEqual([
        { ...row, id: 'med-1', doseMinTime: null },
        { ...row, id: 'med-2', doseMinTime: '00:06:00' },
        { ...row, id: 'med-3', doseMinTime: null },
      ]);
    });

    it('selects doseMinTime for supplements too', async () => {
      await GET(getRequest('?type=supplements') as any, routeContext);

      expect(mocks.prisma.medicine.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ isSupplement: true }),
        select: expect.objectContaining({ doseMinTime: true }),
      }));
    });
  });

  describe('sleep-locations dedup', () => {
    it('collapses a legacy underscore token onto its display-cased default (item 5)', async () => {
      mocks.prisma.sleepLog.findMany.mockResolvedValue([{ location: 'CAR_SEAT' }]);

      const response = await GET(getRequest('?type=sleep-locations') as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(200);
      expect(payload.data.sleepLocations).toContain('Car Seat');
      expect(payload.data.sleepLocations).not.toContain('CAR_SEAT');
      expect(payload.data.sleepLocations.filter((l: string) => l.toLowerCase().replace(/[\s_]+/g, '') === 'carseat')).toHaveLength(1);
    });

    it('prefers a later display-cased custom location over an earlier underscore/caps variant', async () => {
      mocks.prisma.sleepLog.findMany.mockResolvedValue([{ location: 'GRANDMAS_HOUSE' }, { location: 'Grandmas House' }]);

      const response = await GET(getRequest('?type=sleep-locations') as any, routeContext);
      const payload = await json(response);

      expect(payload.data.sleepLocations).toContain('Grandmas House');
      expect(payload.data.sleepLocations).not.toContain('GRANDMAS_HOUSE');
    });

    it('still deduplicates pure case variants as before', async () => {
      mocks.prisma.sleepLog.findMany.mockResolvedValue([{ location: 'crib' }]);

      const response = await GET(getRequest('?type=sleep-locations') as any, routeContext);
      const payload = await json(response);

      expect(payload.data.sleepLocations.filter((l: string) => l.toLowerCase() === 'crib')).toHaveLength(1);
      expect(payload.data.sleepLocations).toContain('Crib');
    });

    it('keeps unrelated custom locations untouched', async () => {
      mocks.prisma.sleepLog.findMany.mockResolvedValue([{ location: 'Grandparents House' }]);

      const response = await GET(getRequest('?type=sleep-locations') as any, routeContext);
      const payload = await json(response);

      expect(payload.data.sleepLocations).toContain('Grandparents House');
    });
  });

  it('rejects an unknown reference type', async () => {
    const response = await GET(getRequest('?type=bogus-type') as any, routeContext);
    const payload = await json(response);

    expect(response.status).toBe(400);
    expect(payload.error.code).toBe('INVALID_REF_TYPE');
  });

  describe('sleep-locations ordering', () => {
    it('returns defaults in canonical order when no order is saved', async () => {
      const response = await GET(getRequest('?type=sleep-locations') as any, routeContext);
      const body = await json(response);
      expect(body.data.sleepLocations.slice(0, 3)).toEqual(['Bassinet', 'Stroller', 'Crib']);
    });

    it("applies the family's saved order", async () => {
      mocks.prisma.settings.findFirst.mockResolvedValue({
        id: 'settings-1',
        sleepLocationSettings: JSON.stringify({
          hiddenLocations: [],
          customLocations: [],
          locationOrder: ['Crib', 'Other', 'Bassinet'],
        }),
      });
      const response = await GET(getRequest('?type=sleep-locations') as any, routeContext);
      const body = await json(response);
      const locations = body.data.sleepLocations;
      expect(locations.slice(0, 3)).toEqual(['Crib', 'Other', 'Bassinet']);
      // Everything else still present, none dropped.
      expect(locations).toHaveLength(7);
    });

    it('orders a custom location ahead of the defaults when saved that way', async () => {
      mocks.prisma.sleepLog.findMany.mockResolvedValue([{ location: 'Grandma' }]);
      mocks.prisma.settings.findFirst.mockResolvedValue({
        id: 'settings-1',
        sleepLocationSettings: JSON.stringify({
          hiddenLocations: [],
          customLocations: [],
          locationOrder: ['Grandma'],
        }),
      });
      const response = await GET(getRequest('?type=sleep-locations') as any, routeContext);
      const body = await json(response);
      expect(body.data.sleepLocations[0]).toBe('Grandma');
    });

    it('does not resurrect a deduplicated legacy token via the saved order', async () => {
      mocks.prisma.sleepLog.findMany.mockResolvedValue([{ location: 'CAR_SEAT' }]);
      mocks.prisma.settings.findFirst.mockResolvedValue({
        id: 'settings-1',
        sleepLocationSettings: JSON.stringify({
          hiddenLocations: [],
          customLocations: [],
          locationOrder: ['CAR_SEAT', 'Crib'],
        }),
      });
      const response = await GET(getRequest('?type=sleep-locations') as any, routeContext);
      const body = await json(response);
      const locations = body.data.sleepLocations;
      expect(locations).not.toContain('CAR_SEAT');
      expect(locations).toContain('Car Seat');
    });
  });
});
