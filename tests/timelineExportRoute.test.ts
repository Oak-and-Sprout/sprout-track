import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as ExcelJS from 'exceljs';

const mocks = vi.hoisted(() => {
  const findMany = () => ({ findMany: vi.fn() });

  return {
    prisma: {
      baby: { findFirst: vi.fn() },
      sleepLog: findMany(),
      feedLog: findMany(),
      diaperLog: findMany(),
      note: findMany(),
      bathLog: findMany(),
      pumpLog: findMany(),
      playLog: findMany(),
      milestone: findMany(),
      measurement: findMany(),
      medicineLog: findMany(),
      breastMilkAdjustment: findMany(),
      vaccineLog: findMany(),
      foodLog: findMany(),
      drinkLog: findMany(),
      food: findMany(),
    },
  };
});

vi.mock('../app/api/db', () => ({
  default: mocks.prisma,
}));

vi.mock('../app/api/utils/auth', () => ({
  withAuthContext:
    (handler: (request: Request, auth: Record<string, unknown>) => Promise<Response>) =>
    (request: Request) =>
      handler(request, { authenticated: true, familyId: 'family-1' }),
}));

import { GET } from '../app/api/timeline/export/route';

function exportRequest(format: 'csv' | 'xlsx', language = 'pl') {
  return new Request(
    'http://localhost/api/timeline/export?babyId=baby-1' +
      '&startDate=2026-08-23T22%3A00%3A00.000Z' +
      '&endDate=2026-08-31T21%3A59%3A59.999Z' +
      `&format=${format}&timezone=Europe%2FWarsaw&language=${language}`
  );
}

const findManyDelegates = [
  mocks.prisma.sleepLog,
  mocks.prisma.feedLog,
  mocks.prisma.diaperLog,
  mocks.prisma.note,
  mocks.prisma.bathLog,
  mocks.prisma.pumpLog,
  mocks.prisma.playLog,
  mocks.prisma.milestone,
  mocks.prisma.measurement,
  mocks.prisma.medicineLog,
  mocks.prisma.breastMilkAdjustment,
  mocks.prisma.vaccineLog,
  mocks.prisma.foodLog,
  mocks.prisma.drinkLog,
  mocks.prisma.food,
];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.prisma.baby.findFirst.mockResolvedValue({
    id: 'baby-1',
    familyId: 'family-1',
    firstName: 'Łucja',
    lastName: 'Żółć',
  });
  for (const delegate of findManyDelegates) {
    delegate.findMany.mockResolvedValue([]);
  }
  mocks.prisma.feedLog.findMany.mockResolvedValue([
    {
      id: 'feed-1',
      babyId: 'baby-1',
      familyId: 'family-1',
      time: new Date('2026-08-31T10:00:00.000Z'),
      type: 'BOTTLE',
      amount: 120,
      unitAbbr: 'ML',
      bottleType: 'Formula',
      caretaker: { name: 'Mama' },
    },
  ]);
});

