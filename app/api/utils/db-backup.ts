/**
 * Database backup/restore utilities for cross-database migration support.
 *
 * Supports:
 * - Reading SQLite .db files via better-sqlite3 and importing into any provider
 * - Exporting all data via Prisma as JSON (for PostgreSQL backups)
 * - Importing JSON data via Prisma (for PostgreSQL restores)
 */

import Database from 'better-sqlite3';
import { Prisma } from '@prisma/client';
import prisma from '../db';

// Tables in dependency order (parents before children)
// Junction/child tables come after their parent tables.
// Every model in prisma/schema.prisma must be listed here: this list drives the
// PostgreSQL export and every import (tests/db-backup-schema-coverage.test.ts).
export const TABLE_IMPORT_ORDER = [
  // Standalone tables (no foreign keys to other app tables)
  'Unit',
  'AppConfig',
  'EmailConfig',
  'NotificationConfig',
  'DemoTracker',
  'CdcWeightForAge',
  'CdcChildWeightForAge',
  'CdcLengthForAge',
  'CdcStatureForAge',
  'CdcHeadCircumferenceForAge',
  'WhoWeightForAge',
  'WhoLengthForAge',
  'WhoHeadCircumferenceForAge',
  'ShortLink',
  'ShortLinkClick',
  'Pageview',
  'BetaSubscriber',
  'BetaCampaign',

  // Core entities
  'Family',
  'Account',
  'Caretaker',
  'Baby',
  'Settings',
  'Contact',
  'GiftCode',

  // Family membership
  'FamilyMember',
  'FamilySetup',
  'ExternalImportRecord',

  // Activity logs (depend on Baby, Caretaker, Family)
  'SleepLog',
  'FeedLog',
  'DiaperLog',
  'MoodLog',
  'Note',
  'Milestone',
  'PumpLog',
  'BreastMilkAdjustment',
  'PlayLog',
  'BathLog',
  'DrinkLog',
  'Measurement',
  'ActiveBreastFeed',
  'ActiveActivity',

  // Food (Food before FoodLog)
  'Food',
  'FoodLog',
  'BabyAllergen',

  // Photos (Photo before its links and favorites)
  'Photo',
  'PhotoLog',
  'PhotoLink',
  'PhotoFavorite',

  // Medicine (Medicine before MedicineLog)
  'Medicine',
  'MedicineLog',

  // Calendar events
  'CalendarEvent',

  // Vaccines
  'VaccineLog',
  'VaccineDocument',

  // Junction tables
  'BabyEvent',
  'CaretakerEvent',
  'ContactEvent',
  'ContactMedicine',
  'ContactVaccine',
  'BetaCampaignEmail',

  // Feedback
  'Feedback',
  'FeedbackAttachment',

  // Push notifications
  'PushSubscription',
  'DeviceToken',
  'NotificationPreference',
  'NotificationLog',

  // API keys
  'ApiKey',
];

// Boolean and DateTime columns per table, read from the Prisma schema so a new
// column can't be forgotten. SQLite stores them as 0/1 and as strings, and JSON
// backups carry dates as strings; PostgreSQL rejects both.
function columnsOfType(type: string): Record<string, string[]> {
  return Object.fromEntries(
    Prisma.dmmf.datamodel.models.map((model) => [
      model.name,
      model.fields.filter((field) => field.type === type).map((field) => field.name),
    ])
  );
}
const BOOLEAN_COLUMNS = columnsOfType('Boolean');
const DATE_COLUMNS = columnsOfType('DateTime');

/**
 * Convert SQLite row data for a given table to proper types.
 * SQLite stores booleans as 0/1 and dates as strings.
 */
