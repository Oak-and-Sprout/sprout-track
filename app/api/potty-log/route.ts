import { NextRequest, NextResponse } from 'next/server';
import { PottyLog } from '@prisma/client';
import prisma from '../db';
import { ApiResponse, PottyLogResponse } from '../types';
import { withAuthContext, AuthResult } from '../utils/auth';
import { toUTC, formatForResponse } from '../utils/timezone';
import { checkWritePermission } from '../utils/writeProtection';
import { parsePottyInput } from '@/src/utils/pottyLog';

// Potty training and elimination communication log (issue #301)

const toResponse = (log: PottyLog): PottyLogResponse => ({
  ...log,
  time: formatForResponse(log.time) || '',
  createdAt: formatForResponse(log.createdAt) || '',
  updatedAt: formatForResponse(log.updatedAt) || '',
  deletedAt: formatForResponse(log.deletedAt),
});

const fail = (error: string, status: number) =>
  NextResponse.json<ApiResponse<null>>({ success: false, error }, { status });

async function handlePost(req: NextRequest, authContext: AuthResult) {
  const writeCheck = checkWritePermission(authContext);
  if (!writeCheck.allowed) return writeCheck.response!;

  try {
    const { familyId, caretakerId } = authContext;
    if (!familyId) return fail('User is not associated with a family.', 403);

    const parsed = parsePottyInput(await req.json(), 'create');
    if (!parsed.ok) return fail(parsed.error, 400);
    const { babyId, time, outcome, what, notes } = parsed.data;

    const baby = await prisma.baby.findFirst({ where: { id: babyId, familyId } });
    if (!baby) return fail('Baby not found in this family.', 404);

    const log = await prisma.pottyLog.create({
      data: { babyId: babyId!, time: toUTC(time!), outcome: outcome!, what, notes, caretakerId, familyId },
    });

    return NextResponse.json<ApiResponse<PottyLogResponse>>({ success: true, data: toResponse(log) });
  } catch (error) {
    console.error('Error creating potty log:', error);
    return fail('Failed to create potty log', 500);
  }
}

async function handlePut(req: NextRequest, authContext: AuthResult) {
  const writeCheck = checkWritePermission(authContext);
  if (!writeCheck.allowed) return writeCheck.response!;

  try {
    const { familyId } = authContext;
    if (!familyId) return fail('User is not associated with a family.', 403);

    const id = new URL(req.url).searchParams.get('id');
    if (!id) return fail('Potty log ID is required', 400);

    const parsed = parsePottyInput(await req.json(), 'update');
    if (!parsed.ok) return fail(parsed.error, 400);

    const existing = await prisma.pottyLog.findFirst({ where: { id, familyId } });
    if (!existing) return fail('Potty log not found or access denied', 404);

    const { time, ...rest } = parsed.data;
    const log = await prisma.pottyLog.update({
      where: { id },
      data: { ...rest, ...(time && { time: toUTC(time) }) },
    });

    return NextResponse.json<ApiResponse<PottyLogResponse>>({ success: true, data: toResponse(log) });
  } catch (error) {
    console.error('Error updating potty log:', error);
    return fail('Failed to update potty log', 500);
  }
}

async function handleGet(req: NextRequest, authContext: AuthResult) {
  try {
    const { familyId } = authContext;
    if (!familyId) return fail('User is not associated with a family.', 403);

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    const babyId = searchParams.get('babyId');
    const startDate = searchParams.get('startDate');
    const endDate = searchParams.get('endDate');

    if (id) {
      const log = await prisma.pottyLog.findFirst({ where: { id, familyId } });
      if (!log) return fail('Potty log not found', 404);
      return NextResponse.json<ApiResponse<PottyLogResponse>>({ success: true, data: toResponse(log) });
    }

    const logs = await prisma.pottyLog.findMany({
      where: {
        familyId,
        ...(babyId && { babyId }),
        ...(startDate && endDate && { time: { gte: toUTC(startDate), lte: toUTC(endDate) } }),
      },
      orderBy: { time: 'desc' },
    });

    return NextResponse.json<ApiResponse<PottyLogResponse[]>>({ success: true, data: logs.map(toResponse) });
  } catch (error) {
    console.error('Error fetching potty logs:', error);
    return fail('Failed to fetch potty logs', 500);
  }
}

async function handleDelete(req: NextRequest, authContext: AuthResult) {
  const writeCheck = checkWritePermission(authContext);
  if (!writeCheck.allowed) return writeCheck.response!;

  try {
    const { familyId } = authContext;
    if (!familyId) return fail('User is not associated with a family.', 403);

    const id = new URL(req.url).searchParams.get('id');
    if (!id) return fail('Potty log ID is required', 400);

    const existing = await prisma.pottyLog.findFirst({ where: { id, familyId } });
    if (!existing) return fail('Potty log not found or access denied', 404);

    await prisma.pottyLog.delete({ where: { id } });
    return NextResponse.json<ApiResponse<null>>({ success: true, data: null });
  } catch (error) {
    console.error('Error deleting potty log:', error);
    return fail('Failed to delete potty log', 500);
  }
}

type Handler = (req: NextRequest, authContext: AuthResult) => Promise<NextResponse<ApiResponse<any>>>;

export const GET = withAuthContext(handleGet as Handler);
export const POST = withAuthContext(handlePost as Handler);
export const PUT = withAuthContext(handlePut as Handler);
export const DELETE = withAuthContext(handleDelete as Handler);
