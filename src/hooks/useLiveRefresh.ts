'use client';

import { useEffect, useRef } from 'react';
import { shouldLiveRefresh, LiveRefreshTrigger } from '@/src/utils/liveRefresh';

/**
 * Re-runs `refresh` every `intervalMs` while the page is visible, and at once
 * when it becomes visible or focused again. The caller does its own first
 * fetch; `refresh` must update state silently (no loading spinner).
 */
export function useLiveRefresh(refresh: () => void, intervalMs: number, enabled = true) {
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  useEffect(() => {
    if (!enabled) return;
    let lastRun = Date.now();
    const run = (trigger: LiveRefreshTrigger) => {
      if (!shouldLiveRefresh(trigger, document.visibilityState, Date.now() - lastRun, intervalMs)) return;
      lastRun = Date.now();
      refreshRef.current();
    };
    const onTick = () => run('tick');
    const onResume = () => run('resume');
    const id = setInterval(onTick, intervalMs);
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('focus', onResume);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('focus', onResume);
    };
  }, [intervalMs, enabled]);
}
