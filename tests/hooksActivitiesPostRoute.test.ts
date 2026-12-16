import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const delegate = () => ({
    findFirst: vi.fn(),
    findMany: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  });

  return {
    prisma: {
      apiKey: {
        findUnique: vi.fn(),
        update: vi.fn(),
      },
      baby: {
        findFirst: vi.fn(),
      },
      caretaker: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
      },
      medicine: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
      },
      unit: {
        findMany: vi.fn(),
      },
      activeBreastFeed: {
        findUnique: vi.fn(),
      },
      food: {
        findMany: vi.fn(),
        create: vi.fn(),
      },
      settings: {
        findFirst: vi.fn(),
      },
      foodLog: delegate(),
      sleepLog: delegate(),
      feedLog: delegate(),
      diaperLog: delegate(),
      note: delegate(),
      pumpLog: delegate(),
      playLog: delegate(),
      bathLog: delegate(),
      measurement: delegate(),
      medicineLog: delegate(),
      pottyLog: delegate(),
    },
  };
});

vi.mock('../app/api/db', () => ({
  default: mocks.prisma,
}));

vi.mock('@/src/lib/notifications/activityHook', () => ({
  notifyActivityCreated: vi.fn(() => Promise.resolve()),
  resetTimerNotificationState: vi.fn(() => Promise.resolve()),
}));

import { GET, POST } from '../app/api/hooks/v1/babies/[babyId]/activities/route';

const routeContext = {
  params: Promise.resolve({ babyId: 'baby-1' }),
};

