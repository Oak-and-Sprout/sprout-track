/**
 * Live refresh (#297): the decision behind useLiveRefresh. Writes that don't
 * come from this tab (Home Assistant via /api/hooks/v1, another device) only
 * reach the UI through a refetch, so screens poll while visible.
 */

export type LiveRefreshTrigger = 'tick' | 'resume';

/** Nursery mode is the always-on screen, so it polls fastest. */
export const NURSERY_REFRESH_MS = 10_000;
export const TIMELINE_REFRESH_MS = 30_000;

/** focus and visibilitychange both fire when a tab comes back; refresh once. */
export const RESUME_DEBOUNCE_MS = 2_000;

export function shouldLiveRefresh(
  trigger: LiveRefreshTrigger,
  visibilityState: string,
  msSinceLastRun: number,
  intervalMs: number,
): boolean {
  if (visibilityState !== 'visible') return false;
  // A tick just after a resume refresh would fetch the same data twice.
  if (trigger === 'tick') return msSinceLastRun >= intervalMs / 2;
  return msSinceLastRun >= RESUME_DEBOUNCE_MS;
}
