import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

/**
 * The initial-setup database routes (restore-initial, pre-migration-check-initial,
 * migrate-initial) replace or migrate the whole database, so they are only
 * open while the instance is still stock (GHSA: any logged-in caretaker could
 * call restore-initial after setup).
 */

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  prisma: {
    family: { findMany: vi.fn() },
    caretaker: { count: vi.fn() },
  },
}));

vi.mock('../app/api/db', () => ({ default: mocks.prisma }));
vi.mock('../app/api/utils/auth', () => ({ getAuthenticatedUser: mocks.auth }));

import {
  decideInitialSetupAccess,
  isStockDatabase,
  markInitialRestore,
  withInitialSetupAuth,
  __resetInitialRestoreForTests,
} from '../app/api/utils/initial-setup-guard';

const admin = { authenticated: true, caretakerId: 'ct-1', caretakerRole: 'ADMIN' };
const base = { deploymentMode: 'selfhosted', auth: admin, isStock: true, restoreWindowOpen: false };

describe('decideInitialSetupAccess', () => {
  it('allows a family admin on a stock database', () => {
    expect(decideInitialSetupAccess(base)).toBeNull();
  });

  it('refuses a family admin once the database is no longer stock', () => {
    expect(decideInitialSetupAccess({ ...base, isStock: false })).toMatch(/setup/i);
  });

  it('lets the admin who just restored finish while their window is open', () => {
    expect(decideInitialSetupAccess({ ...base, isStock: false, restoreWindowOpen: true })).toBeNull();
  });

  it('refuses a non-admin caretaker even on a stock database', () => {
    const auth = { ...admin, caretakerRole: 'USER' };
    expect(decideInitialSetupAccess({ ...base, auth })).toMatch(/admin/i);
  });

  it('refuses setup-invite tokens, which carry the ADMIN role', () => {
    const auth = { authenticated: true, caretakerRole: 'ADMIN', isSetupAuth: true };
    expect(decideInitialSetupAccess({ ...base, auth })).not.toBeNull();
    expect(decideInitialSetupAccess({ ...base, auth: { ...auth, isSysAdmin: true } })).not.toBeNull();
  });

  it('allows a system administrator regardless of database state', () => {
    const auth = { authenticated: true, isSysAdmin: true };
    expect(decideInitialSetupAccess({ ...base, auth, isStock: false })).toBeNull();
  });

  it('refuses everyone in SaaS mode', () => {
    expect(decideInitialSetupAccess({ ...base, deploymentMode: 'saas' })).not.toBeNull();
    const auth = { authenticated: true, isSysAdmin: true };
    expect(decideInitialSetupAccess({ ...base, deploymentMode: 'saas', auth })).not.toBeNull();
  });
});

describe('isStockDatabase', () => {
  beforeEach(() => vi.clearAllMocks());

  it('is stock with no families', async () => {
    mocks.prisma.family.findMany.mockResolvedValue([]);
    mocks.prisma.caretaker.count.mockResolvedValue(0);
    expect(await isStockDatabase()).toBe(true);
  });

  it('is stock with only my-family and no caretakers besides the system one', async () => {
    mocks.prisma.family.findMany.mockResolvedValue([{ slug: 'my-family' }]);
    mocks.prisma.caretaker.count.mockResolvedValue(0);
    expect(await isStockDatabase()).toBe(true);
    expect(mocks.prisma.caretaker.count.mock.calls[0][0].where.loginId).toEqual({ not: '00' });
  });

  it('is not stock once a caretaker exists', async () => {
    mocks.prisma.family.findMany.mockResolvedValue([{ slug: 'my-family' }]);
    mocks.prisma.caretaker.count.mockResolvedValue(1);
    expect(await isStockDatabase()).toBe(false);
  });

  it('is not stock with a renamed or second family', async () => {
    mocks.prisma.caretaker.count.mockResolvedValue(0);
    mocks.prisma.family.findMany.mockResolvedValue([{ slug: 'smiths' }]);
    expect(await isStockDatabase()).toBe(false);
    mocks.prisma.family.findMany.mockResolvedValue([{ slug: 'my-family' }, { slug: 'smiths' }]);
    expect(await isStockDatabase()).toBe(false);
  });
});