describe('timeline export route', () => {
  it.each([
    ['csv', 'text/csv'],
    ['xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ] as const)('downloads %s when the baby name contains Polish characters', async (format, contentType) => {
    const response = await GET(exportRequest(format) as any);
    const disposition = response.headers.get('content-disposition');

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain(contentType);
    expect(disposition).toMatch(
      new RegExp(
        `^attachment; filename="activity-log-_ucja-Zo_c-\\d{4}-\\d{2}-\\d{2}\\.${format}"; ` +
          `filename\\*=UTF-8''activity-log-%C5%81ucja-%C5%BB%C3%B3%C5%82%C4%87-\\d{4}-\\d{2}-\\d{2}\\.${format}$`
      )
    );
    expect((await response.arrayBuffer()).byteLength).toBeGreaterThan(0);
  });
});

describe('timeline export route — drinks (#332)', () => {
  it('exports a drink on its own row with type, amount and unit', async () => {
    mocks.prisma.feedLog.findMany.mockResolvedValue([]);
    mocks.prisma.drinkLog.findMany.mockResolvedValue([
      { id: 'drink-1', babyId: 'baby-1', time: new Date('2026-08-31T10:00:00.000Z'), drinkType: 'Water', drinkAmount: 60, unitAbbr: 'ML', notes: 'from a cup', caretaker: { name: 'Mama' } },
    ]);
    const csv = await (await GET(exportRequest('csv', 'en') as any)).text();
    const [header, row] = csv.replace('\uFEFF', '').trim().split(/\r?\n/).map((line) => line.slice(1, -1).split('","'));

    expect(Object.fromEntries(header.map((name, i) => [name, row[i]]))).toMatchObject({
      'Activity Type': 'Drink', 'Sub-Type': 'Water', Amount: '60', Unit: 'ML', Notes: 'from a cup', Caretaker: 'Mama',
    });
  });
});

describe('timeline export route — CSV encoding (#313)', () => {
  it('starts the CSV with a UTF-8 BOM so Excel does not garble non-ASCII text', async () => {
    const response = await GET(exportRequest('csv', 'en') as any);
    const bytes = new Uint8Array(await response.arrayBuffer());

    expect(Array.from(bytes.subarray(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    // The BOM is a prefix, not part of the first header
    expect(new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes).startsWith('\uFEFF"Date","Time"')).toBe(true);
  });

  it('does not add a BOM to the XLSX export', async () => {
    const response = await GET(exportRequest('xlsx', 'en') as any);
    const bytes = new Uint8Array(await response.arrayBuffer());

    expect(Array.from(bytes.subarray(0, 2))).toEqual([0x50, 0x4b]); // "PK" zip signature
  });
});

describe('timeline export route — food logs (#313)', () => {
  const foodLog = (overrides: Record<string, unknown>) => ({
    babyId: 'baby-1',
    familyId: 'family-1',
    time: new Date('2026-08-30T12:00:00.000Z'),
    amount: null,
    unitAbbr: null,
    enjoyment: null,
    hadReaction: false,
    reactionDescription: null,
    notes: null,
    foods: null,
    caretaker: { name: 'Mama' },
    ...overrides,
  });

  const singleFood = foodLog({
    id: 'food-single',
    foodId: 'f-banana',
    food: { id: 'f-banana', name: '🍌 Banana', commonAllergen: false },
    foods: JSON.stringify([{ foodId: 'f-banana' }]),
    amount: 3,
    unitAbbr: 'TBSP',
    enjoyment: 'LOVED',
    notes: 'adorou 😍 maçã',
  });

  const multiFood = foodLog({
    id: 'food-multi',
    time: new Date('2026-08-30T18:00:00.000Z'),
    foodId: null,
    food: null,
    foods: JSON.stringify([
      { foodId: 'f-banana', amount: 2, unitAbbr: 'TBSP', enjoyment: 'LIKED' },
      { foodId: 'f-egg', amount: 1, unitAbbr: 'TBSP', enjoyment: 'HATED', hadReaction: true, reactionDescription: 'redness' },
    ]),
    amount: 3,
    unitAbbr: 'TBSP',
    hadReaction: true,
  });

  const catalog = [
    { id: 'f-banana', name: '🍌 Banana', commonAllergen: false },
    { id: 'f-egg', name: 'Egg', commonAllergen: true },
  ];

  async function exportRows(logs: unknown[], foods: unknown[] = catalog): Promise<Record<string, string>[]> {
    mocks.prisma.feedLog.findMany.mockResolvedValue([]);
    mocks.prisma.foodLog.findMany.mockResolvedValue(logs);
    mocks.prisma.food.findMany.mockResolvedValue(foods);
    const response = await GET(exportRequest('xlsx', 'en') as any);
    expect(response.status).toBe(200);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load((await response.arrayBuffer()) as any);
    const sheet = workbook.worksheets[0];
    const headers = (sheet.getRow(1).values as string[]).slice(1);
    const rows: Record<string, string>[] = [];
    sheet.eachRow((row, index) => {
      if (index === 1) return;
      rows.push(Object.fromEntries(headers.map((header, i) => [header, String(row.getCell(i + 1).value ?? '')])));
    });
    return rows;
  }

  it('lists every food of a multi-food meal with its own details', async () => {
    const [row] = await exportRows([multiFood]);

    expect(row['Activity Type']).toBe('Food');
    expect(row.Details).toBe('🍌 Banana (2 TBSP · Liked); Egg (1 TBSP · Hated · Reaction: redness); Common allergen');
    expect(row.Amount).toBe('3');
    expect(row.Unit).toBe('TBSP');
  });

  it('scopes the catalog lookup for meal foods to the family', async () => {
    await exportRows([multiFood]);

    expect(mocks.prisma.food.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: { in: ['f-banana', 'f-egg'] }, familyId: 'family-1' } })
    );
  });

  it('exports amount and unit for a single-food log and keeps its details', async () => {
    const [row] = await exportRows([
      { ...singleFood, hadReaction: true, reactionDescription: 'hives' },
    ]);

    expect(row['Sub-Type']).toBe('Loved');
    expect(row.Details).toBe('🍌 Banana; Reaction: hives');
    expect(row.Amount).toBe('3');
    expect(row.Unit).toBe('TBSP');
    expect(row.Notes).toBe('adorou 😍 maçã');
  });

  it('keeps a meal-level reaction when no food carries one', async () => {
    const [row] = await exportRows([
      foodLog({
        id: 'food-legacy-multi',
        foodId: null,
        food: null,
        foods: JSON.stringify([{ foodId: 'f-banana' }, { foodId: 'f-egg' }]),
        hadReaction: true,
        reactionDescription: 'rash',
      }),
    ]);

    expect(row.Details).toBe('🍌 Banana; Egg; Common allergen; Reaction: rash');
  });

  it('still exports a meal whose foods are missing from the catalog', async () => {
    const [row] = await exportRows([multiFood], []);

    expect(row['Activity Type']).toBe('Food');
    expect(row.Details).toBe('2 TBSP · Liked; 1 TBSP · Hated · Reaction: redness');
  });
});
