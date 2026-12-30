import { NextRequest, NextResponse } from 'next/server';
import prisma from '../../../../db';
import { ApiResponse, MonthlyReport, GrowthMetric, GrowthChartData, GrowthChartPoint } from '../../../../types';
import { withAuthContext, AuthResult } from '../../../../utils/auth';
import { formatForResponse } from '../../../../utils/timezone';
import { toCdcWeightKg, fromCdcWeightKg } from '@/src/utils/weightUnits';
import { isDirtyDiaper } from '@/src/utils/diaperStats';
import { calculateGrowthAgeMonths, effectiveGrowthStandard } from '@/src/utils/growthStandard';
import {
  buildGrowthReferenceChartPoints,
  createGrowthReferenceSegments,
  resolveGrowthReference,
  type GrowthReferenceMeasurement,
  type GrowthReferenceSegment,
} from '@/src/utils/growthReferences';
import { groupBreastFeedSessions, SESSION_TOLERANCE_MS } from '../../../../../../src/utils/feedSessionUtils';
import { aggregateSolids } from '../../../../../../src/utils/feedStatsUtils';
import {
  buildNewFoodsForRange,
  computeFoodProgress,
  deriveAllergens,
  deriveFeedAllergens,
  mergeAllergens,
} from '../../../../../../src/utils/foodLogUtils';
import {
  calculateZScore,
  zScoreToPercentile,
  ageInMonthsAndDays,
  getTrend,
  getMonthRange,
  getDaysInMonth,
  getEffectiveDays,
  isAbnormalColor,
  normalizeLocation,
} from '../../../../../../src/components/Reports/MonthlyReportCard/monthly-report-card.helpers';

/**
 * Parse babyId and yearMonth from the URL path.
 * Expected pattern: /api/babies/{babyId}/report/{yearMonth}
 */
function parseParams(req: NextRequest): { babyId: string; year: number; month: number } | null {
  const url = new URL(req.url);
  const segments = url.pathname.split('/');
  // Find "babies" segment, then babyId is next, then "report", then yearMonth
  const babiesIdx = segments.indexOf('babies');
  if (babiesIdx === -1 || babiesIdx + 3 >= segments.length) return null;
  const babyId = segments[babiesIdx + 1];
  const yearMonth = segments[babiesIdx + 3];
  const match = yearMonth.match(/^(\d{4})-(\d{2})$/);
  if (!match) return null;
  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  if (month < 1 || month > 12) return null;
  return { babyId, year, month };
}

