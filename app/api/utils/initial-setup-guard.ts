import { NextRequest, NextResponse } from 'next/server';
import prisma from '../db';
import { getAuthenticatedUser, ApiResponse, AuthResult } from './auth';

/**
 * Guard for the initial-setup database routes (restore-initial,
 * pre-migration-check-initial, migrate-initial). They replace or migrate the
 * whole database, so they are open only while the instance is still stock —
 * the same rule app/setup/page.tsx applies in the browser — and never in SaaS
 * mode or to setup-invite tokens.
 */

/** How long the admin who restored a backup may run the follow-up migration calls. */
const RESTORE_WINDOW_MS = 10 * 60 * 1000;

// On globalThis so every route bundle shares it.
const state = globalThis as { __initialRestore?: { caretakerId: string; at: number } };

/** Record a successful initial restore: the database is no longer stock, but this caller must still migrate it. */
export function markInitialRestore(auth: AuthResult, now: number = Date.now()): void {
  if (auth.caretakerId) state.__initialRestore = { caretakerId: auth.caretakerId, at: now };
}

function restoreWindowOpen(auth: AuthResult, now: number): boolean {
  const mark = state.__initialRestore;
  return !!mark && mark.caretakerId === auth.caretakerId && now - mark.at < RESTORE_WINDOW_MS;
}

/** Test-only: forget any recorded restore. */
export function __resetInitialRestoreForTests(): void {
  delete state.__initialRestore;
}

/** Stock = no families, or only the default "my-family" with no caretakers besides the system one. */
export async function isStockDatabase(): Promise<boolean> {
  const [families, caretakers] = await Promise.all([
    prisma.family.findMany({ select: { slug: true }, take: 2 }),
    prisma.caretaker.count({ where: { deletedAt: null, loginId: { not: '00' } } }),
  ]);
  if (families.length === 0) return true;
  return families.length === 1 && families[0].slug === 'my-family' && caretakers === 0;
}

/** Returns null when the call is allowed, otherwise the reason it is refused. */
export function decideInitialSetupAccess({
  deploymentMode,
  auth,
  isStock,
  restoreWindowOpen,
}: {
  deploymentMode: string | undefined;
  auth: AuthResult;
  isStock: boolean;
  restoreWindowOpen: boolean;
}): string | null {
  if (deploymentMode === 'saas') return 'Initial setup restore is not available in this deployment';
  if (auth.isSetupAuth) return 'Initial setup restore is not available for setup invitations';
  if (auth.isSysAdmin) return null;
  if (auth.caretakerRole !== 'ADMIN') return 'Admin access required';
  if (!isStock && !restoreWindowOpen) return 'Initial setup is already complete';
  return null;
}

export function withInitialSetupAuth<T>(
  handler: (req: NextRequest, authContext: AuthResult) => Promise<NextResponse<ApiResponse<T>>>
) {
  return async (req: NextRequest): Promise<NextResponse<ApiResponse<T | null>>> => {
    const auth = await getAuthenticatedUser(req);
    if (!auth.authenticated) {
      return NextResponse.json<ApiResponse<null>>({ success: false, error: 'Authentication required' }, { status: 401 });
    }
    // Fail closed: an unreadable database is not treated as stock
    const isStock = await isStockDatabase().catch(() => false);
    const refusal = decideInitialSetupAccess({
      deploymentMode: process.env.DEPLOYMENT_MODE,
      auth,
      isStock,
      restoreWindowOpen: restoreWindowOpen(auth, Date.now()),
    });
    if (refusal) {
      return NextResponse.json<ApiResponse<null>>({ success: false, error: refusal }, { status: 403 });
    }
    return handler(req, auth);
  };
}
