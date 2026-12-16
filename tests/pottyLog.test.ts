import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { parsePottyInput, POTTY_OUTCOMES, POTTY_WHATS } from '../src/utils/pottyLog';
import { DEFAULT_ACTIVITY_TILE_ORDER, mergeMissingActivityTiles } from '../src/utils/activityTileOrder';

/**
 * Potty log (#301): a new activity for potty training and elimination
 * communication. Each entry has a time, an outcome (in the potty, an
 * accident, or a try with nothing), what came out, and notes.
 */

const mocks = vi.hoisted(() => ({
  prisma: {
    baby: { findFirst: vi.fn() },
    pottyLog: { create: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), update: vi.fn(), delete: vi.fn() },
  },
}));

vi.mock('../app/api/db', () => ({ default: mocks.prisma }));
vi.mock('../app/api/utils/auth', () => ({
  withAuthContext: (handler: (req: NextRequest, ctx: unknown) => unknown) => (req: NextRequest) =>
    handler(req, { authenticated: true, familyId: 'fam-1', caretakerId: 'ct-1' }),
}));
vi.mock('../app/api/utils/writeProtection', () => ({
  checkWritePermission: () => ({ allowed: true }),
}));

import { POST, PUT, GET, DELETE } from '../app/api/potty-log/route';
import { getActivityVariant } from '../src/components/ui/activity-tile/activity-tile-utils';
import { getActivityEndpoint } from '../src/components/Timeline/utils';

const TIME = '2026-12-10T09:30:00.000Z';

describe('parsePottyInput', () => {
  it('accepts a full new entry and keeps only known fields', () => {
    const result = parsePottyInput(
      { babyId: 'baby-1', time: TIME, outcome: 'SUCCESS', what: 'WET', notes: 'after nap', familyId: 'evil', caretakerId: 'evil' },
      'create',
    );
    expect(result).toEqual({
      ok: true,
      data: { babyId: 'baby-1', time: TIME, outcome: 'SUCCESS', what: 'WET', notes: 'after nap' },
    });
  });

  it('drops what for a try with nothing', () => {
    const result = parsePottyInput({ babyId: 'baby-1', time: TIME, outcome: 'ATTEMPT', what: 'WET' }, 'create');
    expect(result.ok && result.data.what).toBeNull();
  });

  it('rejects a missing or unknown outcome, an unknown what, and a missing baby or time', () => {
    const base = { babyId: 'baby-1', time: TIME, outcome: 'SUCCESS' };
    for (const body of [
      { ...base, outcome: undefined },
      { ...base, outcome: 'MAYBE' },
      { ...base, what: 'SOMETIMES' },
      { ...base, babyId: undefined },
      { ...base, time: undefined },
      null,
    ]) {
      expect(parsePottyInput(body, 'create').ok).toBe(false);
    }
  });

  it('allows a partial update but never a change of baby', () => {
    expect(parsePottyInput({ notes: 'dry all morning', babyId: 'other' }, 'update')).toEqual({
      ok: true,
      data: { notes: 'dry all morning' },
    });
  });

  it('lists every outcome and what value the database allows', () => {
    expect(POTTY_OUTCOMES).toEqual(['SUCCESS', 'ACCIDENT', 'ATTEMPT']);
    expect(POTTY_WHATS).toEqual(['WET', 'DIRTY', 'BOTH']);
  });
});