async function handleGet(req: NextRequest, authContext: AuthResult): Promise<NextResponse<ApiResponse<MonthlyReport>>> {
  const { familyId: userFamilyId } = authContext;
  if (!userFamilyId) {
    return NextResponse.json<ApiResponse<any>>({ success: false, error: 'User is not associated with a family.' }, { status: 403 });
  }

  const params = parseParams(req);
  if (!params) {
    return NextResponse.json<ApiResponse<any>>({ success: false, error: 'Invalid URL. Expected /api/babies/{babyId}/report/{YYYY-MM}' }, { status: 400 });
  }

  const { babyId, year, month } = params;

  // Verify baby belongs to the user's family
  const baby = await prisma.baby.findFirst({
    where: { id: babyId, familyId: userFamilyId, deletedAt: null },
  });
  if (!baby) {
    return NextResponse.json<ApiResponse<any>>({ success: false, error: 'Baby not found.' }, { status: 404 });
  }

  const { start, end } = getMonthRange(year, month);
  const daysInMonth = getDaysInMonth(year, month);
  const now = new Date();
  const isCurrentMonth = now.getFullYear() === year && now.getMonth() + 1 === month;
  const effectiveDays = getEffectiveDays(year, month, baby.birthDate, now);

  // Also get date range for previous month (for deltas)
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  const prevRange = getMonthRange(prevYear, prevMonth);
  const prevEffectiveDays = getEffectiveDays(prevYear, prevMonth, baby.birthDate, now);

  // Calculate age at end of month
  const birthDate = new Date(baby.birthDate);
  const endOfMonth = isCurrentMonth ? now : end;
  const age = ageInMonthsAndDays(birthDate, endOfMonth);

  // ─── Run all queries in parallel ───
  const baseWhere = { babyId, familyId: userFamilyId, deletedAt: null };

  const [
    // Growth: latest measurement per type this month + previous month
    weightThisMonth,
    weightPrevMonth,
    lengthThisMonth,
    lengthPrevMonth,
    headThisMonth,
    headPrevMonth,
    allWeights,
    allLengths,
    allHeadCircumferences,
    // Feeding
    feedLogs,
    prevFeedLogs,
    // Sleep
    sleepLogs,
    // Diapers
    diaperLogs,
    // Activity
    playLogs,
    prevPlayLogs,
    bathLogs,
    // Milestones
    milestones,
    // Medicine / Supplements
    medicineLogs,
    vaccines,
    // Foods & allergens (all-time — first tries and the static allergen profile)
    allFoodLogs,
    allFoods,
    manualAllergens,
    reactionFeedLogs,
    // All log counts for days tracked + caretaker activity
    feedDates,
    sleepDates,
    diaperDates,
    bathDates,
    playDates,
    medicineDates,
    measurementDates,
    milestoneDates,
    noteDates,
  ] = await Promise.all([
    // Growth measurements
    prisma.measurement.findFirst({ where: { ...baseWhere, type: 'WEIGHT', date: { gte: start, lte: end } }, orderBy: { date: 'desc' } }),
    prisma.measurement.findFirst({ where: { ...baseWhere, type: 'WEIGHT', date: { gte: prevRange.start, lte: prevRange.end } }, orderBy: { date: 'desc' } }),
    prisma.measurement.findFirst({ where: { ...baseWhere, type: 'HEIGHT', date: { gte: start, lte: end } }, orderBy: { date: 'desc' } }),
    prisma.measurement.findFirst({ where: { ...baseWhere, type: 'HEIGHT', date: { gte: prevRange.start, lte: prevRange.end } }, orderBy: { date: 'desc' } }),
    prisma.measurement.findFirst({ where: { ...baseWhere, type: 'HEAD_CIRCUMFERENCE', date: { gte: start, lte: end } }, orderBy: { date: 'desc' } }),
    prisma.measurement.findFirst({ where: { ...baseWhere, type: 'HEAD_CIRCUMFERENCE', date: { gte: prevRange.start, lte: prevRange.end } }, orderBy: { date: 'desc' } }),
    prisma.measurement.findMany({ where: { ...baseWhere, type: 'WEIGHT' }, orderBy: { date: 'asc' } }),
    prisma.measurement.findMany({ where: { ...baseWhere, type: 'HEIGHT' }, orderBy: { date: 'asc' } }),
    prisma.measurement.findMany({ where: { ...baseWhere, type: 'HEAD_CIRCUMFERENCE' }, orderBy: { date: 'asc' } }),

    // Feeding
    // Fetched with a pre-buffer so breast sessions starting just before the
    // month boundary group with their in-month sibling row; non-breast metrics
    // filter back to the exact month below
    prisma.feedLog.findMany({ where: { ...baseWhere, time: { gte: new Date(start.getTime() - SESSION_TOLERANCE_MS), lte: end } } }),
    prisma.feedLog.findMany({ where: { ...baseWhere, time: { gte: prevRange.start, lte: prevRange.end } } }),

    // Sleep
    prisma.sleepLog.findMany({ where: { ...baseWhere, startTime: { gte: start, lte: end } } }),

    // Diapers
    prisma.diaperLog.findMany({ where: { ...baseWhere, time: { gte: start, lte: end } } }),

    // Activity
    prisma.playLog.findMany({ where: { ...baseWhere, startTime: { gte: start, lte: end } } }),
    prisma.playLog.findMany({ where: { ...baseWhere, startTime: { gte: prevRange.start, lte: prevRange.end } } }),
    prisma.bathLog.findMany({ where: { ...baseWhere, time: { gte: start, lte: end } } }),

    // Milestones
    prisma.milestone.findMany({ where: { ...baseWhere, date: { gte: start, lte: end } }, orderBy: { date: 'asc' } }),

    // Medicine logs with medicine info
    prisma.medicineLog.findMany({ where: { ...baseWhere, time: { gte: start, lte: end } }, include: { medicine: true } }),
    prisma.vaccineLog.findMany({ where: { ...baseWhere, time: { gte: start, lte: end } }, orderBy: { time: 'asc' } }),

    // All-time food logs (first-ever tries must consider the full history)
    prisma.foodLog.findMany({
      where: baseWhere,
      select: {
        foodId: true,
        foods: true,
        time: true,
        amount: true,
        unitAbbr: true,
        enjoyment: true,
        hadReaction: true,
        reactionDescription: true,
        food: { select: { id: true, name: true, commonAllergen: true } },
      },
    }),
    // Include soft-deleted foods so historical reactions keep their names
    prisma.food.findMany({ where: { familyId: userFamilyId }, select: { id: true, name: true, commonAllergen: true } }),
    prisma.babyAllergen.findMany({ where: baseWhere }),
    prisma.feedLog.findMany({
      where: { ...baseWhere, hadReaction: true },
      select: { time: true, food: true, hadReaction: true, reactionDescription: true, reactionCause: true },
    }),

    // Dates for days tracked (select only the time/date field for counting distinct dates)
    prisma.feedLog.findMany({ where: { ...baseWhere, time: { gte: start, lte: end } }, select: { time: true, caretakerId: true } }),
    prisma.sleepLog.findMany({ where: { ...baseWhere, startTime: { gte: start, lte: end } }, select: { startTime: true, caretakerId: true } }),
    prisma.diaperLog.findMany({ where: { ...baseWhere, time: { gte: start, lte: end } }, select: { time: true, caretakerId: true } }),
    prisma.bathLog.findMany({ where: { ...baseWhere, time: { gte: start, lte: end } }, select: { time: true, caretakerId: true } }),
    prisma.playLog.findMany({ where: { ...baseWhere, startTime: { gte: start, lte: end } }, select: { startTime: true, caretakerId: true } }),
    prisma.medicineLog.findMany({ where: { ...baseWhere, time: { gte: start, lte: end } }, select: { time: true, caretakerId: true } }),
    prisma.measurement.findMany({ where: { ...baseWhere, date: { gte: start, lte: end } }, select: { date: true, caretakerId: true } }),
    prisma.milestone.findMany({ where: { ...baseWhere, date: { gte: start, lte: end } }, select: { date: true, caretakerId: true } }),
    prisma.note.findMany({ where: { ...baseWhere, time: { gte: start, lte: end } }, select: { time: true, caretakerId: true } }),
  ]);

  // ─── Days tracked ───
  const allDates = new Set<string>();
  const addDate = (d: Date) => allDates.add(d.toISOString().split('T')[0]);
  feedDates.forEach(r => addDate(r.time));
  sleepDates.forEach(r => addDate(r.startTime));
  diaperDates.forEach(r => addDate(r.time));
  bathDates.forEach(r => addDate(r.time));
  playDates.forEach(r => addDate(r.startTime));
  medicineDates.forEach(r => addDate(r.time));
  measurementDates.forEach(r => addDate(r.date));
  milestoneDates.forEach(r => addDate(r.date));
  noteDates.forEach(r => addDate(r.time));
  const daysTracked = allDates.size;

  // ─── Growth ───
  // CDC tables store data in kg (weight) and cm (length/head).
  // User measurements may be in lb/oz/in. We must convert to reference units for percentile calc.
  const sex = baby.gender === 'MALE' ? 1 : baby.gender === 'FEMALE' ? 2 : null;
  const maxAgeMonths = Math.ceil(calculateGrowthAgeMonths(birthDate, endOfMonth));

  // Fetch family settings for display units and the selected growth standard
  const familySettings = await prisma.settings.findFirst({
    where: { familyId: userFamilyId },
    select: { defaultWeightUnit: true, defaultHeightUnit: true, growthChartStandard: true },
  });
  const displayWeightUnit = (familySettings?.defaultWeightUnit || 'LB').toUpperCase();
  const displayHeightUnit = (familySettings?.defaultHeightUnit || 'IN').toUpperCase();

  // Choose the standard for the whole report from the baby's age at the end of the
  // report month; WHO past 24 months automatically falls back to CDC.
  const reportAgeMonths = calculateGrowthAgeMonths(birthDate, endOfMonth);
  const growthStandard = effectiveGrowthStandard(
    familySettings?.growthChartStandard,
    reportAgeMonths,
  );

  // Unit conversion helpers (weight math shared with GrowthChart via weightUnits)
  function toCdcUnit(
    value: number,
    unit: string,
    type: GrowthReferenceMeasurement,
  ): number {
    if (type === 'weight') return toCdcWeightKg(value, unit);
    // length / head_circumference — growth references use cm
    const normalizedUnit = (unit || '').toUpperCase().trim();
    if (normalizedUnit === 'IN') return value * 2.54;
    return value;
  }

  function fromCdcUnit(value: number, type: GrowthReferenceMeasurement): number {
    if (type === 'weight') return fromCdcWeightKg(value, displayWeightUnit);
    // length / head — convert from cm to display unit
    if (displayHeightUnit === 'IN') return value / 2.54;
    return value;
  }

  // Pre-fetch all growth reference rows for all 3 measurement types (for both metrics and charts)
  const growthWhere = sex ? { sex } : undefined;
  const growthOrder = { orderBy: { ageMonths: 'asc' } as const };

  let weightReferenceSegments: GrowthReferenceSegment[] = [];
  let lengthReferenceSegments: GrowthReferenceSegment[] = [];
  let headReferenceSegments: GrowthReferenceSegment[] = [];

  if (sex) {
    if (growthStandard === 'WHO') {
      const [weightRows, lengthRows, headRows] = await Promise.all([
        prisma.whoWeightForAge.findMany({ where: growthWhere, ...growthOrder }),
        prisma.whoLengthForAge.findMany({ where: growthWhere, ...growthOrder }),
        prisma.whoHeadCircumferenceForAge.findMany({ where: growthWhere, ...growthOrder }),
      ]);
      weightReferenceSegments = createGrowthReferenceSegments('WHO', 'weight', weightRows);
      lengthReferenceSegments = createGrowthReferenceSegments('WHO', 'length', lengthRows);
      headReferenceSegments = createGrowthReferenceSegments(
        'WHO',
        'head_circumference',
        headRows,
      );
    } else {
      const [infantWeightRows, childWeightRows, infantLengthRows, statureRows, headRows] =
        await Promise.all([
          prisma.cdcWeightForAge.findMany({ where: growthWhere, ...growthOrder }),
          prisma.cdcChildWeightForAge.findMany({ where: growthWhere, ...growthOrder }),
          prisma.cdcLengthForAge.findMany({ where: growthWhere, ...growthOrder }),
          prisma.cdcStatureForAge.findMany({ where: growthWhere, ...growthOrder }),
          prisma.cdcHeadCircumferenceForAge.findMany({ where: growthWhere, ...growthOrder }),
        ]);
      weightReferenceSegments = createGrowthReferenceSegments(
        'CDC',
        'weight',
        infantWeightRows,
        childWeightRows,
      );
      lengthReferenceSegments = createGrowthReferenceSegments(
        'CDC',
        'length',
        infantLengthRows,
        statureRows,
      );
      headReferenceSegments = createGrowthReferenceSegments(
        'CDC',
        'head_circumference',
        headRows,
      );
    }
  }

  function getGrowthReferenceSegments(
    measurement: GrowthReferenceMeasurement,
  ): GrowthReferenceSegment[] {
    if (measurement === 'weight') return weightReferenceSegments;
    if (measurement === 'length') return lengthReferenceSegments;
    return headReferenceSegments;
  }

  function calcGrowthMetric(
    measurement: any | null,
    prevMeasurement: any | null,
    growthMeasurement: GrowthReferenceMeasurement,
  ): GrowthMetric | null {
    if (!measurement) return null;
    const measDate = new Date(measurement.date);
    const babyAgeMonths = calculateGrowthAgeMonths(birthDate, measDate);

    let percentile: number | null = null;
    if (sex) {
      // Resolve the bounded reference row at the measurement's exact age.
      const resolvedReference = resolveGrowthReference(
        getGrowthReferenceSegments(growthMeasurement),
        growthStandard,
        growthMeasurement,
        babyAgeMonths,
      );
      if (resolvedReference) {
        // Convert the measurement value to reference units (kg/cm) before calculating Z-score.
        const referenceValue = toCdcUnit(
          measurement.value,
          measurement.unit,
          growthMeasurement,
        );
        const z = calculateZScore(
          referenceValue,
          resolvedReference.row.l,
          resolvedReference.row.m,
          resolvedReference.row.s,
        );
        percentile = zScoreToPercentile(z);
      }
    }

    // Convert measurement to display unit for consistency with the chart
    const expectedUnit = growthMeasurement === 'weight'
      ? displayWeightUnit
      : displayHeightUnit;
    const storedUnit = (measurement.unit || '').toUpperCase().trim();
    let displayValue = measurement.value;
    let displayUnit = measurement.unit;

    if (storedUnit !== expectedUnit && storedUnit !== '') {
      // Convert: stored unit → reference unit → display unit
      const referenceValue = toCdcUnit(
        measurement.value,
        measurement.unit,
        growthMeasurement,
      );
      displayValue = Math.round(fromCdcUnit(referenceValue, growthMeasurement) * 100) / 100;
      displayUnit = expectedUnit.toLowerCase();
    }

    // Same conversion for prev measurement to get accurate trend
    let prevDisplayValue: number | null = null;
    if (prevMeasurement) {
      const prevStoredUnit = (prevMeasurement.unit || '').toUpperCase().trim();
      if (prevStoredUnit !== expectedUnit && prevStoredUnit !== '') {
        const prevReferenceValue = toCdcUnit(
          prevMeasurement.value,
          prevMeasurement.unit,
          growthMeasurement,
        );
        prevDisplayValue =
          Math.round(fromCdcUnit(prevReferenceValue, growthMeasurement) * 100) / 100;
      } else {
        prevDisplayValue = prevMeasurement.value;
      }
    }

    return {
      value: displayValue,
      unit: displayUnit,
      percentile,
      trend: getTrend(displayValue, prevDisplayValue),
    };
  }

  const weightMetric = calcGrowthMetric(weightThisMonth, weightPrevMonth, 'weight');
  const lengthMetric = calcGrowthMetric(lengthThisMonth, lengthPrevMonth, 'length');
  const headMetric = calcGrowthMetric(
    headThisMonth,
    headPrevMonth,
    'head_circumference',
  );

  // Growth velocity (weight delta — in display units)
  // Convert both months' weights to display unit for an accurate delta
  let velocity: { value: number; unit: string } | null = null;
  if (weightThisMonth && weightPrevMonth) {
    const curCdc = toCdcUnit(weightThisMonth.value, weightThisMonth.unit, 'weight');
    const prevCdc = toCdcUnit(weightPrevMonth.value, weightPrevMonth.unit, 'weight');
    const curDisplay = fromCdcUnit(curCdc, 'weight');
    const prevDisplay = fromCdcUnit(prevCdc, 'weight');
    velocity = {
      value: Math.round((curDisplay - prevDisplay) * 100) / 100,
      unit: weightMetric?.unit || displayWeightUnit.toLowerCase(),
    };
  }

  // Build chart data for all 3 measurement types using already-fetched reference rows
  function buildChartData(
    measurements: typeof allWeights,
    growthMeasurement: GrowthReferenceMeasurement,
  ): GrowthChartData {
    const displayUnit = (
      growthMeasurement === 'weight' ? displayWeightUnit : displayHeightUnit
    ).toLowerCase();
    if (measurements.length === 0) return { points: [], unit: displayUnit };

    const referenceSegments = getGrowthReferenceSegments(growthMeasurement);
    const convertReferenceValue = (value: number) =>
      Math.round(fromCdcUnit(value, growthMeasurement) * 100) / 100;

    const chartMeasurements = measurements.flatMap(measurement => {
      const measurementDate = new Date(measurement.date);
      if (measurementDate > endOfMonth) return [];

      const measurementAgeMonths = calculateGrowthAgeMonths(birthDate, measurementDate);
      const referenceValue = toCdcUnit(
        measurement.value,
        measurement.unit,
        growthMeasurement,
      );
      const storedUnit = (measurement.unit || '').toUpperCase().trim();
      const expectedDisplayUnit = growthMeasurement === 'weight'
        ? displayWeightUnit
        : displayHeightUnit;
      const displayMeasurement = storedUnit === expectedDisplayUnit || storedUnit === ''
        ? measurement.value
        : Math.round(fromCdcUnit(referenceValue, growthMeasurement) * 100) / 100;

      const resolvedReference = resolveGrowthReference(
        referenceSegments,
        growthStandard,
        growthMeasurement,
        measurementAgeMonths,
      );
      const percentile = resolvedReference
        ? zScoreToPercentile(
            calculateZScore(
              referenceValue,
              resolvedReference.row.l,
              resolvedReference.row.m,
              resolvedReference.row.s,
            ),
          )
        : undefined;

      return [{
        ageMonths: measurementAgeMonths,
        value: displayMeasurement,
        date: formatForResponse(measurement.date as any) || measurementDate.toISOString(),
        percentile,
      }];
    });

    // Shared builder keeps exact-age measurements and bounded transitions aligned with GrowthChart.
    const referencePoints = buildGrowthReferenceChartPoints({
      segments: referenceSegments,
      standard: growthStandard,
      measurement: growthMeasurement,
      maxReferenceAgeMonths: maxAgeMonths,
      measurements: chartMeasurements,
      convertReferenceValue,
    });

    const points: GrowthChartPoint[] = referencePoints.map(point => ({
      ageMonths: point.ageMonths,
      p3: point.p3,
      p10: point.p10,
      p25: point.p25,
      p50: point.p50,
      p75: point.p75,
      p90: point.p90,
      p97: point.p97,
      measurement: point.measurement,
      measurementDate: point.measurementDate,
      percentile: point.percentile,
      referenceTransition: point.referenceTransition,
    }));

    return { points, unit: displayUnit };
  }

  const weightChartData = buildChartData(allWeights, 'weight');
  const lengthChartData = buildChartData(allLengths, 'length');
  const headChartData = buildChartData(allHeadCircumferences, 'head_circumference');

  // ─── Feeding ───
  // feedLogs includes a pre-month buffer for session grouping; scope other metrics to the month
  const bottleFeeds = feedLogs.filter(f => f.type === 'BOTTLE' && f.time >= start);
  // Solids are food logs (legacy SOLIDS feeds are converted at startup, #295)
  const solidsCount = aggregateSolids([
    ...feedLogs.filter(f => f.time >= start),
    ...allFoodLogs.filter(l => l.time >= start && l.time <= end),
  ]).count;
  const breastFeeds = feedLogs.filter(f => f.type === 'BREAST' && f.time >= start);

  const avgBottlesPerDay = effectiveDays > 0 ? Math.round((bottleFeeds.length / effectiveDays) * 10) / 10 : 0;
  const totalBottleAmount = bottleFeeds.reduce((sum, f) => sum + (f.amount || 0), 0);
  const avgBottleSize = bottleFeeds.length > 0
    ? { value: Math.round((totalBottleAmount / bottleFeeds.length) * 10) / 10, unit: bottleFeeds[0]?.unitAbbr || 'oz' }
    : { value: 0, unit: 'oz' };

  // Daily intake = total bottle amounts per day
  const dailyBottleTotals: Record<string, number> = {};
  bottleFeeds.forEach(f => {
    const day = f.time.toISOString().split('T')[0];
    dailyBottleTotals[day] = (dailyBottleTotals[day] || 0) + (f.amount || 0);
  });
  const dailyIntakeValues = Object.values(dailyBottleTotals);
  const avgDailyIntake = dailyIntakeValues.length > 0 && effectiveDays > 0
    ? Math.round((dailyIntakeValues.reduce((a, b) => a + b, 0) / effectiveDays) * 10) / 10
    : 0;

  // Previous month daily intake for delta
  const prevBottleFeeds = prevFeedLogs.filter(f => f.type === 'BOTTLE');
  const prevDailyBottleTotals: Record<string, number> = {};
  prevBottleFeeds.forEach(f => {
    const day = f.time.toISOString().split('T')[0];
    prevDailyBottleTotals[day] = (prevDailyBottleTotals[day] || 0) + (f.amount || 0);
  });
  const prevDailyIntakeValues = Object.values(prevDailyBottleTotals);
  const prevAvgDailyIntake = prevDailyIntakeValues.length > 0 && prevEffectiveDays > 0
    ? prevDailyIntakeValues.reduce((a, b) => a + b, 0) / prevEffectiveDays
    : null;

  const dailyIntakeDelta = prevAvgDailyIntake !== null
    ? { value: Math.round((avgDailyIntake - prevAvgDailyIntake) * 10) / 10, direction: getTrend(avgDailyIntake, prevAvgDailyIntake) }
    : null;

  const avgSolidsPerDay = effectiveDays > 0 ? Math.round((solidsCount / effectiveDays) * 10) / 10 : 0;

  // Breastfeeding stats (only when breast feeds exist)
  const leftBreastFeeds = breastFeeds.filter(f => f.side === 'LEFT');
  const rightBreastFeeds = breastFeeds.filter(f => f.side === 'RIGHT');
  const avgLeftDuration = leftBreastFeeds.length > 0
    ? Math.round((leftBreastFeeds.reduce((sum, f) => sum + (f.feedDuration || 0), 0) / leftBreastFeeds.length / 60) * 10) / 10
    : 0;
  const avgRightDuration = rightBreastFeeds.length > 0
    ? Math.round((rightBreastFeeds.reduce((sum, f) => sum + (f.feedDuration || 0), 0) / rightBreastFeeds.length / 60) * 10) / 10
    : 0;
  // Group over the buffered set so a session straddling the month boundary
  // pairs correctly, then count only sessions that started inside the month
  const totalBreastSessions = groupBreastFeedSessions(feedLogs)
    .filter(s => s.time >= start && s.time <= end).length;
  const avgBreastSessionsPerDay = effectiveDays > 0
    ? Math.round((totalBreastSessions / effectiveDays) * 10) / 10
    : 0;

  // Feeding breakdown (by feed type: BOTTLE, BREAST, SOLIDS)
  const bottleCount = bottleFeeds.length;
  const breastCount = totalBreastSessions;
  const breakdownTotal = bottleCount + breastCount + solidsCount || 1;

  // ─── Sleep ───
  const totalSleepMinutes = sleepLogs.reduce((sum, s) => sum + (s.duration || 0), 0);
  const nightSleepLogs = sleepLogs.filter(s => s.type === 'NIGHT_SLEEP');
  const napLogs = sleepLogs.filter(s => s.type === 'NAP');
  const nightSleepMinutes = nightSleepLogs.reduce((sum, s) => sum + (s.duration || 0), 0);
  const longestStretch = sleepLogs.length > 0 ? Math.max(...sleepLogs.map(s => s.duration || 0)) : 0;

  // Quality distribution
  const qualityDist = { excellent: 0, good: 0, fair: 0, poor: 0 };
  sleepLogs.forEach(s => {
    if (s.quality === 'EXCELLENT') qualityDist.excellent++;
    else if (s.quality === 'GOOD') qualityDist.good++;
    else if (s.quality === 'FAIR') qualityDist.fair++;
    else if (s.quality === 'POOR') qualityDist.poor++;
  });

  // Location distribution
  const locationMap = new Map<string, { nightCount: number; napCount: number }>();
  sleepLogs.forEach(s => {
    const loc = normalizeLocation(s.location);
    const entry = locationMap.get(loc) || { nightCount: 0, napCount: 0 };
    if (s.type === 'NIGHT_SLEEP') entry.nightCount++;
    else entry.napCount++;
    locationMap.set(loc, entry);
  });
  const locationDistribution = Array.from(locationMap.entries())
    .map(([location, counts]) => ({ location, ...counts }))
    .sort((a, b) => (b.nightCount + b.napCount) - (a.nightCount + a.napCount));

  // ─── Diapers ───
  const dirtyDiapers = diaperLogs.filter(d => isDirtyDiaper(d.type));
  const blowoutCount = diaperLogs.filter(d => d.blowout).length;
  const creamCount = diaperLogs.filter(d => d.creamApplied).length;
  const creamApplicationRate = diaperLogs.length > 0 ? Math.round((creamCount / diaperLogs.length) * 100) : 0;

  const colorFlags = diaperLogs
    .filter(d => isAbnormalColor(d.color))
    .map(d => ({
      date: formatForResponse(d.time) || d.time.toISOString(),
      color: d.color!,
    }));

  // ─── Activity ───
  const tummyTimeLogs = playLogs.filter(p => p.type === 'TUMMY_TIME');
  const outdoorLogs = playLogs.filter(p => p.type === 'OUTDOOR_PLAY' || p.type === 'WALK');
  const tummyTimeMinutes = tummyTimeLogs.reduce((sum, p) => sum + (p.duration || 0), 0);
  const outdoorMinutes = outdoorLogs.reduce((sum, p) => sum + (p.duration || 0), 0);
  const avgTummyTimePerDay = effectiveDays > 0 ? Math.round(tummyTimeMinutes / effectiveDays) : 0;
  const avgOutdoorTimePerDay = effectiveDays > 0 ? Math.round(outdoorMinutes / effectiveDays) : 0;

  // Tummy time delta
  const prevTummyTimeLogs = prevPlayLogs.filter(p => p.type === 'TUMMY_TIME');
  const prevTummyTimeMinutes = prevTummyTimeLogs.reduce((sum, p) => sum + (p.duration || 0), 0);
  const prevAvgTummyTime = prevEffectiveDays > 0 ? prevTummyTimeMinutes / prevEffectiveDays : null;
  const tummyTimeDelta = prevAvgTummyTime !== null
    ? { value: Math.round(avgTummyTimePerDay - prevAvgTummyTime), direction: getTrend(avgTummyTimePerDay, prevAvgTummyTime) }
    : null;

  // Bath interval
  const bathCount = bathLogs.length;
  const avgBathInterval = bathCount > 1
    ? Math.round((effectiveDays / bathCount) * 10) / 10
    : effectiveDays;

  // ─── Milestones ───
  const milestoneList = milestones.map(m => ({
    id: m.id,
    date: formatForResponse(m.date) || m.date.toISOString(),
    title: m.title,
    description: m.description,
    category: m.category as 'MOTOR' | 'COGNITIVE' | 'SOCIAL' | 'LANGUAGE' | 'CUSTOM',
  }));

  // ─── Health ───
  // Group medicine logs by medicine
  const medicineMap = new Map<string, { name: string; isSupplement: boolean; logs: any[] }>();
  medicineLogs.forEach(ml => {
    if (!ml.medicine) return;
    const existing = medicineMap.get(ml.medicineId) || {
      name: ml.medicine.name,
      isSupplement: ml.medicine.isSupplement,
      logs: [],
    };
    existing.logs.push(ml);
    medicineMap.set(ml.medicineId, existing);
  });

  const supplements: MonthlyReport['health']['supplements'] = [];
  const medicines: MonthlyReport['health']['medicines'] = [];

  medicineMap.forEach((entry) => {
    if (entry.isSupplement) {
      // Count distinct days with a dose
      const days = new Set(entry.logs.map(l => l.time.toISOString().split('T')[0]));
      const compliancePercent = effectiveDays > 0 ? Math.round((days.size / effectiveDays) * 100) : 0;
      supplements.push({
        name: entry.name,
        daysAdministered: days.size,
        totalDays: effectiveDays,
        compliancePercent,
      });
    } else {
      medicines.push({
        name: entry.name,
        totalAdministrations: entry.logs.length,
      });
    }
  });

  const vaccineList = vaccines.map(v => ({
    name: v.vaccineName,
    doseNumber: v.doseNumber,
    date: formatForResponse(v.time) || v.time.toISOString(),
  }));

  // ─── Foods & Allergens (issue #203 follow-up / #247 multi-food) ───
  const foodsById = Object.fromEntries(allFoods.map(f => [f.id, f]));
  const foodLogsForMath = allFoodLogs.map(log => ({ ...log, foodsById }));
  const newFoods = buildNewFoodsForRange(foodLogsForMath, start, end);
  const foodProgress = computeFoodProgress(foodLogsForMath);
  // Static (not month-dependent): every known allergen — derived from
  // reaction-flagged food/feed logs plus manually recorded entries
  const knownAllergens = mergeAllergens(
    deriveAllergens(foodLogsForMath, allFoods),
    manualAllergens,
    deriveFeedAllergens(reactionFeedLogs)
  );

  // ─── Caretaker activity ───
  const caretakerCounts = new Map<string, number>();
  const countCaretaker = (caretakerId: string | null) => {
    const id = caretakerId || '__unknown__';
    caretakerCounts.set(id, (caretakerCounts.get(id) || 0) + 1);
  };

  feedDates.forEach(r => countCaretaker(r.caretakerId));
  sleepDates.forEach(r => countCaretaker(r.caretakerId));
  diaperDates.forEach(r => countCaretaker(r.caretakerId));
  bathDates.forEach(r => countCaretaker(r.caretakerId));
  playDates.forEach(r => countCaretaker(r.caretakerId));
  medicineDates.forEach(r => countCaretaker(r.caretakerId));
  measurementDates.forEach(r => countCaretaker(r.caretakerId));
  milestoneDates.forEach(r => countCaretaker(r.caretakerId));
  noteDates.forEach(r => countCaretaker(r.caretakerId));

  const totalLogs = Array.from(caretakerCounts.values()).reduce((a, b) => a + b, 0);

  // Fetch caretaker names
  const caretakerIds = Array.from(caretakerCounts.keys()).filter(id => id !== '__unknown__');
  const caretakerRecords = caretakerIds.length > 0
    ? await prisma.caretaker.findMany({
        where: { id: { in: caretakerIds }, familyId: userFamilyId },
        select: { id: true, name: true },
      })
    : [];
  const caretakerNameMap = new Map(caretakerRecords.map(c => [c.id, c.name]));

  const caretakers = Array.from(caretakerCounts.entries())
    .map(([id, count]) => ({
      name: id === '__unknown__' ? 'Unknown' : (caretakerNameMap.get(id) || 'Unknown'),
      totalLogs: count,
      percentage: totalLogs > 0 ? Math.round((count / totalLogs) * 100) : 0,
    }))
    .sort((a, b) => b.totalLogs - a.totalLogs);

  // ─── Assemble response ───
  const report: MonthlyReport = {
    baby: {
      id: baby.id,
      firstName: baby.firstName,
      lastName: baby.lastName,
      birthDate: formatForResponse(baby.birthDate) || baby.birthDate.toISOString(),
      gender: baby.gender as 'MALE' | 'FEMALE' | null,
      ageAtEndOfMonth: age,
    },
    period: {
      year,
      month,
      daysInMonth,
      daysTracked,
      isCurrentMonth,
    },
    growthStandard,
    growth: {
      weight: weightMetric,
      length: lengthMetric,
      headCircumference: headMetric,
      velocity,
      chartData: {
        weight: weightChartData,
        length: lengthChartData,
        headCircumference: headChartData,
      },
    },
    feeding: {
      avgBottlesPerDay,
      avgBottleSize,
      avgDailyIntake: { value: avgDailyIntake, unit: avgBottleSize.unit },
      dailyIntakeDelta,
      avgSolidsPerDay,
      breastfeeding: breastFeeds.length > 0 ? {
        avgSessionsPerDay: avgBreastSessionsPerDay,
        avgLeftDuration,
        avgRightDuration,
      } : null,
      breakdown: {
        bottle: Math.round((bottleCount / breakdownTotal) * 100),
        breast: Math.round((breastCount / breakdownTotal) * 100),
        solids: Math.round((solidsCount / breakdownTotal) * 100),
      },
    },
    sleep: {
      avgTotalPerDay: effectiveDays > 0 ? Math.round((totalSleepMinutes / effectiveDays / 60) * 10) / 10 : 0,
      avgNightSleep: effectiveDays > 0 ? Math.round((nightSleepMinutes / effectiveDays / 60) * 10) / 10 : 0,
      avgNapsPerDay: effectiveDays > 0 ? Math.round((napLogs.length / effectiveDays) * 10) / 10 : 0,
      longestStretch: Math.round((longestStretch / 60) * 10) / 10,
      qualityDistribution: qualityDist,
      locationDistribution,
    },
    diapers: {
      avgChangesPerDay: effectiveDays > 0 ? Math.round((diaperLogs.length / effectiveDays) * 10) / 10 : 0,
      avgDirtyPerDay: effectiveDays > 0 ? Math.round((dirtyDiapers.length / effectiveDays) * 10) / 10 : 0,
      blowoutCount,
      creamApplicationRate,
      colorFlags,
    },
    activity: {
      avgTummyTimePerDay,
      tummyTimeDelta,
      avgOutdoorTimePerDay,
      bathCount,
      avgBathInterval,
    },
    milestones: milestoneList,
    health: {
      supplements,
      medicines,
      vaccines: vaccineList,
    },
    foods: {
      newFoods,
      newFoodCount: newFoods.length,
      uniqueFoodCount: foodProgress.uniqueFoodCount,
    },
    allergens: knownAllergens,
    caretakers,
  };

  return NextResponse.json<ApiResponse<MonthlyReport>>({ success: true, data: report });
}

export const GET = withAuthContext(handleGet);
