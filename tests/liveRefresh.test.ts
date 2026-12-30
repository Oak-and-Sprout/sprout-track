import { describe, it, expect } from 'vitest';
import { shouldLiveRefresh, RESUME_DEBOUNCE_MS } from '@/src/utils/liveRefresh';

// Issue #297: writes from outside the app (Home Assistant via /api/hooks/v1)
// must show up without a manual reload — poll while the page is visible, and
// refresh at once when it becomes visible again.

describe('shouldLiveRefresh', () => {
  const interval = 30_000;

  it('never refreshes a hidden page', () => {
    expect(shouldLiveRefresh('tick', 'hidden', interval * 10, interval)).toBe(false);
    expect(shouldLiveRefresh('resume', 'hidden', interval * 10, interval)).toBe(false);
  });

  it('refreshes on a tick while visible', () => {
    expect(shouldLiveRefresh('tick', 'visible', interval, interval)).toBe(true);
  });

  it('skips a tick that lands right after a resume refresh', () => {
    expect(shouldLiveRefresh('tick', 'visible', interval / 2 - 1, interval)).toBe(false);
    expect(shouldLiveRefresh('tick', 'visible', interval / 2, interval)).toBe(true);
  });

  it('refreshes on resume, regardless of the interval', () => {
    expect(shouldLiveRefresh('resume', 'visible', RESUME_DEBOUNCE_MS, interval)).toBe(true);
  });

  it('collapses the focus + visibilitychange pair into one refresh', () => {
    expect(shouldLiveRefresh('resume', 'visible', RESUME_DEBOUNCE_MS - 1, interval)).toBe(false);
    expect(shouldLiveRefresh('resume', 'visible', 0, interval)).toBe(false);
  });
});
