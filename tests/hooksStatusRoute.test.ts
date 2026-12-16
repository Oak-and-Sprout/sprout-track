import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const delegate = () => ({ findFirst: vi.fn(), findMany: vi.fn(), count: vi.fn() });
  return {
    prisma: {
      apiKey: { findUnique: vi.fn(), update: vi.fn() },
      baby: { findFirst: vi.fn(), findUnique: vi.fn() },
      activeBreastFeed: { findUnique: vi.fn() },
      feedLog: delegate(),
      diaperLog: delegate(),
      sleepLog: delegate(),
      bathLog: delegate(),
      medicineLog: delegate(),
      pumpLog: delegate(),
      pottyLog: delegate(),
    },
  };
});

vi.mock('../app/api/db', () => ({ default: mocks.prisma }));

import { NextRequest } from 'next/server';
import { GET } from '../app/api/hooks/v1/babies/[babyId]/status/route';

const routeContext = { params: Promise.resolve({ babyId: 'baby-1' }) };

function getRequest() {
  return new NextRequest('http://localhost/api/hooks/v1/babies/baby-1/status?timezone=UTC', {
    headers: { authorization: 'Bearer st_live_test' },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.prisma.apiKey.findUnique.mockResolvedValue({
    id: `key-${crypto.randomUUID()}`, familyId: 'family-1', babyId: null,
    scopes: JSON.stringify(['read']), revoked: false, expiresAt: null,
  });
  mocks.prisma.apiKey.update.mockResolvedValue({});
  mocks.prisma.baby.findFirst.mockResolvedValue({ id: 'baby-1', familyId: 'family-1' });
  mocks.prisma.baby.findUnique.mockResolvedValue({ id: 'baby-1', firstName: 'Sam', birthDate: new Date('2025-01-01'), feedWarningTime: null, diaperWarningTime: null });
  mocks.prisma.activeBreastFeed.findUnique.mockResolvedValue(null);
  for (const d of [mocks.prisma.feedLog, mocks.prisma.diaperLog, mocks.prisma.sleepLog, mocks.prisma.bathLog, mocks.prisma.medicineLog, mocks.prisma.pumpLog, mocks.prisma.pottyLog]) {
    d.findFirst.mockResolvedValue(null);
    d.findMany.mockResolvedValue([]);
    d.count.mockResolvedValue(0);
  }
});

describe('hooks status route — potty (#301)', () => {
  it('reports the last potty event and counts today by outcome', async () => {
    const time = new Date(Date.now() - 5 * 60000);
    mocks.prisma.pottyLog.findFirst.mockResolvedValue({ id: 'potty-1', time, outcome: 'SUCCESS', what: 'WET', caretaker: { name: 'Jan' } });
    mocks.prisma.pottyLog.findMany.mockResolvedValue([{ outcome: 'SUCCESS' }, { outcome: 'SUCCESS' }, { outcome: 'ACCIDENT' }]);

    const response = await GET(getRequest() as any, routeContext);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.data.lastActivities.potty).toMatchObject({ id: 'potty-1', minutesAgo: 5, outcome: 'SUCCESS', what: 'WET', caretakerName: 'Jan' });
    expect(payload.data.dailyCounts.potty).toBe(3);
    expect(payload.data.dailyCounts.pottyByOutcome).toEqual({ SUCCESS: 2, ACCIDENT: 1 });
  });

  it('reports null and zero when no potty events exist', async () => {
    const payload = await (await GET(getRequest() as any, routeContext)).json();

    expect(payload.data.lastActivities.potty).toBeNull();
    expect(payload.data.dailyCounts.potty).toBe(0);
    expect(payload.data.dailyCounts.pottyByOutcome).toEqual({});
  });
});