function request(method: string, body?: unknown, query = '') {
  return new NextRequest(`http://localhost/api/potty-log${query}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const savedLog = (data: Record<string, unknown>) => ({
  id: 'potty-1', babyId: 'baby-1', familyId: 'fam-1', caretakerId: 'ct-1', time: new Date(TIME),
  outcome: 'SUCCESS', what: 'WET', notes: null, createdAt: new Date(), updatedAt: new Date(), deletedAt: null, ...data,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.prisma.baby.findFirst.mockImplementation(({ where }: { where: { id: string; familyId: string } }) =>
    Promise.resolve(where.id === 'baby-1' && where.familyId === 'fam-1' ? { id: 'baby-1' } : null));
  mocks.prisma.pottyLog.create.mockImplementation(({ data }: { data: Record<string, unknown> }) => Promise.resolve(savedLog(data)));
  mocks.prisma.pottyLog.update.mockImplementation(({ data }: { data: Record<string, unknown> }) => Promise.resolve(savedLog(data)));
  mocks.prisma.pottyLog.findFirst.mockImplementation(({ where }: { where: { id: string; familyId: string } }) =>
    Promise.resolve(where.id === 'potty-1' && where.familyId === 'fam-1' ? savedLog({}) : null));
  mocks.prisma.pottyLog.findMany.mockResolvedValue([savedLog({})]);
  mocks.prisma.pottyLog.delete.mockResolvedValue(savedLog({}));
});

describe('POST /api/potty-log', () => {
  it('saves an entry for a baby of the family, with family and caretaker from the session', async () => {
    const response = await POST(request('POST', { babyId: 'baby-1', time: TIME, outcome: 'ACCIDENT', what: 'DIRTY', familyId: 'other-fam' }));

    expect(response.status).toBe(200);
    expect(mocks.prisma.pottyLog.create.mock.calls[0][0].data).toMatchObject({
      babyId: 'baby-1', outcome: 'ACCIDENT', what: 'DIRTY', familyId: 'fam-1', caretakerId: 'ct-1',
    });
    expect((await response.json()).data.time).toBe(TIME);
  });

  it('refuses a baby of another family', async () => {
    const response = await POST(request('POST', { babyId: 'other-baby', time: TIME, outcome: 'SUCCESS' }));

    expect(response.status).toBe(404);
    expect(mocks.prisma.pottyLog.create).not.toHaveBeenCalled();
  });

  it('refuses an unknown outcome', async () => {
    const response = await POST(request('POST', { babyId: 'baby-1', time: TIME, outcome: 'MAYBE' }));

    expect(response.status).toBe(400);
    expect(mocks.prisma.pottyLog.create).not.toHaveBeenCalled();
  });
});

describe('PUT /api/potty-log', () => {
  it('updates an entry of the family', async () => {
    const response = await PUT(request('PUT', { outcome: 'ATTEMPT', what: 'WET' }, '?id=potty-1'));

    expect(response.status).toBe(200);
    expect(mocks.prisma.pottyLog.update.mock.calls[0][0]).toMatchObject({
      where: { id: 'potty-1' },
      data: { outcome: 'ATTEMPT', what: null },
    });
  });

  it('refuses an entry of another family', async () => {
    const response = await PUT(request('PUT', { notes: 'x' }, '?id=other'));

    expect(response.status).toBe(404);
    expect(mocks.prisma.pottyLog.update).not.toHaveBeenCalled();
  });
});

describe('GET and DELETE /api/potty-log', () => {
  it('lists only the family entries for a baby', async () => {
    const response = await GET(request('GET', undefined, '?babyId=baby-1'));

    expect(response.status).toBe(200);
    expect(mocks.prisma.pottyLog.findMany.mock.calls[0][0].where).toMatchObject({ babyId: 'baby-1', familyId: 'fam-1' });
  });

  it('deletes only an entry of the family', async () => {
    expect((await DELETE(request('DELETE', undefined, '?id=other'))).status).toBe(404);
    expect(mocks.prisma.pottyLog.delete).not.toHaveBeenCalled();

    expect((await DELETE(request('DELETE', undefined, '?id=potty-1'))).status).toBe(200);
    expect(mocks.prisma.pottyLog.delete).toHaveBeenCalledWith({ where: { id: 'potty-1' } });
  });
});

describe('potty entries in tiles and the timeline', () => {
  const entry = { id: 'potty-1', time: TIME, outcome: 'SUCCESS', what: 'WET', notes: null };

  it('is recognised as potty, not as a diaper or the default tile', () => {
    expect(getActivityVariant(entry as never)).toBe('potty');
    expect(getActivityEndpoint(entry as never)).toBe('potty-log');
  });

  it('adds the Potty tile last, so saved tile orders keep their place', () => {
    expect(DEFAULT_ACTIVITY_TILE_ORDER.at(-1)).toBe('potty');
    const savedBeforePotty = DEFAULT_ACTIVITY_TILE_ORDER.filter(tile => tile !== 'potty');
    expect(mergeMissingActivityTiles({ order: [...savedBeforePotty], visible: [...savedBeforePotty] }).order.at(-1)).toBe('potty');
  });
});
