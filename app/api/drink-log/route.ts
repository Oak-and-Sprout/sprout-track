import { NextRequest, NextResponse } from 'next/server';
import type { DrinkLog } from '@prisma/client';
import prisma from '../db';
import { ApiResponse, DrinkLogResponse } from '../types';
import { withAuthContext, AuthResult } from '../utils/auth';
import { toUTC, formatForResponse } from '../utils/timezone';
import { checkWritePermission } from '../utils/writeProtection';
import { getDefaultBottleUnit } from '../utils/default-bottle-unit';
import { customDrinkTypes, parseDrinkFields } from '@/src/utils/drinkLog';

// Drinks that aren't milk feeds: water, tea, juice or the family's own (issue #332)

const toResponse = (log: DrinkLog): DrinkLogResponse => ({
  ...log,
  time: formatForResponse(log.time) || '',
  createdAt: formatForResponse(log.createdAt) || '',
  updatedAt: formatForResponse(log.updatedAt) || '',
  deletedAt: formatForResponse(log.deletedAt),
});

const fail = (error: string, status: number) =>
  NextResponse.json<ApiResponse<null>>({ success: false, error }, { status });

// A body that isn't a JSON object fails the field checks instead of throwing
async function readBody(req: NextRequest): Promise<Record<string, unknown>> {
  const body = await req.json().catch(() => null);
  return body && typeof body === 'object' ? body : {};
}

const isValidTime = (value: unknown): value is string =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value));

async function handlePost(req: NextRequest, authContext: AuthResult) {
  const writeCheck = checkWritePermission(authContext);
  if (!writeCheck.allowed) return writeCheck.response!;

  try {
    const { familyId, caretakerId } = authContext;
    if (!familyId) return fail('User is not associated with a family.', 403);

    const body = await readBody(req);
    if (typeof body.babyId !== 'string' || !body.babyId) return fail('Baby is required', 400);
    if (!isValidTime(body.time)) return fail('Invalid time', 400);
    const parsed = parseDrinkFields(body, await getDefaultBottleUnit(familyId));
    if (!parsed.ok) return fail(parsed.error, 400);
    const { babyId, time } = body;

    const baby = await prisma.baby.findFirst({ where: { id: babyId, familyId } });
    if (!baby) return fail('Baby not found in this family.', 404);

    const log = await prisma.drinkLog.create({
      data: { ...parsed.data, drinkType: parsed.data.drinkType!, babyId, time: toUTC(time), caretakerId, familyId },
    });

    return NextResponse.json<ApiResponse<DrinkLogResponse>>({ success: true, data: toResponse(log) });
  } catch (error) {
    console.error('Error creating drink log:', error);
    return fail('Failed to create drink log', 500);
  }
}

async function handlePut(req: NextRequest, authContext: AuthResult) {
  const writeCheck = checkWritePermission(authContext);
  if (!writeCheck.allowed) return writeCheck.response!;

  try {
    const { familyId } = authContext;
    if (!familyId) return fail('User is not associated with a family.', 403);

    const id = new URL(req.url).searchParams.get('id');
    if (!id) return fail('Drink log ID is required', 400);

    const body = await readBody(req);
    if (body.time !== undefined && !isValidTime(body.time)) return fail('Invalid time', 400);

    const existing = await prisma.drinkLog.findFirst({ where: { id, familyId } });
    if (!existing) return fail('Drink log not found or access denied', 404);

    const parsed = parseDrinkFields(body, await getDefaultBottleUnit(familyId), existing);
    if (!parsed.ok) return fail(parsed.error, 400);

    const log = await prisma.drinkLog.update({
      where: { id },
      data: { ...parsed.data, ...(isValidTime(body.time) && { time: toUTC(body.time) }) },
    });

    return NextResponse.json<ApiResponse<DrinkLogResponse>>({ success: true, data: toResponse(log) });
  } catch (error) {
    console.error('Error updating drink log:', error);
    return fail('Failed to update drink log', 500);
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

    if (searchParams.get('drinkTypes') === 'true') {
      const rows = await prisma.drinkLog.findMany({ where: { familyId }, distinct: ['drinkType'], select: { drinkType: true }, orderBy: { drinkType: 'asc' } });
      return NextResponse.json<ApiResponse<string[]>>({ success: true, data: customDrinkTypes(rows.map((row) => row.drinkType)) });
    }

    if (id) {
      const log = await prisma.drinkLog.findFirst({ where: { id, familyId } });
      if (!log) return fail('Drink log not found', 404);
      return NextResponse.json<ApiResponse<DrinkLogResponse>>({ success: true, data: toResponse(log) });
    }

    const logs = await prisma.drinkLog.findMany({
      where: {
        familyId,
        ...(babyId && { babyId }),
        ...(startDate && endDate && { time: { gte: toUTC(startDate), lte: toUTC(endDate) } }),
      },
      orderBy: { time: 'desc' },
    });

    return NextResponse.json<ApiResponse<DrinkLogResponse[]>>({ success: true, data: logs.map(toResponse) });
  } catch (error) {
    console.error('Error fetching drink logs:', error);
    return fail('Failed to fetch drink logs', 500);
  }
}

async function handleDelete(req: NextRequest, authContext: AuthResult) {
  const writeCheck = checkWritePermission(authContext);
  if (!writeCheck.allowed) return writeCheck.response!;

  try {
    const { familyId } = authContext;
    if (!familyId) return fail('User is not associated with a family.', 403);

    const id = new URL(req.url).searchParams.get('id');
    if (!id) return fail('Drink log ID is required', 400);

    const existing = await prisma.drinkLog.findFirst({ where: { id, familyId } });
    if (!existing) return fail('Drink log not found or access denied', 404);

    await prisma.drinkLog.delete({ where: { id } });
    return NextResponse.json<ApiResponse<null>>({ success: true, data: null });
  } catch (error) {
    console.error('Error deleting drink log:', error);
    return fail('Failed to delete drink log', 500);
  }
}

type Handler = (req: NextRequest, authContext: AuthResult) => Promise<NextResponse<ApiResponse<any>>>;

export const GET = withAuthContext(handleGet as Handler);
export const POST = withAuthContext(handlePost as Handler);
export const PUT = withAuthContext(handlePut as Handler);
export const DELETE = withAuthContext(handleDelete as Handler);
