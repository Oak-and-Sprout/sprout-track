import type { DefaultActivityTileType } from './activityTileOrder';

/** Infant tiles hidden on the log-entry screen while a baby is in Toddler Mode (#301). */
export const TODDLER_HIDDEN_TILES: readonly DefaultActivityTileType[] = ['feed', 'diaper', 'pump'];

export function isTileHiddenForBaby(
  tile: string,
  baby: { toddlerMode?: boolean | null } | null | undefined,
): boolean {
  return baby?.toddlerMode === true && (TODDLER_HIDDEN_TILES as readonly string[]).includes(tile);
}

/** A request may leave toddlerMode out; when present it must be a boolean. */
export function isValidToddlerMode(value: unknown): boolean {
  return value === undefined || typeof value === 'boolean';
}