export function convertRow(tableName: string, row: Record<string, any>): Record<string, any> {
  const converted = { ...row };

  // Convert boolean columns
  const boolCols = BOOLEAN_COLUMNS[tableName] || [];
  for (const col of boolCols) {
    if (col in converted && converted[col] !== null && converted[col] !== undefined) {
      converted[col] = converted[col] === 1 || converted[col] === true || converted[col] === '1';
    }
  }

  // Convert date columns
  const dateCols = DATE_COLUMNS[tableName] || [];
  for (const col of dateCols) {
    if (col in converted && converted[col] !== null && converted[col] !== undefined) {
      const val = converted[col];
      if (typeof val === 'string' || typeof val === 'number') {
        converted[col] = new Date(val);
      }
    }
  }

  return converted;
}

/**
 * Get the Prisma model delegate for a given table name.
 */
function getModelDelegate(tableName: string): any {
  const modelName = tableName.charAt(0).toLowerCase() + tableName.slice(1);
  return (prisma as any)[modelName];
}

/**
 * NotificationPreference rows from a PRE-migration backup (taken before
 * caretakerId/accountId/familyId existed on this table) have none of those
 * columns — restoring one as-is leaves it invisible to
 * GET /api/notifications/preferences and unreachable by activityHook.ts /
 * timerCheck.ts, because ownership can only be found through `subscription`,
 * which resolvePreferenceOwner() only reaches by joining, not by a raw
 * inserted row. Backfill from the backup's own PushSubscription rows (keyed
 * by subscriptionId) before insert, the same way the live migration does.
 * Rows that already carry familyId (a post-migration backup) are left
 * untouched. Pure and DB-free so it's testable without a fixture file.
 */
export function backfillNotificationPreferenceOwners(
  rows: Record<string, any>[],
  subscriptionOwners: Map<string, { familyId: string | null; caretakerId: string | null; accountId: string | null }>
): Record<string, any>[] {
  return rows.map((row) => {
    if (row.familyId != null) return row;
    const sub = row.subscriptionId ? subscriptionOwners.get(row.subscriptionId) : undefined;
    if (!sub) return row;
    return {
      ...row,
      familyId: sub.familyId ?? null,
      caretakerId: row.caretakerId ?? sub.caretakerId ?? null,
      accountId: row.accountId ?? sub.accountId ?? null,
    };
  });
}

/**
 * Import data from a SQLite .db file buffer into the current database via Prisma.
 * Used when restoring a SQLite backup onto PostgreSQL.
 */
export async function importFromSQLiteFile(buffer: Buffer): Promise<{ tablesImported: number; recordsImported: number }> {
  // Write buffer to a temp file for better-sqlite3
  const fs = await import('fs');
  const os = await import('os');
  const path = await import('path');
  const tmpFile = path.join(os.tmpdir(), `sprout-restore-${Date.now()}.db`);

  try {
    fs.writeFileSync(tmpFile, buffer);
    const db = new Database(tmpFile, { readonly: true });

    let tablesImported = 0;
    let recordsImported = 0;

    // Get list of tables that actually exist in the SQLite database
    const existingTables = db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE '_prisma%' AND name NOT LIKE 'sqlite_%'"
    ).all() as Array<{ name: string }>;
    const existingTableNames = new Set(existingTables.map(t => t.name));

    for (const tableName of TABLE_IMPORT_ORDER) {
      if (!existingTableNames.has(tableName)) {
        continue;
      }

      const delegate = getModelDelegate(tableName);
      if (!delegate) {
        console.warn(`Warning: No Prisma model found for table "${tableName}", skipping.`);
        continue;
      }

      let rows = db.prepare(`SELECT * FROM "${tableName}"`).all() as Record<string, any>[];
      if (rows.length === 0) continue;

      // Pre-migration backups have no caretakerId/accountId/familyId on
      // NotificationPreference — backfill from the backup's own
      // PushSubscription rows before insert (see
      // backfillNotificationPreferenceOwners doc comment).
      if (tableName === 'NotificationPreference' && existingTableNames.has('PushSubscription')) {
        const subRows = db.prepare('SELECT "id", "familyId", "caretakerId", "accountId" FROM "PushSubscription"').all() as Array<{
          id: string;
          familyId: string | null;
          caretakerId: string | null;
          accountId: string | null;
        }>;
        const subscriptionOwners = new Map(subRows.map((s) => [s.id, { familyId: s.familyId, caretakerId: s.caretakerId, accountId: s.accountId }]));
        rows = backfillNotificationPreferenceOwners(rows, subscriptionOwners);
      }

      const convertedRows = rows.map(row => convertRow(tableName, row));

      // Insert in batches to avoid memory issues
      const BATCH_SIZE = 100;
      for (let i = 0; i < convertedRows.length; i += BATCH_SIZE) {
        const batch = convertedRows.slice(i, i + BATCH_SIZE);
        try {
          await delegate.createMany({
            data: batch,
            skipDuplicates: true,
          });
        } catch (error) {
          // Fall back to individual inserts if createMany fails
          console.warn(`Batch insert failed for ${tableName}, falling back to individual inserts:`, error);
          for (const row of batch) {
            try {
              await delegate.create({ data: row });
            } catch (individualError) {
              console.warn(`Skipping row in ${tableName}:`, individualError);
            }
          }
        }
      }

      tablesImported++;
      recordsImported += convertedRows.length;
      console.log(`Imported ${convertedRows.length} records into ${tableName}`);
    }

    db.close();
    return { tablesImported, recordsImported };
  } finally {
    // Clean up temp file
    try {
      const fs = await import('fs');
      if (fs.existsSync(tmpFile)) {
        fs.unlinkSync(tmpFile);
      }
    } catch {
      // Ignore cleanup errors
    }
  }
}

