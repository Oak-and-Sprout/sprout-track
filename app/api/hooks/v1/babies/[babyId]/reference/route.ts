import { NextRequest } from 'next/server';
import prisma from '../../../../../db';
import { withApiKeyAuth, ApiKeyContext, validateBabyAccess } from '../../../auth';
import { checkRateLimit } from '../../../rate-limiter';
import { hookSuccess, hookError } from '../../../response';
import { BATH_TYPES, DIAPER_COLORS, DIAPER_CONDITIONS, POTTY_OUTCOMES, POTTY_WHATS, SLEEP_QUALITIES } from '../../../field-values';
import { normalizeDoseMinTime } from '../../../dose-min-time';
import { DEFAULT_SLEEP_LOCATIONS } from '@/src/constants/sleepLocations';
import { applyLocationOrder } from '@/src/utils/sleepLocationUtils';
import { FOOD_ENJOYMENT_VALUES } from '@/src/utils/foodLogUtils';

const VALID_TYPES = [
  'medicines', 'supplements', 'sleep-locations', 'play-categories', 'feed-types',
  'diaper-conditions', 'diaper-colors', 'sleep-qualities', 'bath-types', 'units',
  'foods', 'food-enjoyments', 'potty-outcomes', 'potty-what',
] as const;
type RefType = typeof VALID_TYPES[number];

const FEED_TYPES = [
  { value: 'BREAST', description: 'Breastfeeding' },
  { value: 'BOTTLE', description: 'Bottle (specify bottleType separately)' },
  { value: 'SOLIDS', description: 'Solid food (legacy; stored as a food entry, prefer activity type "food")' },
  { value: 'formula', description: 'Formula bottle (auto-sets BOTTLE + formula)' },
  { value: 'breast milk', description: 'Pumped breast milk bottle' },
  { value: 'milk', description: 'Milk bottle' },
  { value: 'other', description: 'Other bottle type' },
];

async function getMedicines(familyId: string, isSupplement: boolean = false) {
  const medicines = await prisma.medicine.findMany({
    where: { familyId, deletedAt: null, active: true, isSupplement },
    select: { id: true, name: true, typicalDoseSize: true, unitAbbr: true, doseMinTime: true, isSupplement: true },
    orderBy: { name: 'asc' },
  });
  return medicines.map((medicine) => ({ ...medicine, doseMinTime: normalizeDoseMinTime(medicine.doseMinTime) }));
}

// Dedup key that ignores case and underscore/space differences, so a legacy
// enum token like "CAR_SEAT" collapses onto its display string "Car Seat".
function sleepLocationDedupKey(loc: string): string {
  return loc.toLowerCase().replace(/[\s_]+/g, '');
}

// A "display-cased" value is the kind the app shows in the UI: mixed case,
// no underscores — preferred over an ALL_CAPS/underscore legacy token when
// both collapse to the same dedup key.
function isDisplayCased(loc: string): boolean {
  return !loc.includes('_') && /[a-z]/.test(loc);
}

async function getSleepLocations(babyId: string, familyId: string) {
  const customLocations = await prisma.sleepLog.findMany({
    where: { babyId, deletedAt: null, location: { not: null } },
    select: { location: true },
    distinct: ['location'],
  });
  const custom = customLocations.map((l) => l.location).filter(Boolean) as string[];
  const combined = [...DEFAULT_SLEEP_LOCATIONS, ...custom];
  const seen = new Map<string, string>();
  for (const loc of combined) {
    const key = sleepLocationDedupKey(loc);
    const existing = seen.get(key);
    if (!existing || (!isDisplayCased(existing) && isDisplayCased(loc))) {
      seen.set(key, loc);
    }
  }

  // Order after dedup, so a saved order naming a collapsed legacy token
  // (e.g. "CAR_SEAT") can't resurrect it alongside its display form.
  const names = Array.from(seen.values());
  const settings = await prisma.settings.findFirst({
    where: { familyId },
    orderBy: { updatedAt: 'desc' },
  });
  let locationOrder: string[] = [];
  const raw = (settings as unknown as { sleepLocationSettings?: string } | null)?.sleepLocationSettings;
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as { locationOrder?: unknown };
      if (Array.isArray(parsed.locationOrder)) {
        locationOrder = parsed.locationOrder.filter((n): n is string => typeof n === 'string');
      }
    } catch {
      // ignore malformed settings
    }
  }

  return applyLocationOrder(
    names.map((name) => ({ name, count: 0, isDefault: false, hidden: false })),
    locationOrder,
  ).map((s) => s.name);
}