function postRequest(body: unknown) {
  return new Request('http://localhost/api/hooks/v1/babies/baby-1/activities', {
    method: 'POST',
    headers: {
      authorization: 'Bearer st_live_test',
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

function getRequest(query = '') {
  return new Request(`http://localhost/api/hooks/v1/babies/baby-1/activities${query}`, {
    method: 'GET',
    headers: { authorization: 'Bearer st_live_test' },
  });
}

async function json(response: Response) {
  return response.json() as Promise<Record<string, any>>;
}

function resetDelegates() {
  for (const delegate of [
    mocks.prisma.sleepLog,
    mocks.prisma.feedLog,
    mocks.prisma.diaperLog,
    mocks.prisma.note,
    mocks.prisma.pumpLog,
    mocks.prisma.playLog,
    mocks.prisma.bathLog,
    mocks.prisma.measurement,
    mocks.prisma.medicineLog,
    mocks.prisma.foodLog,
    mocks.prisma.pottyLog,
  ]) {
    delegate.findFirst.mockReset();
    delegate.findMany.mockReset();
    delegate.findUnique.mockReset();
    delegate.create.mockReset();
    delegate.update.mockReset();
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  resetDelegates();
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
  mocks.prisma.caretaker.findFirst.mockResolvedValue(null);
  mocks.prisma.caretaker.findMany.mockResolvedValue([]);
  mocks.prisma.medicine.findFirst.mockResolvedValue({ id: 'medicine-1', name: 'Vitamin D', unitAbbr: 'ML' });
  mocks.prisma.medicine.findMany.mockResolvedValue([{ name: 'Vitamin D' }]);
  mocks.prisma.unit.findMany.mockResolvedValue([
    { unitAbbr: 'OZ' }, { unitAbbr: 'ML' }, { unitAbbr: 'LB' }, { unitAbbr: 'KG' }, { unitAbbr: 'G' }, { unitAbbr: 'TBSP' },
  ]);
  mocks.prisma.food.findMany.mockReset();
  mocks.prisma.food.create.mockReset();
  mocks.prisma.food.findMany.mockResolvedValue([]);
  mocks.prisma.settings.findFirst.mockResolvedValue({ defaultSolidsUnit: 'G' });
});

describe('hooks activities POST route', () => {
  describe('happy paths (documented payloads must keep working)', () => {
    it('creates a feed activity', async () => {
      mocks.prisma.feedLog.create.mockResolvedValue({ id: 'feed-1', time: new Date('2026-07-20T10:00:00Z'), amount: 4 });

      const response = await POST(postRequest({ type: 'feed', feedType: 'formula', amount: 4, unitAbbr: 'OZ' }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(200);
      expect(payload.success).toBe(true);
      expect(mocks.prisma.feedLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ type: 'BOTTLE', bottleType: 'Formula', amount: 4, unitAbbr: 'OZ' }),
      }));
    });

    it('creates a diaper activity', async () => {
      mocks.prisma.diaperLog.create.mockResolvedValue({ id: 'diaper-1', time: new Date('2026-07-20T10:00:00Z'), blowout: false, creamApplied: false });

      const response = await POST(postRequest({ type: 'diaper', diaperType: 'WET' }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(200);
      expect(payload.success).toBe(true);
    });

    it('accepts a DRY diaper change', async () => {
      mocks.prisma.diaperLog.create.mockResolvedValue({ id: 'diaper-dry-1', time: new Date('2026-07-20T10:00:00Z'), blowout: false, creamApplied: false });

      const response = await POST(postRequest({ type: 'diaper', diaperType: 'DRY' }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(200);
      expect(payload.success).toBe(true);
      expect(mocks.prisma.diaperLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ type: 'DRY' }),
      }));
    });

    it('still rejects an unknown diaper type', async () => {
      const response = await POST(postRequest({ type: 'diaper', diaperType: 'SOGGY' }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(400);
      expect(payload.error.code).toBe('INVALID_DIAPER_TYPE');
      expect(mocks.prisma.diaperLog.create).not.toHaveBeenCalled();
    });

    it('starts a sleep session', async () => {
      mocks.prisma.sleepLog.create.mockResolvedValue({ id: 'sleep-1', startTime: new Date('2026-07-20T10:00:00Z') });

      const response = await POST(postRequest({ type: 'sleep', sleepType: 'NAP', action: 'start', location: 'Crib' }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(200);
      expect(payload.success).toBe(true);
    });

    it('creates a note', async () => {
      mocks.prisma.note.create.mockResolvedValue({ id: 'note-1', time: new Date('2026-07-20T10:00:00Z') });

      const response = await POST(postRequest({ type: 'note', content: 'First smile today!', category: 'milestone' }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(200);
      expect(payload.success).toBe(true);
    });

    it('starts a pump session', async () => {
      mocks.prisma.pumpLog.create.mockResolvedValue({ id: 'pump-1', startTime: new Date('2026-07-20T10:00:00Z') });

      const response = await POST(postRequest({ type: 'pump', action: 'start' }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(200);
      expect(payload.success).toBe(true);
    });

    it('creates a bath activity', async () => {
      mocks.prisma.bathLog.create.mockResolvedValue({ id: 'bath-1', time: new Date('2026-07-20T10:00:00Z'), soapUsed: true, shampooUsed: false });

      const response = await POST(postRequest({ type: 'bath', bathType: 'Sponge Bath', soapUsed: true, shampooUsed: false, notes: 'Quick sponge bath' }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(200);
      expect(payload.success).toBe(true);
    });

    it('creates a measurement', async () => {
      mocks.prisma.measurement.create.mockResolvedValue({ id: 'measurement-1', date: new Date('2026-07-20T10:00:00Z'), value: 18.5, unit: 'LB' });

      const response = await POST(postRequest({ type: 'measurement', measurementType: 'WEIGHT', value: 18.5, unit: 'LB' }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(200);
      expect(payload.success).toBe(true);
    });

    it('creates a medicine dose', async () => {
      mocks.prisma.medicineLog.create.mockResolvedValue({ id: 'dose-1', time: new Date('2026-07-20T10:00:00Z'), doseAmount: 1.25, unitAbbr: 'ML', notes: null });

      const response = await POST(postRequest({ type: 'medicine', medicineName: 'Infant Tylenol', amount: 1.25, unitAbbr: 'ML' }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(200);
      expect(payload.success).toBe(true);
    });

    it('creates a supplement dose', async () => {
      mocks.prisma.medicine.findFirst.mockResolvedValue({ id: 'supp-1', name: 'Vitamin D Drops', unitAbbr: 'ML' });
      mocks.prisma.medicineLog.create.mockResolvedValue({ id: 'dose-2', time: new Date('2026-07-20T10:00:00Z'), doseAmount: 1, unitAbbr: 'ML', notes: null });

      const response = await POST(postRequest({ type: 'supplement', supplementName: 'Vitamin D Drops', amount: 1, unitAbbr: 'ML' }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(200);
      expect(payload.success).toBe(true);
    });

    it('creates a play activity', async () => {
      mocks.prisma.playLog.create.mockResolvedValue({ id: 'play-1', startTime: new Date('2026-07-20T10:00:00Z') });

      const response = await POST(postRequest({ type: 'play', playType: 'TUMMY_TIME', duration: 15, notes: 'Really enjoyed it today' }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(200);
      expect(payload.success).toBe(true);
    });
  });

  describe('1. unknown-field rejection', () => {
    it('rejects amount on a pump log — the field the pump handler never consumed', async () => {
      const response = await POST(postRequest({ type: 'pump', action: 'log', duration: 1, amount: 5, unitAbbr: 'OZ' }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(400);
      expect(payload.error.code).toBe('INVALID_FIELD');
      expect(payload.error.message).toContain('amount');
      expect(mocks.prisma.pumpLog.create).not.toHaveBeenCalled();
    });

    it('rejects the guessed-but-wrong diaper cream field names', async () => {
      const response = await POST(postRequest({
        type: 'diaper', diaperType: 'BOTH', diaperCream: true, diaperCreamApplied: true, cream: true,
      }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(400);
      expect(payload.error.code).toBe('INVALID_FIELD');
      expect(payload.error.message).toContain('diaperCream');
      expect(mocks.prisma.diaperLog.create).not.toHaveBeenCalled();
    });
  });

  describe('2. totalAmount writable on pump', () => {
    it('accepts totalAmount alone, leaving sides null', async () => {
      mocks.prisma.pumpLog.create.mockResolvedValue({ id: 'pump-2', startTime: new Date('2026-07-20T10:00:00Z') });

      await POST(postRequest({ type: 'pump', action: 'log', duration: 1, totalAmount: 7, unitAbbr: 'OZ' }) as any, routeContext);

      expect(mocks.prisma.pumpLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ leftAmount: null, rightAmount: null, totalAmount: 7 }),
      }));
    });

    it('derives totalAmount from sides when totalAmount is absent', async () => {
      mocks.prisma.pumpLog.create.mockResolvedValue({ id: 'pump-3', startTime: new Date('2026-07-20T10:00:00Z') });

      await POST(postRequest({ type: 'pump', action: 'log', duration: 1, leftAmount: 3, rightAmount: 2, unitAbbr: 'OZ' }) as any, routeContext);

      expect(mocks.prisma.pumpLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ leftAmount: 3, rightAmount: 2, totalAmount: 5 }),
      }));
    });

    it('prefers an explicit totalAmount over the sum of sides', async () => {
      mocks.prisma.pumpLog.create.mockResolvedValue({ id: 'pump-4', startTime: new Date('2026-07-20T10:00:00Z') });

      await POST(postRequest({ type: 'pump', action: 'log', leftAmount: 3, rightAmount: 2, totalAmount: 9, unitAbbr: 'OZ' }) as any, routeContext);

      expect(mocks.prisma.pumpLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ leftAmount: 3, rightAmount: 2, totalAmount: 9 }),
      }));
    });

    it('stores explicit zero sides as 0, not null, with a 0 total', async () => {
      mocks.prisma.pumpLog.create.mockResolvedValue({ id: 'pump-5', startTime: new Date('2026-07-20T10:00:00Z') });

      await POST(postRequest({ type: 'pump', action: 'log', leftAmount: 0, rightAmount: 0, unitAbbr: 'OZ' }) as any, routeContext);

      expect(mocks.prisma.pumpLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ leftAmount: 0, rightAmount: 0, totalAmount: 0 }),
      }));
    });

    it('leaves everything null when no amount fields are sent at all', async () => {
      mocks.prisma.pumpLog.create.mockResolvedValue({ id: 'pump-6', startTime: new Date('2026-07-20T10:00:00Z') });

      await POST(postRequest({ type: 'pump', action: 'log', duration: 10 }) as any, routeContext);

      expect(mocks.prisma.pumpLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ leftAmount: null, rightAmount: null, totalAmount: null }),
      }));
    });
  });

  describe('3. zero-vs-absent amounts', () => {
    it('stores an explicit feed amount of 0 as 0, not null', async () => {
      mocks.prisma.feedLog.create.mockResolvedValue({ id: 'feed-2', time: new Date('2026-07-20T10:00:00Z'), amount: 0 });

      await POST(postRequest({ type: 'feed', feedType: 'BOTTLE', amount: 0, unitAbbr: 'OZ' }) as any, routeContext);

      expect(mocks.prisma.feedLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ amount: 0 }),
      }));
    });

    it('rejects a medicine dose with amount omitted instead of fabricating a 0 dose', async () => {
      const response = await POST(postRequest({ type: 'medicine', medicineName: 'Infant Tylenol' }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(400);
      expect(payload.error.code).toBe('INVALID_AMOUNT');
      expect(mocks.prisma.medicineLog.create).not.toHaveBeenCalled();
    });

    it('rejects a medicine dose with amount explicitly null', async () => {
      const response = await POST(postRequest({ type: 'medicine', medicineName: 'Infant Tylenol', amount: null }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(400);
      expect(payload.error.code).toBe('INVALID_AMOUNT');
      expect(mocks.prisma.medicineLog.create).not.toHaveBeenCalled();
    });

    it('rejects a non-numeric medicine amount', async () => {
      const response = await POST(postRequest({ type: 'medicine', medicineName: 'Infant Tylenol', amount: 'lots' }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(400);
      expect(payload.error.code).toBe('INVALID_AMOUNT');
      expect(mocks.prisma.medicineLog.create).not.toHaveBeenCalled();
    });

    it('rejects a supplement dose with amount omitted', async () => {
      mocks.prisma.medicine.findFirst.mockResolvedValue({ id: 'supp-1', name: 'Vitamin D Drops', unitAbbr: 'ML' });

      const response = await POST(postRequest({ type: 'supplement', supplementName: 'Vitamin D Drops' }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(400);
      expect(payload.error.code).toBe('INVALID_AMOUNT');
      expect(mocks.prisma.medicineLog.create).not.toHaveBeenCalled();
    });
  });

  describe('4. creamApplied', () => {
    it('accepts and stores a boolean creamApplied on diaper create', async () => {
      mocks.prisma.diaperLog.create.mockResolvedValue({ id: 'diaper-2', time: new Date('2026-07-20T10:00:00Z'), blowout: true, creamApplied: true });

      await POST(postRequest({ type: 'diaper', diaperType: 'BOTH', blowout: true, creamApplied: true }) as any, routeContext);

      expect(mocks.prisma.diaperLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ creamApplied: true }),
      }));
    });

    it('rejects a non-boolean creamApplied value', async () => {
      const response = await POST(postRequest({ type: 'diaper', diaperType: 'WET', creamApplied: 'true' }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(400);
      expect(mocks.prisma.diaperLog.create).not.toHaveBeenCalled();
    });

    it('includes creamApplied in the GET /activities diaper details', async () => {
      mocks.prisma.diaperLog.findMany.mockResolvedValue([{
        id: 'diaper-3', time: new Date('2026-07-20T10:00:00Z'), type: 'WET', condition: null, color: null, blowout: false, creamApplied: true, caretaker: null,
      }]);

      const response = await GET(getRequest('?type=diaper') as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(200);
      expect(payload.data.activities[0].details.creamApplied).toBe(true);
    });
  });

  describe('5. strict booleans', () => {
    it('rejects a non-boolean soapUsed on bath', async () => {
      const response = await POST(postRequest({ type: 'bath', bathType: 'Sponge Bath', soapUsed: 'false' }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(400);
      expect(mocks.prisma.bathLog.create).not.toHaveBeenCalled();
    });

    it('rejects a non-boolean blowout on diaper', async () => {
      const response = await POST(postRequest({ type: 'diaper', diaperType: 'WET', blowout: 1 }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(400);
      expect(mocks.prisma.diaperLog.create).not.toHaveBeenCalled();
    });

    it('still defaults soapUsed/shampooUsed to true when omitted (unchanged default)', async () => {
      mocks.prisma.bathLog.create.mockResolvedValue({ id: 'bath-2', time: new Date('2026-07-20T10:00:00Z'), soapUsed: true, shampooUsed: true });

      await POST(postRequest({ type: 'bath', bathType: 'Full Bath' }) as any, routeContext);

      expect(mocks.prisma.bathLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ soapUsed: true, shampooUsed: true }),
      }));
    });
  });

  describe('6. caretakerName miss', () => {
    it('returns CARETAKER_NOT_FOUND with available names when caretakerName does not match', async () => {
      mocks.prisma.caretaker.findFirst.mockResolvedValue(null);
      mocks.prisma.caretaker.findMany.mockResolvedValue([{ name: 'Mom' }, { name: 'Dad' }]);

      const response = await POST(postRequest({ type: 'note', content: 'note', caretakerName: 'Grandpa' }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(400);
      expect(payload.error.code).toBe('CARETAKER_NOT_FOUND');
      expect(payload.error.message).toContain('Mom');
      expect(payload.error.message).toContain('Dad');
      expect(mocks.prisma.note.create).not.toHaveBeenCalled();
    });

    it('resolves a matching caretakerName and attributes the activity', async () => {
      mocks.prisma.caretaker.findFirst.mockResolvedValue({ id: 'caretaker-1' });
      mocks.prisma.note.create.mockResolvedValue({ id: 'note-2', time: new Date('2026-07-20T10:00:00Z') });

      await POST(postRequest({ type: 'note', content: 'note', caretakerName: 'Mom' }) as any, routeContext);

      expect(mocks.prisma.note.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ caretakerId: 'caretaker-1' }),
      }));
    });
  });

  describe('7. dropped fields wired through', () => {
    it('persists notes on a medicine dose', async () => {
      mocks.prisma.medicineLog.create.mockResolvedValue({ id: 'dose-3', time: new Date('2026-07-20T10:00:00Z'), doseAmount: 1, unitAbbr: 'ML', notes: 'before nap' });

      await POST(postRequest({ type: 'medicine', medicineName: 'Vitamin D', amount: 1, unitAbbr: 'ML', notes: 'before nap' }) as any, routeContext);

      expect(mocks.prisma.medicineLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ notes: 'before nap' }),
      }));
    });

    it('persists notes on a supplement dose', async () => {
      mocks.prisma.medicine.findFirst.mockResolvedValue({ id: 'supp-1', name: 'Vitamin D Drops', unitAbbr: 'ML' });
      mocks.prisma.medicineLog.create.mockResolvedValue({ id: 'dose-4', time: new Date('2026-07-20T10:00:00Z'), doseAmount: 1, unitAbbr: 'ML', notes: 'with breakfast' });

      await POST(postRequest({ type: 'supplement', supplementName: 'Vitamin D Drops', amount: 1, unitAbbr: 'ML', notes: 'with breakfast' }) as any, routeContext);

      expect(mocks.prisma.medicineLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ notes: 'with breakfast' }),
      }));
    });

    it('wires caretakerId through on measurement create', async () => {
      mocks.prisma.caretaker.findFirst.mockResolvedValue({ id: 'caretaker-2' });
      mocks.prisma.measurement.create.mockResolvedValue({ id: 'measurement-2', date: new Date('2026-07-20T10:00:00Z'), value: 18.5, unit: 'LB' });

      await POST(postRequest({ type: 'measurement', measurementType: 'WEIGHT', value: 18.5, unit: 'LB', caretakerName: 'Mom' }) as any, routeContext);

      expect(mocks.prisma.measurement.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ caretakerId: 'caretaker-2' }),
      }));
    });

    it('resolves caretakerName on GET measurement instead of hardcoding null', async () => {
      mocks.prisma.measurement.findMany.mockResolvedValue([{
        id: 'measurement-3', date: new Date('2026-07-20T10:00:00Z'), type: 'WEIGHT', value: 18.5, unit: 'LB', caretaker: { name: 'Mom' },
      }]);

      const response = await GET(getRequest('?type=measurement') as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(200);
      expect(payload.data.activities[0].caretakerName).toBe('Mom');
    });
  });

  describe('8. enum-like field validation and normalization', () => {
    it('normalizes a lowercase diaper condition to its canonical casing', async () => {
      mocks.prisma.diaperLog.create.mockResolvedValue({ id: 'diaper-4', time: new Date('2026-07-20T10:00:00Z'), blowout: false, creamApplied: false });

      await POST(postRequest({ type: 'diaper', diaperType: 'WET', condition: 'loose' }) as any, routeContext);

      expect(mocks.prisma.diaperLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ condition: 'LOOSE' }),
      }));
    });

    it('normalizes a lowercase diaper color to its canonical casing', async () => {
      mocks.prisma.diaperLog.create.mockResolvedValue({ id: 'diaper-5', time: new Date('2026-07-20T10:00:00Z'), blowout: false, creamApplied: false });

      await POST(postRequest({ type: 'diaper', diaperType: 'WET', color: 'yellow' }) as any, routeContext);

      expect(mocks.prisma.diaperLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ color: 'YELLOW' }),
      }));
    });

    it('rejects an unknown diaper condition, listing valid values', async () => {
      const response = await POST(postRequest({ type: 'diaper', diaperType: 'WET', condition: 'ZZZ_BOGUS' }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(400);
      expect(payload.error.code).toBe('INVALID_CONDITION');
      expect(payload.error.message).toContain('NORMAL');
      expect(mocks.prisma.diaperLog.create).not.toHaveBeenCalled();
    });

    it('rejects an unknown diaper color, listing valid values', async () => {
      const response = await POST(postRequest({ type: 'diaper', diaperType: 'WET', color: 'purple' }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(400);
      expect(payload.error.code).toBe('INVALID_COLOR');
      expect(payload.error.message).toContain('YELLOW');
      expect(mocks.prisma.diaperLog.create).not.toHaveBeenCalled();
    });

    it('normalizes a lowercase sleep quality to its canonical casing', async () => {
      mocks.prisma.sleepLog.create.mockResolvedValue({ id: 'sleep-2', startTime: new Date('2026-07-20T10:00:00Z') });

      await POST(postRequest({ type: 'sleep', sleepType: 'NAP', action: 'start', quality: 'good' }) as any, routeContext);

      expect(mocks.prisma.sleepLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ quality: 'GOOD' }),
      }));
    });

    it('rejects an unknown sleep quality, listing valid values', async () => {
      const response = await POST(postRequest({ type: 'sleep', sleepType: 'NAP', action: 'start', quality: 'meh' }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(400);
      expect(payload.error.code).toBe('INVALID_QUALITY');
      expect(payload.error.message).toContain('EXCELLENT');
      expect(mocks.prisma.sleepLog.create).not.toHaveBeenCalled();
    });

    it('normalizes a known bathType to its canonical display casing', async () => {
      mocks.prisma.bathLog.create.mockResolvedValue({ id: 'bath-3', time: new Date('2026-07-20T10:00:00Z'), soapUsed: true, shampooUsed: true });

      await POST(postRequest({ type: 'bath', bathType: 'sponge bath' }) as any, routeContext);

      expect(mocks.prisma.bathLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ bathType: 'Sponge Bath' }),
      }));
    });

    it('passes an unrecognized custom bathType through verbatim (no rejection)', async () => {
      mocks.prisma.bathLog.create.mockResolvedValue({ id: 'bath-4', time: new Date('2026-07-20T10:00:00Z'), soapUsed: true, shampooUsed: true });

      const response = await POST(postRequest({ type: 'bath', bathType: 'Baby Spa Day' }) as any, routeContext);

      expect(response.status).toBe(200);
      expect(mocks.prisma.bathLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ bathType: 'Baby Spa Day' }),
      }));
    });

    it('accepts a mixed-case feedType alias identically to its lowercase form', async () => {
      mocks.prisma.feedLog.create.mockResolvedValue({ id: 'feed-mixed-case', time: new Date('2026-07-20T10:00:00Z'), amount: null });

      const response = await POST(postRequest({ type: 'feed', feedType: 'Breast', side: 'left' }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(200);
      expect(mocks.prisma.feedLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ type: 'BREAST', side: 'LEFT' }),
      }));
      expect(payload.data.details.type).toBe('BREAST');
    });

    it('normalizes a lowercase feed bottleType to its canonical casing', async () => {
      mocks.prisma.feedLog.create.mockResolvedValue({ id: 'feed-3', time: new Date('2026-07-20T10:00:00Z'), amount: 4 });

      await POST(postRequest({ type: 'feed', feedType: 'BOTTLE', bottleType: 'breast milk', amount: 4 }) as any, routeContext);

      expect(mocks.prisma.feedLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ bottleType: 'Breast Milk' }),
      }));
    });

    it('rejects an unknown feed bottleType, listing valid values', async () => {
      const response = await POST(postRequest({ type: 'feed', feedType: 'BOTTLE', bottleType: 'Juice', amount: 4 }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(400);
      expect(payload.error.code).toBe('INVALID_BOTTLE_TYPE');
      expect(payload.error.message).toContain('Formula');
      expect(mocks.prisma.feedLog.create).not.toHaveBeenCalled();
    });

    it('normalizes a lowercase feed side to its canonical casing on a logged (non-timer) feed', async () => {
      mocks.prisma.feedLog.create.mockResolvedValue({ id: 'feed-4', time: new Date('2026-07-20T10:00:00Z'), amount: null });

      await POST(postRequest({ type: 'feed', feedType: 'BREAST', side: 'left' }) as any, routeContext);

      expect(mocks.prisma.feedLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ side: 'LEFT' }),
      }));
    });

    it('rejects an unknown feed side, listing valid values', async () => {
      const response = await POST(postRequest({ type: 'feed', feedType: 'BREAST', side: 'UP' }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(400);
      expect(payload.error.code).toBe('INVALID_SIDE');
      expect(payload.error.message).toContain('LEFT');
      expect(mocks.prisma.feedLog.create).not.toHaveBeenCalled();
    });

    it('resolves a lowercase feed unitAbbr against the Unit table to its canonical casing', async () => {
      mocks.prisma.feedLog.create.mockResolvedValue({ id: 'feed-5', time: new Date('2026-07-20T10:00:00Z'), amount: 4 });

      await POST(postRequest({ type: 'feed', feedType: 'BOTTLE', amount: 4, unitAbbr: 'oz' }) as any, routeContext);

      expect(mocks.prisma.feedLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ unitAbbr: 'OZ' }),
      }));
    });

    it('rejects an unrecognized feed unitAbbr, listing available units', async () => {
      const response = await POST(postRequest({ type: 'feed', feedType: 'BOTTLE', amount: 4, unitAbbr: 'gallons' }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(400);
      expect(payload.error.code).toBe('INVALID_UNIT');
      expect(payload.error.message).toContain('OZ');
      expect(mocks.prisma.feedLog.create).not.toHaveBeenCalled();
    });

    it('resolves a medicine unitAbbr against the Unit table', async () => {
      mocks.prisma.medicineLog.create.mockResolvedValue({ id: 'dose-5', time: new Date('2026-07-20T10:00:00Z'), doseAmount: 1, unitAbbr: 'ML', notes: null });

      await POST(postRequest({ type: 'medicine', medicineName: 'Vitamin D', amount: 1, unitAbbr: 'ml' }) as any, routeContext);

      expect(mocks.prisma.medicineLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ unitAbbr: 'ML' }),
      }));
    });

    it('rejects an unrecognized pump unitAbbr, listing available units', async () => {
      const response = await POST(postRequest({ type: 'pump', action: 'log', duration: 10, unitAbbr: 'gallons' }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(400);
      expect(payload.error.code).toBe('INVALID_UNIT');
      expect(mocks.prisma.pumpLog.create).not.toHaveBeenCalled();
    });

    it('normalizes a lowercase pumpAction to its canonical casing on a logged pump', async () => {
      mocks.prisma.pumpLog.create.mockResolvedValue({ id: 'pump-7', startTime: new Date('2026-07-20T10:00:00Z') });

      await POST(postRequest({ type: 'pump', action: 'log', duration: 1, pumpAction: 'stored' }) as any, routeContext);

      expect(mocks.prisma.pumpLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ pumpAction: 'STORED' }),
      }));
    });

    it('normalizes a lowercase pumpAction to its canonical casing when ending a pump session', async () => {
      mocks.prisma.pumpLog.findFirst.mockResolvedValue({ id: 'pump-active', babyId: 'baby-1', startTime: new Date('2026-07-20T09:45:00Z'), endTime: null });
      mocks.prisma.pumpLog.update.mockResolvedValue({ id: 'pump-active', startTime: new Date('2026-07-20T09:45:00Z') });

      await POST(postRequest({ type: 'pump', action: 'end', pumpAction: 'fed' }) as any, routeContext);

      expect(mocks.prisma.pumpLog.update).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ pumpAction: 'FED' }),
      }));
    });

    it('rejects an unknown pumpAction, listing valid values', async () => {
      const response = await POST(postRequest({ type: 'pump', action: 'log', duration: 1, pumpAction: 'ZZZ_BOGUS' }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(400);
      expect(payload.error.code).toBe('INVALID_PUMP_ACTION');
      expect(payload.error.message).toContain('STORED');
      expect(mocks.prisma.pumpLog.create).not.toHaveBeenCalled();
    });

    it('defaults pumpAction to STORED when omitted', async () => {
      mocks.prisma.pumpLog.create.mockResolvedValue({ id: 'pump-8', startTime: new Date('2026-07-20T10:00:00Z') });

      await POST(postRequest({ type: 'pump', action: 'log', duration: 1 }) as any, routeContext);

      expect(mocks.prisma.pumpLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ pumpAction: 'STORED' }),
      }));
    });
  });

  describe('9. sleep and diaper notes', () => {
    it('persists notes on a diaper create', async () => {
      mocks.prisma.diaperLog.create.mockResolvedValue({ id: 'diaper-6', time: new Date('2026-07-20T10:00:00Z'), blowout: false, creamApplied: false, notes: 'small leak' });

      const response = await POST(postRequest({ type: 'diaper', diaperType: 'WET', notes: 'small leak' }) as any, routeContext);

      expect(response.status).toBe(200);
      expect(mocks.prisma.diaperLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ notes: 'small leak' }),
      }));
    });

    it('persists notes when starting a sleep session', async () => {
      mocks.prisma.sleepLog.create.mockResolvedValue({ id: 'sleep-3', startTime: new Date('2026-07-20T10:00:00Z'), notes: 'fussy before nap' });

      const response = await POST(postRequest({ type: 'sleep', sleepType: 'NAP', action: 'start', notes: 'fussy before nap' }) as any, routeContext);

      expect(response.status).toBe(200);
      expect(mocks.prisma.sleepLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ notes: 'fussy before nap' }),
      }));
    });

    it('persists notes on a logged sleep', async () => {
      mocks.prisma.sleepLog.create.mockResolvedValue({ id: 'sleep-4', startTime: new Date('2026-07-20T10:00:00Z'), notes: 'car nap' });

      await POST(postRequest({ type: 'sleep', sleepType: 'NAP', action: 'log', duration: 45, notes: 'car nap' }) as any, routeContext);

      expect(mocks.prisma.sleepLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ notes: 'car nap' }),
      }));
    });

    it('applies notes when ending a sleep session', async () => {
      mocks.prisma.sleepLog.findFirst.mockResolvedValue({ id: 'sleep-6', startTime: new Date('2026-07-20T09:00:00Z'), endTime: null, quality: null, notes: null });
      mocks.prisma.sleepLog.update.mockResolvedValue({ id: 'sleep-6', startTime: new Date('2026-07-20T09:00:00Z'), endTime: new Date('2026-07-20T10:00:00Z'), duration: 60, type: 'NAP', notes: 'woke up crying' });

      const response = await POST(postRequest({ type: 'sleep', action: 'end', notes: 'woke up crying' }) as any, routeContext);

      expect(response.status).toBe(200);
      expect(mocks.prisma.sleepLog.update).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ notes: 'woke up crying' }),
      }));
    });

    it('includes notes in the GET /activities diaper details', async () => {
      mocks.prisma.diaperLog.findMany.mockResolvedValue([{
        id: 'diaper-7', time: new Date('2026-07-20T10:00:00Z'), type: 'WET', condition: null, color: null, blowout: false, creamApplied: false, notes: 'small leak', caretaker: null,
      }]);

      const response = await GET(getRequest('?type=diaper') as any, routeContext);
      const payload = await json(response);

      expect(payload.data.activities[0].details.notes).toBe('small leak');
    });

    it('includes notes in the GET /activities sleep details', async () => {
      mocks.prisma.sleepLog.findMany.mockResolvedValue([{
        id: 'sleep-7', startTime: new Date('2026-07-20T09:00:00Z'), endTime: null, duration: null, type: 'NAP', location: null, quality: null, notes: 'fussy before nap', caretaker: null,
      }]);

      const response = await GET(getRequest('?type=sleep') as any, routeContext);
      const payload = await json(response);

      expect(payload.data.activities[0].details.notes).toBe('fussy before nap');
    });
  });

  describe('10. notes type validation and clearing', () => {
    it('stores null when notes is omitted from a diaper create', async () => {
      mocks.prisma.diaperLog.create.mockResolvedValue({ id: 'diaper-8', time: new Date('2026-07-20T10:00:00Z'), blowout: false, creamApplied: false, notes: null });

      const response = await POST(postRequest({ type: 'diaper', diaperType: 'WET' }) as any, routeContext);

      expect(response.status).toBe(200);
      expect(mocks.prisma.diaperLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ notes: null }),
      }));
    });

    it('accepts an explicitly null notes on a diaper create', async () => {
      mocks.prisma.diaperLog.create.mockResolvedValue({ id: 'diaper-9', time: new Date('2026-07-20T10:00:00Z'), blowout: false, creamApplied: false, notes: null });

      const response = await POST(postRequest({ type: 'diaper', diaperType: 'WET', notes: null }) as any, routeContext);

      expect(response.status).toBe(200);
      expect(mocks.prisma.diaperLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ notes: null }),
      }));
    });

    it('rejects a numeric notes on a diaper create', async () => {
      const response = await POST(postRequest({ type: 'diaper', diaperType: 'WET', notes: 42 }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(400);
      expect(payload.error.code).toBe('INVALID_NOTES');
      expect(payload.error.message).toContain('notes must be a string');
      expect(mocks.prisma.diaperLog.create).not.toHaveBeenCalled();
    });

    it('rejects an object notes on a diaper create', async () => {
      const response = await POST(postRequest({ type: 'diaper', diaperType: 'WET', notes: {} }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(400);
      expect(payload.error.code).toBe('INVALID_NOTES');
      expect(mocks.prisma.diaperLog.create).not.toHaveBeenCalled();
    });

    it('accepts an explicitly null notes when starting a sleep session', async () => {
      mocks.prisma.sleepLog.create.mockResolvedValue({ id: 'sleep-8', startTime: new Date('2026-07-20T10:00:00Z'), notes: null });

      const response = await POST(postRequest({ type: 'sleep', sleepType: 'NAP', action: 'start', notes: null }) as any, routeContext);

      expect(response.status).toBe(200);
      expect(mocks.prisma.sleepLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ notes: null }),
      }));
    });

    it('rejects a numeric notes when starting a sleep session', async () => {
      const response = await POST(postRequest({ type: 'sleep', sleepType: 'NAP', action: 'start', notes: 42 }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(400);
      expect(payload.error.code).toBe('INVALID_NOTES');
      expect(mocks.prisma.sleepLog.create).not.toHaveBeenCalled();
    });

    it('rejects an array notes on a logged sleep', async () => {
      const response = await POST(postRequest({ type: 'sleep', sleepType: 'NAP', action: 'log', duration: 45, notes: ['a', 'b'] }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(400);
      expect(payload.error.code).toBe('INVALID_NOTES');
      expect(mocks.prisma.sleepLog.create).not.toHaveBeenCalled();
    });

    it('rejects a numeric notes when ending a sleep session, before touching the record', async () => {
      const response = await POST(postRequest({ type: 'sleep', action: 'end', notes: 42 }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(400);
      expect(payload.error.code).toBe('INVALID_NOTES');
      expect(mocks.prisma.sleepLog.update).not.toHaveBeenCalled();
    });

    it('clears notes to null when ending a sleep session with an empty string', async () => {
      mocks.prisma.sleepLog.findFirst.mockResolvedValue({ id: 'sleep-9', startTime: new Date('2026-07-20T09:00:00Z'), endTime: null, quality: null, notes: 'fussy before nap' });
      mocks.prisma.sleepLog.update.mockResolvedValue({ id: 'sleep-9', startTime: new Date('2026-07-20T09:00:00Z'), endTime: new Date('2026-07-20T10:00:00Z'), duration: 60, type: 'NAP', notes: null });

      const response = await POST(postRequest({ type: 'sleep', action: 'end', notes: '' }) as any, routeContext);

      expect(response.status).toBe(200);
      expect(mocks.prisma.sleepLog.update).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ notes: null }),
      }));
    });

    it('preserves the existing notes when ending a sleep session without sending notes', async () => {
      mocks.prisma.sleepLog.findFirst.mockResolvedValue({ id: 'sleep-10', startTime: new Date('2026-07-20T09:00:00Z'), endTime: null, quality: null, notes: 'fussy before nap' });
      mocks.prisma.sleepLog.update.mockResolvedValue({ id: 'sleep-10', startTime: new Date('2026-07-20T09:00:00Z'), endTime: new Date('2026-07-20T10:00:00Z'), duration: 60, type: 'NAP', notes: 'fussy before nap' });

      const response = await POST(postRequest({ type: 'sleep', action: 'end' }) as any, routeContext);

      expect(response.status).toBe(200);
      expect(mocks.prisma.sleepLog.update).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ notes: 'fussy before nap' }),
      }));
    });
  });

  describe('11. food activity type (#284)', () => {
    const foodTime = new Date('2026-07-20T12:00:00Z');

    function mockCreatedFoodLog() {
      mocks.prisma.foodLog.create.mockImplementation(async ({ data }: any) => ({ id: 'food-log-1', ...data }));
    }

    it('creates a food log for an existing catalog food matched by name, mirroring the app write', async () => {
      mocks.prisma.food.findMany.mockResolvedValue([{ id: 'food-banana', name: 'Banana', commonAllergen: false }]);
      mockCreatedFoodLog();

      const response = await POST(postRequest({
        type: 'food', foodName: 'banana', amount: 2, unitAbbr: 'tbsp', enjoyment: 'loved', notes: ' first try ', time: foodTime.toISOString(),
      }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(200);
      expect(mocks.prisma.food.findMany).toHaveBeenNthCalledWith(1, expect.objectContaining({ where: { familyId: 'family-1', deletedAt: null } }));
      expect(mocks.prisma.food.create).not.toHaveBeenCalled();
      expect(mocks.prisma.foodLog.create).toHaveBeenCalledWith({
        data: {
          time: foodTime,
          foodId: 'food-banana',
          foods: JSON.stringify([{ foodId: 'food-banana' }]),
          hadReaction: false,
          reactionDescription: null,
          amount: 2,
          unitAbbr: 'TBSP',
          enjoyment: 'LOVED',
          notes: 'first try',
          babyId: 'baby-1',
          caretakerId: null,
          familyId: 'family-1',
        },
      });
      expect(payload.data).toEqual({
        activityType: 'food',
        id: 'food-log-1',
        time: foodTime.toISOString(),
        details: {
          foods: [{ foodId: 'food-banana', name: 'Banana', commonAllergen: false, hadReaction: false, reactionDescription: null, amount: null, unitAbbr: null, enjoyment: null }],
          amount: 2,
          unitAbbr: 'TBSP',
          enjoyment: 'LOVED',
          hadReaction: false,
          reactionDescription: null,
          notes: 'first try',
        },
      });
    });

    it('creates unknown foods in the family catalog for a multi-food meal', async () => {
      mocks.prisma.food.findMany.mockResolvedValueOnce([{ id: 'food-egg', name: 'Egg' }]);
      mocks.prisma.food.create.mockResolvedValue({ id: 'food-new', name: 'Peanut Butter' });
      mockCreatedFoodLog();

      const response = await POST(postRequest({
        type: 'food', foods: ['EGG', { name: 'peanut  butter', hadReaction: true, reactionDescription: 'hives' }],
      }) as any, routeContext);

      expect(response.status).toBe(200);
      expect(mocks.prisma.food.create).toHaveBeenCalledWith({ data: { name: 'peanut butter', commonAllergen: false, notes: null, familyId: 'family-1' } });
      expect(mocks.prisma.foodLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          foodId: null,
          foods: JSON.stringify([{ foodId: 'food-egg' }, { foodId: 'food-new', hadReaction: true, reactionDescription: 'hives' }]),
          hadReaction: true,
          reactionDescription: 'hives',
          amount: null,
          unitAbbr: null,
          familyId: 'family-1',
        }),
      });
    });

    it('stores per-food amount, unit and enjoyment and derives the row amount from them, like /api/food-log', async () => {
      mocks.prisma.food.findMany.mockResolvedValue([{ id: 'food-carrot', name: 'Carrot', commonAllergen: false }, { id: 'food-pea', name: 'Pea', commonAllergen: false }]);
      mockCreatedFoodLog();

      const response = await POST(postRequest({
        type: 'food',
        foods: [{ name: 'carrot', amount: 2, unitAbbr: 'tbsp', enjoyment: 'loved' }, { name: 'Pea', amount: 1.5, unitAbbr: 'TBSP', enjoyment: 'Disliked' }],
        amount: 9,
        enjoyment: 'LIKED',
      }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(200);
      expect(mocks.prisma.foodLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          foodId: null,
          foods: JSON.stringify([
            { foodId: 'food-carrot', amount: 2, unitAbbr: 'TBSP', enjoyment: 'LOVED' },
            { foodId: 'food-pea', amount: 1.5, unitAbbr: 'TBSP', enjoyment: 'DISLIKED' },
          ]),
          amount: 3.5,
          unitAbbr: 'TBSP',
          enjoyment: 'LIKED',
        }),
      });
      expect(payload.data.details.foods).toEqual([
        expect.objectContaining({ foodId: 'food-carrot', name: 'Carrot', amount: 2, unitAbbr: 'TBSP', enjoyment: 'LOVED' }),
        expect.objectContaining({ foodId: 'food-pea', name: 'Pea', amount: 1.5, unitAbbr: 'TBSP', enjoyment: 'DISLIKED' }),
      ]);
      expect(payload.data.details).toMatchObject({ amount: 3.5, unitAbbr: 'TBSP', enjoyment: 'LIKED' });
    });

    it('gives a per-food amount without a unit the family default and leaves a mixed-unit row amount empty', async () => {
      mocks.prisma.food.findMany.mockResolvedValue([{ id: 'food-carrot', name: 'Carrot' }, { id: 'food-pea', name: 'Pea' }]);
      mockCreatedFoodLog();

      await POST(postRequest({ type: 'food', foods: [{ name: 'Carrot', amount: 2, unitAbbr: 'TBSP' }, { name: 'Pea', amount: 10 }] }) as any, routeContext);

      expect(mocks.prisma.foodLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          foods: JSON.stringify([{ foodId: 'food-carrot', amount: 2, unitAbbr: 'TBSP' }, { foodId: 'food-pea', amount: 10, unitAbbr: 'G' }]),
          amount: null,
          unitAbbr: null,
        }),
      });
    });

    it.each([
      [{ name: 'Kiwi', amount: 1, unitAbbr: 'cups' }, 'INVALID_UNIT'],
      [{ name: 'Kiwi', unitAbbr: 'G' }, 'INVALID_FOOD'],
      [{ name: 'Kiwi', amount: -1 }, 'INVALID_FOOD'],
      [{ name: 'Kiwi', enjoyment: 'meh' }, 'INVALID_FOOD'],
    ])('rejects per-food details %j with %s before creating catalog foods', async (entry, code) => {
      const response = await POST(postRequest({ type: 'food', foods: [entry] }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(400);
      expect(payload.error.code).toBe(code);
      expect(mocks.prisma.food.create).not.toHaveBeenCalled();
      expect(mocks.prisma.foodLog.create).not.toHaveBeenCalled();
    });

    it('uses the family default solids unit when an amount has no unit', async () => {
      mocks.prisma.food.findMany.mockResolvedValue([{ id: 'food-egg', name: 'Egg' }]);
      mockCreatedFoodLog();

      await POST(postRequest({ type: 'food', foodId: 'food-egg', amount: 10 }) as any, routeContext);

      expect(mocks.prisma.settings.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { familyId: 'family-1' } }));
      expect(mocks.prisma.foodLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ amount: 10, unitAbbr: 'G' }) });
    });

    it('rejects a catalog foodId outside the family without writing anything', async () => {
      mocks.prisma.food.findMany.mockResolvedValue([{ id: 'food-egg', name: 'Egg' }]);

      const response = await POST(postRequest({ type: 'food', foods: ['Kiwi', { foodId: 'food-other-family' }] }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(404);
      expect(payload.error.code).toBe('FOOD_NOT_FOUND');
      expect(mocks.prisma.food.create).not.toHaveBeenCalled();
      expect(mocks.prisma.foodLog.create).not.toHaveBeenCalled();
    });

    it.each([
      [{ type: 'food' }, 'FOOD_REQUIRED'],
      [{ type: 'food', foodName: 'Egg', reactionCause: 'egg' }, 'INVALID_FIELD'],
      [{ type: 'food', foodName: 'Egg', reactionDescription: 'rash' }, 'INVALID_FOOD'],
      [{ type: 'food', foodName: 'Egg', amount: 0 }, 'INVALID_AMOUNT'],
      [{ type: 'food', foodName: 'Egg', enjoyment: 'meh' }, 'INVALID_ENJOYMENT'],
      [{ type: 'food', foodName: 'Egg', unitAbbr: 'TBSP' }, 'INVALID_UNIT'],
      [{ type: 'food', foodName: 'Egg', amount: 1, unitAbbr: 'cups' }, 'INVALID_UNIT'],
      [{ type: 'food', foodName: 'Egg', notes: 5 }, 'INVALID_NOTES'],
    ])('rejects %j with %s before creating catalog foods', async (body, code) => {
      const response = await POST(postRequest(body) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(400);
      expect(payload.error.code).toBe(code);
      expect(mocks.prisma.food.create).not.toHaveBeenCalled();
      expect(mocks.prisma.foodLog.create).not.toHaveBeenCalled();
    });

    it('lists food logs on GET ?type=food scoped to the family and baby, excluding deleted rows', async () => {
      mocks.prisma.foodLog.findMany.mockResolvedValue([{
        id: 'food-log-2', time: foodTime, foodId: null, foods: JSON.stringify([{ foodId: 'food-1', amount: 1, unitAbbr: 'TBSP', enjoyment: 'LOVED' }, { foodId: 'food-2' }]),
        amount: 1, unitAbbr: 'TBSP', enjoyment: 'LIKED', hadReaction: false, reactionDescription: null, notes: null, caretaker: { name: 'Mom' },
      }]);
      mocks.prisma.food.findMany.mockResolvedValue([
        { id: 'food-1', name: 'Banana', commonAllergen: false },
        { id: 'food-2', name: 'Peanut', commonAllergen: true },
      ]);

      const response = await GET(getRequest('?type=food') as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(200);
      expect(mocks.prisma.foodLog.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ babyId: 'baby-1', familyId: 'family-1', deletedAt: null }),
      }));
      expect(mocks.prisma.food.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: { in: ['food-1', 'food-2'] }, familyId: 'family-1' },
      }));
      expect(payload.data.activities).toEqual([{
        activityType: 'food',
        id: 'food-log-2',
        time: foodTime.toISOString(),
        details: {
          foods: [
            { foodId: 'food-1', name: 'Banana', commonAllergen: false, hadReaction: false, reactionDescription: null, amount: 1, unitAbbr: 'TBSP', enjoyment: 'LOVED' },
            { foodId: 'food-2', name: 'Peanut', commonAllergen: true, hadReaction: false, reactionDescription: null, amount: null, unitAbbr: null, enjoyment: null },
          ],
          amount: 1,
          unitAbbr: 'TBSP',
          enjoyment: 'LIKED',
          hadReaction: false,
          reactionDescription: null,
          notes: null,
        },
        caretakerName: 'Mom',
      }]);
    });

    describe('legacy feedType SOLIDS is stored as a food log', () => {
      const existingLog = {
        id: 'food-log-old', time: foodTime, familyId: 'family-1', babyId: 'baby-1', foodId: 'food-carrot', foods: JSON.stringify([{ foodId: 'food-carrot' }]),
        amount: 2, unitAbbr: 'TBSP', enjoyment: null, hadReaction: false, reactionDescription: null, notes: null, deletedAt: null,
      };

      it('creates a food log through the food path instead of a SOLIDS feed', async () => {
        mocks.prisma.foodLog.findMany.mockResolvedValue([]);
        mocks.prisma.food.findMany.mockResolvedValue([{ id: 'food-carrot', name: 'Carrot', commonAllergen: false }]);
        mocks.prisma.caretaker.findFirst.mockResolvedValue({ id: 'caretaker-1' });
        mockCreatedFoodLog();

        const response = await POST(postRequest({
          type: 'feed', feedType: 'solids', food: ' carrot ', amount: 2, unitAbbr: 'tbsp', notes: 'mashed', caretakerName: 'Mom', time: foodTime.toISOString(),
        }) as any, routeContext);
        const payload = await json(response);

        expect(response.status).toBe(200);
        expect(mocks.prisma.feedLog.create).not.toHaveBeenCalled();
        expect(mocks.prisma.foodLog.findMany).toHaveBeenCalledWith({
          where: { familyId: 'family-1', babyId: 'baby-1', time: foodTime, deletedAt: null },
        });
        expect(mocks.prisma.foodLog.create).toHaveBeenCalledWith({
          data: {
            time: foodTime,
            foodId: 'food-carrot',
            foods: JSON.stringify([{ foodId: 'food-carrot' }]),
            hadReaction: false,
            reactionDescription: null,
            amount: 2,
            unitAbbr: 'TBSP',
            enjoyment: null,
            notes: 'mashed',
            babyId: 'baby-1',
            caretakerId: 'caretaker-1',
            familyId: 'family-1',
          },
        });
        expect(payload.data).toMatchObject({ activityType: 'food', id: 'food-log-1', time: foodTime.toISOString() });
        expect(payload.data.details.foods).toEqual([expect.objectContaining({ foodId: 'food-carrot', name: 'Carrot' })]);
        expect(payload.data.duplicate).toBeUndefined();
      });

      it('returns the existing food log when the same SOLIDS feed is sent again', async () => {
        mocks.prisma.foodLog.findMany.mockResolvedValue([existingLog]);
        mocks.prisma.food.findMany.mockResolvedValue([{ id: 'food-carrot', name: 'Carrot', commonAllergen: false }]);

        const response = await POST(postRequest({
          type: 'feed', feedType: 'SOLIDS', food: 'CARROT', amount: 2, time: foodTime.toISOString(),
        }) as any, routeContext);
        const payload = await json(response);

        expect(response.status).toBe(200);
        expect(mocks.prisma.foodLog.create).not.toHaveBeenCalled();
        expect(mocks.prisma.food.create).not.toHaveBeenCalled();
        expect(mocks.prisma.food.findMany).toHaveBeenCalledWith(expect.objectContaining({
          where: { id: { in: ['food-carrot'] }, familyId: 'family-1' },
        }));
        expect(payload.data).toMatchObject({ activityType: 'food', id: 'food-log-old', duplicate: true });
      });

      it('creates a new food log when an existing one at that time has different foods', async () => {
        mocks.prisma.foodLog.findMany.mockResolvedValue([existingLog]);
        mocks.prisma.food.findMany.mockResolvedValue([{ id: 'food-carrot', name: 'Carrot', commonAllergen: false }]);
        mocks.prisma.food.create.mockResolvedValue({ id: 'food-pea', name: 'Peas' });
        mockCreatedFoodLog();

        const response = await POST(postRequest({ type: 'feed', feedType: 'SOLIDS', food: 'Peas', time: foodTime.toISOString() }) as any, routeContext);
        const payload = await json(response);

        expect(mocks.prisma.food.create).toHaveBeenCalledWith({ data: { name: 'Peas', commonAllergen: false, notes: null, familyId: 'family-1' } });
        expect(mocks.prisma.foodLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ foodId: 'food-pea' }) });
        expect(payload.data.duplicate).toBeUndefined();
      });

      it('maps blank food text to Solids and drops a zero amount with its unit, as the conversion does', async () => {
        mocks.prisma.foodLog.findMany.mockResolvedValue([]);
        mocks.prisma.food.findMany.mockResolvedValue([{ id: 'food-solids', name: 'Solids' }]);
        mockCreatedFoodLog();

        const response = await POST(postRequest({ type: 'feed', feedType: 'SOLIDS', food: '  ', amount: 0, unitAbbr: 'G' }) as any, routeContext);

        expect(response.status).toBe(200);
        expect(mocks.prisma.foodLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ foodId: 'food-solids', amount: null, unitAbbr: null }) });
      });

      it('rejects a non-numeric amount without writing anything', async () => {
        const response = await POST(postRequest({ type: 'feed', feedType: 'SOLIDS', food: 'Carrot', amount: 'lots' }) as any, routeContext);
        const payload = await json(response);

        expect(response.status).toBe(400);
        expect(payload.error.code).toBe('INVALID_AMOUNT');
        expect(mocks.prisma.foodLog.create).not.toHaveBeenCalled();
        expect(mocks.prisma.feedLog.create).not.toHaveBeenCalled();
      });
    });

    it('rejects an unknown GET type filter, listing food among the valid types', async () => {
      const response = await GET(getRequest('?type=foods') as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(400);
      expect(payload.error.message).toContain('supplement, food');
    });
  });

  describe('potty (#301)', () => {
    it('creates a potty log, normalizing outcome and what to canonical casing', async () => {
      mocks.prisma.pottyLog.create.mockResolvedValue({ id: 'potty-1', time: new Date('2026-07-20T10:00:00Z'), outcome: 'SUCCESS', what: 'WET', notes: null });

      const response = await POST(postRequest({ type: 'potty', outcome: 'success', what: 'wet' }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(200);
      expect(payload.data).toMatchObject({ activityType: 'potty', id: 'potty-1', details: { outcome: 'SUCCESS', what: 'WET' } });
      expect(mocks.prisma.pottyLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ outcome: 'SUCCESS', what: 'WET', babyId: 'baby-1', familyId: 'family-1' }),
      }));
    });

    it('rejects a missing outcome', async () => {
      const response = await POST(postRequest({ type: 'potty', what: 'WET' }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(400);
      expect(payload.error.code).toBe('INVALID_OUTCOME');
      expect(mocks.prisma.pottyLog.create).not.toHaveBeenCalled();
    });

    it('rejects an unknown what, listing valid values', async () => {
      const response = await POST(postRequest({ type: 'potty', outcome: 'ACCIDENT', what: 'DRY' }) as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(400);
      expect(payload.error.message).toContain('WET, DIRTY, BOTH');
      expect(mocks.prisma.pottyLog.create).not.toHaveBeenCalled();
    });

    it('never records what came out for a try with nothing (ATTEMPT)', async () => {
      mocks.prisma.pottyLog.create.mockResolvedValue({ id: 'potty-2', time: new Date('2026-07-20T10:00:00Z'), outcome: 'ATTEMPT', what: null, notes: null });

      await POST(postRequest({ type: 'potty', outcome: 'ATTEMPT', what: 'WET' }) as any, routeContext);

      expect(mocks.prisma.pottyLog.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ outcome: 'ATTEMPT', what: null }),
      }));
    });

    it('lists potty logs in GET /activities', async () => {
      mocks.prisma.pottyLog.findMany.mockResolvedValue([{
        id: 'potty-3', time: new Date('2026-07-20T10:00:00Z'), outcome: 'ACCIDENT', what: 'BOTH', notes: 'in the car', caretaker: { name: 'Jan' },
      }]);

      const response = await GET(getRequest('?type=potty') as any, routeContext);
      const payload = await json(response);

      expect(response.status).toBe(200);
      expect(payload.data.activities[0]).toMatchObject({
        activityType: 'potty', id: 'potty-3', details: { outcome: 'ACCIDENT', what: 'BOTH', notes: 'in the car' }, caretakerName: 'Jan',
      });
    });
  });
});