/**
 * Export all data from the current database via Prisma as a JSON object.
 * Used for PostgreSQL backups (since there's no .db file to grab).
 */
export async function exportToJSON(): Promise<Record<string, any[]>> {
  const data: Record<string, any[]> = {};

  for (const tableName of TABLE_IMPORT_ORDER) {
    const delegate = getModelDelegate(tableName);
    if (!delegate) continue;

    try {
      const rows = await delegate.findMany();
      if (rows.length > 0) {
        data[tableName] = rows;
      }
    } catch (error) {
      console.warn(`Warning: Could not export table "${tableName}":`, error);
    }
  }

  return data;
}

/**
 * Import data from a JSON object into the current database via Prisma.
 * Used for PostgreSQL-to-PostgreSQL (or PostgreSQL-to-SQLite) restores.
 */
export async function importFromJSON(data: Record<string, any[]>): Promise<{ tablesImported: number; recordsImported: number }> {
  let tablesImported = 0;
  let recordsImported = 0;

  for (const tableName of TABLE_IMPORT_ORDER) {
    const rows = data[tableName];
    if (!rows || rows.length === 0) continue;

    const delegate = getModelDelegate(tableName);
    if (!delegate) {
      console.warn(`Warning: No Prisma model found for table "${tableName}", skipping.`);
      continue;
    }

    // Convert date strings back to Date objects
    const convertedRows = rows.map(row => {
      const converted = { ...row };
      const dateCols = DATE_COLUMNS[tableName] || [];
      for (const col of dateCols) {
        if (col in converted && converted[col] !== null && converted[col] !== undefined) {
          converted[col] = new Date(converted[col]);
        }
      }
      return converted;
    });

    const BATCH_SIZE = 100;
    for (let i = 0; i < convertedRows.length; i += BATCH_SIZE) {
      const batch = convertedRows.slice(i, i + BATCH_SIZE);
      try {
        await delegate.createMany({
          data: batch,
          skipDuplicates: true,
        });
      } catch (error) {
        console.warn(`Batch insert failed for ${tableName}, falling back to individual inserts:`, error);
        for (const row of batch) {
          try {
            await delegate.create({ data: row });
          } catch (individualError) {
            console.warn(`Skipping row in ${tableName}:`, individualError);
          }
        }
      }
    }

    tablesImported++;
    recordsImported += convertedRows.length;
    console.log(`Imported ${convertedRows.length} records into ${tableName}`);
  }

  return { tablesImported, recordsImported };
}
