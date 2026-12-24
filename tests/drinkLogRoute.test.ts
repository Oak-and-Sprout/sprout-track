import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  auth: { authenticated: true, familyId: 'family-1' as string | null, caretakerId: 'caretaker-1' },
  prisma: {
    baby: { findFirst: vi.fn() },
    settings: { findFirst: vi.fn() },
    drinkLog: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
  },
}));

vi.mock('../app/api/db', () => ({ default: mocks.prisma }));
vi.mock('../app/api/utils/auth', () => ({
  withAuthContext: (handler: (request: Request, auth: unknown) => Promise<Response>) => (request: Request) => handler(request, mocks.auth),
}));
vi.mock('../app/api/utils/writeProtection', () => ({ checkWritePermission: () => ({ allowed: true }) }));

import { DELETE, GET, POST, PUT } from '../app/api/drink-log/route';

const { drinkLog, baby, settings } = mocks.prisma;
const row = { id: 'drink-1', babyId: 'baby-1', familyId: 'family-1', caretakerId: 'caretaker-1', time: new Date('2026-12-01T10:00:00Z'), drinkType: 'Water', drinkAmount: 60, unitAbbr: 'ML', notes: null, createdAt: new Date(), updatedAt: new Date(), deletedAt: null };

async function call(handler: (request: any) => Promise<Response>, query = '', method = 'GET', body?: unknown) {
  const response = await handler(new Request(`http://localhost/api/drink-log${query}`, { method, ...(body !== undefined && { body: JSON.stringify(body) }) }));
  return { status: response.status, body: (await response.json()) as Record<string, any> };
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.familyId = 'family-1';
  baby.findFirst.mockResolvedValue({ id: 'baby-1' });
  settings.findFirst.mockResolvedValue({ defaultBottleUnit: 'ML' });
  drinkLog.findFirst.mockResolvedValue(row);
  drinkLog.findMany.mockResolvedValue([]);
  drinkLog.create.mockImplementation(async ({ data }: any) => ({ ...row, ...data }));
  drinkLog.update.mockImplementation(async ({ data }: any) => ({ ...row, ...data }));
});

describe('drink log route (#332)', () => {
  it('creates a drink in the family of the login, ignoring a family sent along', async () => {
    const { status, body } = await call(POST, '', 'POST', { babyId: 'baby-1', time: '2026-12-01T10:00:00Z', drinkType: 'tea', drinkAmount: 80, familyId: 'family-2', caretakerId: 'other' });
    expect(status).toBe(200);
    expect(body.data).toMatchObject({ drinkType: 'Tea', drinkAmount: 80, unitAbbr: 'ML' });
    expect(baby.findFirst).toHaveBeenCalledWith({ where: { id: 'baby-1', familyId: 'family-1' } });
    expect(drinkLog.create.mock.calls[0][0].data).toMatchObject({ familyId: 'family-1', caretakerId: 'caretaker-1' });
  });

  it.each([
    [{ time: '2026-12-01T10:00:00Z', drinkType: 'Tea' }],
    [{ babyId: 'baby-1', time: 'yesterday', drinkType: 'Tea' }],
    [{ babyId: 'baby-1', time: '2026-12-01T10:00:00Z' }],
    [null],
  ])('rejects %j with 400', async (body) => {
    expect((await call(POST, '', 'POST', body)).status).toBe(400);
    expect(drinkLog.create).not.toHaveBeenCalled();
  });

  it('answers 404 for a baby or drink of another family', async () => {
    baby.findFirst.mockResolvedValue(null);
    drinkLog.findFirst.mockResolvedValue(null);
    expect((await call(POST, '', 'POST', { babyId: 'baby-2', time: '2026-12-01T10:00:00Z', drinkType: 'Tea' })).status).toBe(404);
    expect((await call(PUT, '?id=drink-2', 'PUT', { drinkType: 'Tea' })).status).toBe(404);
    expect((await call(DELETE, '?id=drink-2', 'DELETE')).status).toBe(404);
    expect((await call(GET, '?id=drink-2')).status).toBe(404);
    expect(drinkLog.findFirst).toHaveBeenCalledWith({ where: { id: 'drink-2', familyId: 'family-1' } });
    expect(drinkLog.update).not.toHaveBeenCalled();
    expect(drinkLog.delete).not.toHaveBeenCalled();
  });

  it('updates only what is sent and never moves a drink to another baby', async () => {
    const { status } = await call(PUT, '?id=drink-1', 'PUT', { drinkAmount: null, babyId: 'baby-2', familyId: 'family-2' });
    expect(status).toBe(200);
    expect(drinkLog.update).toHaveBeenCalledWith({ where: { id: 'drink-1' }, data: { drinkAmount: null, unitAbbr: null } });
  });

  it('lists drinks and custom names within the family', async () => {
    await call(GET, '?babyId=baby-1');
    expect(drinkLog.findMany.mock.calls[0][0].where).toEqual({ familyId: 'family-1', babyId: 'baby-1' });
    drinkLog.findMany.mockResolvedValue([{ drinkType: 'Broth' }, { drinkType: 'Water' }]);
    const { body } = await call(GET, '?drinkTypes=true');
    expect(body.data).toEqual(['Broth']);
    expect(drinkLog.findMany.mock.calls[1][0].where).toEqual({ familyId: 'family-1' });
  });

  it('refuses a login without a family', async () => {
    mocks.auth.familyId = null;
    expect((await call(GET)).status).toBe(403);
    expect(drinkLog.findMany).not.toHaveBeenCalled();
  });
});