// The family's food catalog (what POST type "food" matches foodName against)
async function getFoods(familyId: string) {
  return prisma.food.findMany({
    where: { familyId, deletedAt: null },
    select: { id: true, name: true, commonAllergen: true, notes: true },
    orderBy: { name: 'asc' },
  });
}

async function getUnits() {
  return prisma.unit.findMany({
    select: { unitAbbr: true, unitName: true },
    orderBy: { unitAbbr: 'asc' },
  });
}

async function getPlayCategories(babyId: string, playType?: string) {
  const where: any = { babyId, deletedAt: null, activities: { not: null } };
  if (playType) where.type = playType;

  const rows = await prisma.playLog.findMany({
    where,
    select: { activities: true },
    distinct: ['activities'],
  });
  return rows.map((r) => r.activities).filter(Boolean) as string[];
}

async function handleGet(req: NextRequest, ctx: ApiKeyContext, routeContext: any) {
  const rl = await checkRateLimit(ctx.keyId, 'GET');
  if (!rl.allowed) return rl.response!;

  const params = await routeContext.params;
  const babyId = params.babyId;
  const access = await validateBabyAccess(babyId, ctx);
  if (!access.valid) return access.error!;

  const url = new URL(req.url);
  const typeParam = url.searchParams.get('type') as RefType | null;
  const playType = url.searchParams.get('playType') || undefined;

  if (typeParam && !VALID_TYPES.includes(typeParam)) {
    return hookError('INVALID_REF_TYPE', `Unknown reference type: '${typeParam}'. Valid types: ${VALID_TYPES.join(', ')}`, 400, rl.headers);
  }

  const data: any = {};

  if (!typeParam || typeParam === 'medicines') {
    data.medicines = await getMedicines(ctx.familyId, false);
  }
  if (!typeParam || typeParam === 'supplements') {
    data.supplements = await getMedicines(ctx.familyId, true);
  }
  if (!typeParam || typeParam === 'sleep-locations') {
    data.sleepLocations = await getSleepLocations(babyId, ctx.familyId);
  }
  if (!typeParam || typeParam === 'play-categories') {
    data.playCategories = await getPlayCategories(babyId, playType);
  }
  if (!typeParam || typeParam === 'feed-types') {
    data.feedTypes = FEED_TYPES;
  }
  if (!typeParam || typeParam === 'diaper-conditions') {
    data.diaperConditions = DIAPER_CONDITIONS;
  }
  if (!typeParam || typeParam === 'diaper-colors') {
    data.diaperColors = DIAPER_COLORS;
  }
  if (!typeParam || typeParam === 'sleep-qualities') {
    data.sleepQualities = SLEEP_QUALITIES;
  }
  if (!typeParam || typeParam === 'bath-types') {
    data.bathTypes = BATH_TYPES;
  }
  if (!typeParam || typeParam === 'units') {
    data.units = await getUnits();
  }
  if (!typeParam || typeParam === 'foods') {
    data.foods = await getFoods(ctx.familyId);
  }
  if (!typeParam || typeParam === 'food-enjoyments') {
    data.foodEnjoyments = FOOD_ENJOYMENT_VALUES;
  }
  if (!typeParam || typeParam === 'potty-outcomes') {
    data.pottyOutcomes = POTTY_OUTCOMES;
  }
  if (!typeParam || typeParam === 'potty-what') {
    data.pottyWhat = POTTY_WHATS;
  }

  return hookSuccess(data, { familyId: ctx.familyId, babyId }, rl.headers);
}

export const GET = withApiKeyAuth(handleGet, 'read');
