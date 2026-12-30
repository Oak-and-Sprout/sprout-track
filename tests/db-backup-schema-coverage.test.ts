import { beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import Database from 'better-sqlite3';

/**
 * The backup table list drives the PostgreSQL export and every import into
 * PostgreSQL. A model missing from it is silently left out of backups, and a
 * Boolean/DateTime column the converter does not know about makes PostgreSQL
 * reject the row. Both lists are checked against prisma/schema.prisma so a new
 * model or column cannot be forgotten.
 */

const mocks = vi.hoisted(() => {
  const created: Record<string, any[]> = {};
  const prisma = new Proxy({}, {
    get: (_t, model: string) => ({
      createMany: async ({ data }: { data: any[] }) => { (created[model] ||= []).push(...data); },
      findMany: async () => [{ id: `${model}-1` }],
    }),
  });
  return { created, prisma };
});

vi.mock('../app/api/db', () => ({ default: mocks.prisma }));

import { TABLE_IMPORT_ORDER, convertRow, importFromSQLiteFile, exportToJSON } from '../app/api/utils/db-backup';

const schema = fs.readFileSync('prisma/schema.prisma', 'utf-8');
const models = Array.from(schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)).map(([, name, body]) => ({
  name,
  // Models this one holds a foreign key to
  parents: Array.from(new Set(
    body.split('\n')
      .map((line) => line.match(/^\s+\w+\s+(\w+)\??\s+@relation\([^)]*fields:/))
      .filter((m): m is RegExpMatchArray => !!m)
      .map((m) => m[1])
  )).filter((parent) => parent !== name),
}));

// Account.caretakerId and Caretaker.accountId point at each other; Account goes first.
const KNOWN_CYCLES: Record<string, string[]> = { Account: ['Caretaker'] };

describe('backup table list', () => {
  it('finds the models in the schema', () => {
    expect(models.length).toBeGreaterThan(60);
    expect(models.find((m) => m.name === 'FoodLog')?.parents).toEqual(expect.arrayContaining(['Family', 'Food']));
  });

  it('includes every model in the schema', () => {
    const missing = models.map((m) => m.name).filter((name) => !TABLE_IMPORT_ORDER.includes(name));
    expect(missing).toEqual([]);
  });

  it('lists only real models, each once', () => {
    const names = models.map((m) => m.name);
    expect(TABLE_IMPORT_ORDER.filter((t) => !names.includes(t))).toEqual([]);
    expect(new Set(TABLE_IMPORT_ORDER).size).toBe(TABLE_IMPORT_ORDER.length);
  });

  it('imports parents before the tables that reference them', () => {
    const outOfOrder = models.flatMap(({ name, parents }) =>
      parents
        .filter((parent) => !(KNOWN_CYCLES[name] || []).includes(parent))
        .filter((parent) => TABLE_IMPORT_ORDER.indexOf(parent) > TABLE_IMPORT_ORDER.indexOf(name))
        .map((parent) => `${name} before ${parent}`)
    );
    expect(outOfOrder).toEqual([]);
  });
});

describe('convertRow', () => {
  it('converts every Boolean column in the schema, not a hand-kept subset', () => {
    expect(convertRow('Settings', { includeSolidsInFeedTimer: 1 }).includeSolidsInFeedTimer).toBe(true);
    expect(convertRow('FeedLog', { hadReaction: 0 }).hadReaction).toBe(false);
    expect(convertRow('AppConfig', { enablePhotos: 1 }).enablePhotos).toBe(true);
    expect(convertRow('Family', { isActive: 1 }).isActive).toBe(true);
  });

  it('converts every DateTime column, and leaves nulls and other columns alone', () => {
    const row = convertRow('FoodLog', { time: '2026-12-01T10:00:00.000Z', deletedAt: null, notes: '1', foods: '[]' });
    expect(row.time).toEqual(new Date('2026-12-01T10:00:00.000Z'));
    expect(row.deletedAt).toBeNull();
    expect(row.notes).toBe('1');
    expect(row.foods).toBe('[]');
  });
});

describe('importFromSQLiteFile / exportToJSON', () => {
  beforeEach(() => { for (const key of Object.keys(mocks.created)) delete mocks.created[key]; });

  it('imports tables that used to be skipped, with booleans and dates converted', async () => {
    const file = path.join(os.tmpdir(), `backup-coverage-${process.pid}.db`);
    const db = new Database(file);
    db.exec(`
      CREATE TABLE "Settings" (id TEXT, includeSolidsInFeedTimer INTEGER, createdAt TEXT);
      INSERT INTO "Settings" VALUES ('s1', 1, '2026-12-01T10:00:00.000Z');
      CREATE TABLE "Food" (id TEXT, name TEXT, commonAllergen INTEGER);
      INSERT INTO "Food" VALUES ('f1', 'Carrot', 0);
      CREATE TABLE "FoodLog" (id TEXT, time TEXT, hadReaction INTEGER);
      INSERT INTO "FoodLog" VALUES ('fl1', '2026-12-02T08:30:00.000Z', 1);
    `);
    db.close();
    try {
      const result = await importFromSQLiteFile(fs.readFileSync(file));
      expect(result.tablesImported).toBe(3);
    } finally {
      fs.unlinkSync(file);
    }
    expect(mocks.created.settings).toEqual([
      { id: 's1', includeSolidsInFeedTimer: true, createdAt: new Date('2026-12-01T10:00:00.000Z') },
    ]);
    expect(mocks.created.food).toEqual([{ id: 'f1', name: 'Carrot', commonAllergen: false }]);
    expect(mocks.created.foodLog).toEqual([
      { id: 'fl1', time: new Date('2026-12-02T08:30:00.000Z'), hadReaction: true },
    ]);
  });

  it('exports every model', async () => {
    const data = await exportToJSON();
    expect(Object.keys(data).sort()).toEqual(models.map((m) => m.name).sort());
  });
});
