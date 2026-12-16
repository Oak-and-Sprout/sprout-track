'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useLocalization } from '@/src/context/localization';
import { localizeSleepLocation } from '@/src/utils/sleepLocationUtils';
import { useLiveRefresh } from '@/src/hooks/useLiveRefresh';
import { NURSERY_REFRESH_MS } from '@/src/utils/liveRefresh';
import { ActivityHookArgs, ActivityView, ActionButton, formatHMMSS, undoDeleteLog } from './types';

// Fallback when no nursery setting is configured yet — matches NURSERY_DEFAULTS.sleep.locations.
const DEFAULT_LOCATIONS = ['Crib', 'Contact'];

type SleepPhase = 'awake' | 'selecting_location' | 'sleeping';

/**
 * Sleep activity state machine — transplanted 1:1 from SleepTile.tsx.
 * POST start captures id; PUT ?id= endTime on wake; checks ongoing sleep on mount.
 */
export function useSleepActions({ babyId, toUTCString, onLog, onUndoable, sleepLocations }: ActivityHookArgs): ActivityView {
  const LOCATIONS = sleepLocations && sleepLocations.length > 0 ? sleepLocations : DEFAULT_LOCATIONS;
  const { t } = useLocalization();
  const [phase, setPhase] = useState<SleepPhase>('awake');
  const [activeSleepId, setActiveSleepId] = useState<string | null>(null);
  const [sleepStart, setSleepStart] = useState<Date | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);

  // Check for ongoing sleep on mount, then keep it in sync with writes from
  // elsewhere (Home Assistant via the hooks API, another device) — #297.
  const checkOngoingSleep = useCallback(async () => {
    if (!babyId) return;
    const authToken = localStorage.getItem('authToken');
    const headers = { Authorization: authToken ? `Bearer ${authToken}` : '' };
    let ongoing: { id: string; startTime: string } | null = null;
    try {
      const res = await fetch(`/api/sleep-log?babyId=${babyId}`, { headers });
      const data = await res.json();
      if (data.success && data.data) {
        ongoing = data.data.find((s: any) => !s.endTime) || null;
      }
    } catch { /* fall through to reset below */ }

    // ponytail: a poll in flight across a local start/wake can apply stale state; the next poll corrects it.
    // Always resolve to a definite state for this baby — otherwise switching from
    // a baby with an active sleep to one without leaves the previous baby's timer
    // showing (phase never gets reset back to 'awake').
    if (ongoing) {
      const start = new Date(ongoing.startTime);
      setActiveSleepId(ongoing.id);
      // Same start → keep the Date so the 1s timer effect isn't re-armed every poll.
      setSleepStart(prev => (prev?.getTime() === start.getTime() ? prev : start));
      setPhase('sleeping');
    } else {
      setActiveSleepId(null);
      setSleepStart(null);
      setElapsed(0);
      // An open location picker is the user mid-tap; a poll must not close it.
      setPhase(prev => (prev === 'selecting_location' ? prev : 'awake'));
    }
  }, [babyId]);

  useEffect(() => {
    checkOngoingSleep();
  }, [checkOngoingSleep]);
  useLiveRefresh(checkOngoingSleep, NURSERY_REFRESH_MS, !!babyId);

  // Timer for sleeping phase
  useEffect(() => {
    if (phase === 'sleeping' && sleepStart) {
      const updateElapsed = () => {
        setElapsed(Math.floor((Date.now() - sleepStart.getTime()) / 1000));
      };
      updateElapsed();
      intervalRef.current = setInterval(updateElapsed, 1000);
    } else {
      if (intervalRef.current) clearInterval(intervalRef.current);
    }
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, [phase, sleepStart]);

  const startSleep = useCallback(async (location: string) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const authToken = localStorage.getItem('authToken');
      const now = new Date();
      const res = await fetch('/api/sleep-log', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: authToken ? `Bearer ${authToken}` : '',
        },
        body: JSON.stringify({
          babyId,
          startTime: toUTCString(now),
          type: 'NAP',
          location,
        }),
      });
      const data = await res.json();
      if (data.success && data.data) {
        const logId = data.data.id;
        setActiveSleepId(logId);
        setSleepStart(now);
        setPhase('sleeping');
        onLog('sleep', `${t('Start Sleep')} — ${location}`);
        onUndoable({
          tileId: 'sleep',
          message: t('Sleep started'),
          undo: async () => {
            const ok = await undoDeleteLog('/api/sleep-log', logId);
            if (ok) {
              setPhase('awake');
              setActiveSleepId(null);
              setSleepStart(null);
              setElapsed(0);
            }
            return ok;
          },
        });
      }
    } catch (err) {
      console.error('Error starting sleep:', err);
    } finally {
      setSubmitting(false);
    }
  }, [babyId, toUTCString, onLog, onUndoable, submitting, t]);

  const endSleep = useCallback(async () => {
    if (submitting || !activeSleepId) return;
    setSubmitting(true);
    try {
      const authToken = localStorage.getItem('authToken');
      const now = new Date();
      const res = await fetch(`/api/sleep-log?id=${activeSleepId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: authToken ? `Bearer ${authToken}` : '',
        },
        body: JSON.stringify({ endTime: toUTCString(now) }),
      });
      const data = await res.json();
      if (data.success) {
        onLog('sleep', `${t('Wake Up')} — ${formatHMMSS(elapsed)}`);
        // Capture the session so undo can resume it (clear endTime, restore the timer).
        const endedId = activeSleepId;
        const endedStart = sleepStart;
        setPhase('awake');
        setActiveSleepId(null);
        setSleepStart(null);
        setElapsed(0);
        onUndoable({
          tileId: 'sleep',
          message: t('Sleep logged'),
          undo: async () => {
            try {
              const undoToken = localStorage.getItem('authToken');
              const undoRes = await fetch(`/api/sleep-log?id=${endedId}`, {
                method: 'PUT',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: undoToken ? `Bearer ${undoToken}` : '',
                },
                body: JSON.stringify({ endTime: null, duration: null }),
              });
              const undoData = await undoRes.json();
              if (undoData.success) {
                setActiveSleepId(endedId);
                setSleepStart(endedStart);
                setPhase('sleeping');
                return true;
              }
              return false;
            } catch (err) {
              console.error('Undo failed:', err);
              return false;
            }
          },
        });
      }
    } catch (err) {
      console.error('Error ending sleep:', err);
    } finally {
      setSubmitting(false);
    }
  }, [activeSleepId, sleepStart, elapsed, toUTCString, onLog, onUndoable, submitting, t]);

  let statusText: string | null = null;
  let buttons: ActionButton[];

  if (phase === 'sleeping') {
    statusText = `${t('Sleeping')}: ${formatHMMSS(elapsed)}`;
    buttons = [
      { key: 'wake', label: t('Wake Up'), onClick: endSleep, emphasized: true, disabled: submitting, wide: true },
    ];
  } else if (phase === 'selecting_location') {
    statusText = t('Select Location');
    buttons = [
      ...LOCATIONS.map(loc => ({
        key: loc,
        label: localizeSleepLocation(loc, t),
        onClick: () => startSleep(loc),
        disabled: submitting,
      })),
      { key: 'cancel', label: t('Cancel'), onClick: () => setPhase('awake'), cancel: true },
    ];
  } else {
    buttons = [
      { key: 'startSleep', label: t('Start Sleep'), onClick: () => setPhase('selecting_location'), wide: true, keepOpen: true },
    ];
  }

  return {
    id: 'sleep',
    icon: 'moon',
    label: t('Sleep'),
    statusText,
    active: phase === 'sleeping',
    question: phase === 'selecting_location',
    buttonsWrap: phase === 'selecting_location',
    buttons,
  };
}
