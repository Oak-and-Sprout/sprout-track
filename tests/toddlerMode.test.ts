import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { NextRequest } from 'next/server';
import { DEFAULT_ACTIVITY_TILE_ORDER } from '../src/utils/activityTileOrder';
import { TODDLER_HIDDEN_TILES, isTileHiddenForBaby, isValidToddlerMode } from '../src/utils/toddlerMode';

/**
 * Toddler Mode (#301): a per-baby switch that hides the diaper, pump and
 * bottle/breast feed tiles on the log-entry screen.
 */

const mocks = vi.hoisted(() => ({
  prisma: {
    baby: { findFirst: vi.fn(), update: vi.fn(), create: vi.fn() },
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

import { PUT, POST } from '../app/api/baby/route';

describe('isTileHiddenForBaby', () => {
  it('hides diaper, pump and feed for a baby in Toddler Mode', () => {
    const toddler = { toddlerMode: true };
    expect(DEFAULT_ACTIVITY_TILE_ORDER.filter(tile => isTileHiddenForBaby(tile, toddler)).sort())
      .toEqual(['diaper', 'feed', 'pump']);
  });

  it('hides nothing when Toddler Mode is off or unknown', () => {
    for (const baby of [{ toddlerMode: false }, { toddlerMode: null }, {}, null, undefined]) {
      expect(DEFAULT_ACTIVITY_TILE_ORDER.some(tile => isTileHiddenForBaby(tile, baby))).toBe(false);
    }
  });

  it('only names tiles that exist', () => {
    for (const tile of TODDLER_HIDDEN_TILES) {
      expect(DEFAULT_ACTIVITY_TILE_ORDER).toContain(tile);
    }
  });
});

describe('toddlerMode column', () => {
  it('is a defaulted Baby column that backup restore converts to a boolean', () => {
    const schema = readFileSync('prisma/schema.prisma', 'utf8');
    const backup = readFileSync('app/api/utils/db-backup.ts', 'utf8');

    expect(schema).toMatch(/toddlerMode\s+Boolean\s+@default\(false\)/);
    expect(backup).toMatch(/Baby: \[[^\]]*'toddlerMode'/);
  });
});

describe('isValidToddlerMode', () => {
  it('accepts a boolean or a missing value', () => {
    expect(isValidToddlerMode(true)).toBe(true);
    expect(isValidToddlerMode(false)).toBe(true);
    expect(isValidToddlerMode(undefined)).toBe(true);
  });

  it('rejects anything else', () => {
    for (const value of ['true', 1, 0, null, {}]) {
      expect(isValidToddlerMode(value)).toBe(false);
    }
  });
});

function request(method: 'PUT' | 'POST', body: unknown) {
  return new NextRequest('http://localhost/api/baby', {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const savedBaby = (data: Record<string, unknown>) => ({
  id: 'baby-1', familyId: 'fam-1', firstName: 'Ada', lastName: 'L', birthDate: new Date('2024-01-01'),
  createdAt: new Date(), updatedAt: new Date(), deletedAt: null, toddlerMode: false, ...data,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.prisma.baby.findFirst.mockResolvedValue(savedBaby({}));
  mocks.prisma.baby.update.mockImplementation(({ data }: { data: Record<string, unknown> }) => Promise.resolve(savedBaby(data)));
  mocks.prisma.baby.create.mockImplementation(({ data }: { data: Record<string, unknown> }) => Promise.resolve(savedBaby(data)));
});

describe('PUT /api/baby', () => {
  it('saves Toddler Mode', async () => {
    const response = await PUT(request('PUT', { id: 'baby-1', toddlerMode: true }));

    expect(response.status).toBe(200);
    expect(mocks.prisma.baby.update.mock.calls[0][0].data).toMatchObject({ toddlerMode: true });
    expect((await response.json()).data.toddlerMode).toBe(true);
  });

  it('refuses a Toddler Mode that is not a boolean', async () => {
    const response = await PUT(request('PUT', { id: 'baby-1', toddlerMode: 'yes' }));

    expect(response.status).toBe(400);
    expect(mocks.prisma.baby.update).not.toHaveBeenCalled();
  });
});

describe('POST /api/baby', () => {
  it('refuses a Toddler Mode that is not a boolean', async () => {
    const response = await POST(request('POST', {
      firstName: 'Ada', lastName: 'L', birthDate: '2024-01-01T00:00:00.000Z', toddlerMode: 'yes',
    }));

    expect(response.status).toBe(400);
    expect(mocks.prisma.baby.create).not.toHaveBeenCalled();
  });
});