describe('withInitialSetupAuth', () => {
  const handler = vi.fn(async () => NextResponse.json({ success: true }));
  const POST = withInitialSetupAuth(handler);
  const req = () => new NextRequest('http://localhost/api/database/restore-initial', { method: 'POST' });
  const stock = (isStock: boolean) => {
    mocks.prisma.family.findMany.mockResolvedValue(isStock ? [] : [{ slug: 'smiths' }]);
    mocks.prisma.caretaker.count.mockResolvedValue(isStock ? 0 : 2);
  };

  beforeEach(() => {
    vi.clearAllMocks();
    __resetInitialRestoreForTests();
    delete process.env.DEPLOYMENT_MODE;
  });

  it('returns 401 without authentication', async () => {
    mocks.auth.mockResolvedValue({ authenticated: false });
    expect((await POST(req())).status).toBe(401);
    expect(handler).not.toHaveBeenCalled();
  });

  it('returns 403 for a USER caretaker on a set-up instance and never runs the handler', async () => {
    mocks.auth.mockResolvedValue({ ...admin, caretakerRole: 'USER' });
    stock(false);
    expect((await POST(req())).status).toBe(403);
    expect(handler).not.toHaveBeenCalled();
  });

  it('returns 403 for a family admin on a set-up instance', async () => {
    mocks.auth.mockResolvedValue(admin);
    stock(false);
    expect((await POST(req())).status).toBe(403);
    expect(handler).not.toHaveBeenCalled();
  });

  it('runs the handler for the system caretaker on a stock instance', async () => {
    mocks.auth.mockResolvedValue(admin);
    stock(true);
    expect((await POST(req())).status).toBe(200);
    expect(handler).toHaveBeenCalledOnce();
  });

  it('lets only the restoring admin continue after the restore, and only for a while', async () => {
    stock(false);
    markInitialRestore(admin, 1_000);
    mocks.auth.mockResolvedValue(admin);
    vi.spyOn(Date, 'now').mockReturnValue(1_000 + 5 * 60_000);
    expect((await POST(req())).status).toBe(200);

    mocks.auth.mockResolvedValue({ ...admin, caretakerId: 'ct-other' });
    expect((await POST(req())).status).toBe(403);

    mocks.auth.mockResolvedValue(admin);
    vi.spyOn(Date, 'now').mockReturnValue(1_000 + 11 * 60_000);
    expect((await POST(req())).status).toBe(403);
    vi.restoreAllMocks();
  });

  it('returns 403 in SaaS mode even on a stock database', async () => {
    process.env.DEPLOYMENT_MODE = 'saas';
    mocks.auth.mockResolvedValue({ authenticated: true, isSysAdmin: true });
    stock(true);
    expect((await POST(req())).status).toBe(403);
    expect(handler).not.toHaveBeenCalled();
  });

  it('fails closed when the stock check throws', async () => {
    mocks.auth.mockResolvedValue(admin);
    mocks.prisma.family.findMany.mockRejectedValue(new Error('db down'));
    expect((await POST(req())).status).toBe(403);
    expect(handler).not.toHaveBeenCalled();
  });
});

describe('initial-setup routes use the guard', () => {
  it.each(['restore-initial', 'pre-migration-check-initial', 'migrate-initial'])('%s', async (route) => {
    const fs = await import('fs');
    const src = fs.readFileSync(`app/api/database/${route}/route.ts`, 'utf-8');
    expect(src).toMatch(/export const POST = withInitialSetupAuth\(/);
    expect(src).not.toMatch(/withAuthContext\(/);
  });
});
