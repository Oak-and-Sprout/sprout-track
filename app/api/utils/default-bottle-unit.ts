import prisma from '../db';
import { BottleUnit, DEFAULT_BOTTLE_UNIT, normalizeBottleUnit } from '@/src/utils/defaultBottleUnit';

/** The family's default bottle unit, also used for drinks. */
export async function getDefaultBottleUnit(familyId: string): Promise<BottleUnit> {
  const settings = await prisma.settings.findFirst({ where: { familyId }, select: { defaultBottleUnit: true } });
  return normalizeBottleUnit(settings?.defaultBottleUnit) ?? DEFAULT_BOTTLE_UNIT;
}
