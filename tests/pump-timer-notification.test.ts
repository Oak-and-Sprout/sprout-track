import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NotificationEventType } from '@prisma/client';

const prisma = vi.hoisted(() => ({
  notificationPreference: {
    findMany: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  },
  pumpLog: { findFirst: vi.fn() },
  activeBreastFeed: { findUnique: vi.fn() },
  caretaker: { findUnique: vi.fn() },
  account: { findUnique: vi.fn() },
}));

vi.mock('@/app/api/db', () => ({ default: prisma }));
vi.mock('@/src/lib/notifications/config', () => ({
  isNotificationsEnabled: vi.fn().mockResolvedValue(true),
}));
vi.mock('@/src/lib/notifications/timerDispatch', () => ({
  dispatchTimerPush: vi.fn().mockResolvedValue(undefined),
}));

import { checkTimerExpirations } from '@/src/lib/notifications/timerCheck';
import { resetTimerNotificationState } from '@/src/lib/notifications/activityHook';
import { dispatchTimerPush } from '@/src/lib/notifications/timerDispatch';
import { loadTranslations } from '@/src/lib/notifications/i18n';

const MINUTE = 60 * 1000;
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * MINUTE);

const BABY = {
  id: 'baby1',
  firstName: 'Ada',
  lastName: 'L',
  feedWarningTime: '03:00',
  diaperWarningTime: '02:00',
  pumpWarningTime: '03:00',
  familyId: 'fam1',
  family: { slug: 'fam' },
};

function pumpPreference(overrides: Record<string, unknown> = {}) {
  return {
    id: 'pref1',
    eventType: NotificationEventType.PUMP_TIMER_EXPIRED,
    enabled: true,
    lastTimerNotifiedAt: null,
    timerIntervalMinutes: null,
    caretakerId: 'care1',
    accountId: null,
    familyId: 'fam1',
    subscription: {
      id: 'sub1',
      endpoint: 'https://push.example/x',
      p256dh: 'p',
      auth: 'a',
      accountId: null,
      caretakerId: 'care1',
    },
    baby: BABY,
    ...overrides,
  };
}

/** The latest pump log (by startTime) the timer check gets back. */
function lastPump(startedMinutesAgo: number, endedMinutesAgo: number | null) {
  prisma.pumpLog.findFirst.mockResolvedValue({
    startTime: minutesAgo(startedMinutesAgo),
    endTime: endedMinutesAgo === null ? null : minutesAgo(endedMinutesAgo),
  });
}

const dispatched = () => vi.mocked(dispatchTimerPush).mock.calls.map(([args]) => args);

describe('pump timer notifications', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prisma.notificationPreference.findMany.mockResolvedValue([pumpPreference()]);
    prisma.notificationPreference.update.mockResolvedValue({});
    prisma.caretaker.findUnique.mockResolvedValue({ language: 'en' });
  });

  // The prisma mock ignores where/select, so only this catches a missing
  // event type or warning-time field in the query.
  it('queries pump timer preferences along with the other timers', async () => {
    prisma.pumpLog.findFirst.mockResolvedValue(null);

    await checkTimerExpirations();

    const query = prisma.notificationPreference.findMany.mock.calls[0][0];
    expect(query.where.eventType.in).toContain(NotificationEventType.PUMP_TIMER_EXPIRED);
    expect(query.include.baby.select.pumpWarningTime).toBe(true);
  });

  it('sends a push once the last session ended longer ago than pumpWarningTime', async () => {
    lastPump(210, 190);

    expect(await checkTimerExpirations()).toBe(1);
    expect(dispatched()).toHaveLength(1);
    const [push] = dispatched();
    expect(push.eventType).toBe(NotificationEventType.PUMP_TIMER_EXPIRED);
    expect(push.payload.title).toBe('Pump Timer Expired');
    expect(push.payload.body).toBe('Last pump session for Ada was 3 hours 10 minutes ago');
    expect(push.payload.tag).toBe('timer-baby1-PUMP_TIMER_EXPIRED');
    expect(push.payload.data?.route).toBe('log-entry');
    expect(prisma.notificationPreference.update).toHaveBeenCalledWith({
      where: { id: 'pref1' },
      data: { lastTimerNotifiedAt: expect.any(Date) },
    });
  });

  it('counts from the end of the session, not its start', async () => {
    lastPump(200, 170);

    expect(await checkTimerExpirations()).toBe(0);
    expect(dispatchTimerPush).not.toHaveBeenCalled();
  });

  it('counts a session without an end time from its start', async () => {
    lastPump(200, null);

    expect(await checkTimerExpirations()).toBe(1);
    expect(dispatched()[0].payload.body).toBe('Last pump session for Ada was 3 hours 20 minutes ago');
  });

  it('uses the baby\'s own pumpWarningTime', async () => {
    prisma.notificationPreference.findMany.mockResolvedValue([
      pumpPreference({ baby: { ...BABY, pumpWarningTime: '04:00' } }),
    ]);
    lastPump(220, 200);

    expect(await checkTimerExpirations()).toBe(0);
  });

  it('treats a pumpWarningTime of 00:00 as off', async () => {
    prisma.notificationPreference.findMany.mockResolvedValue([
      pumpPreference({ baby: { ...BABY, pumpWarningTime: '00:00' } }),
    ]);
    lastPump(620, 600);

    expect(await checkTimerExpirations()).toBe(0);
  });

  it('does nothing when the baby has no pump logs', async () => {
    prisma.pumpLog.findFirst.mockResolvedValue(null);

    expect(await checkTimerExpirations()).toBe(0);
  });

  it('notifies once per expiration without a repeat interval', async () => {
    lastPump(320, 300);
    prisma.notificationPreference.findMany.mockResolvedValue([
      pumpPreference({ lastTimerNotifiedAt: minutesAgo(60) }),
    ]);

    expect(await checkTimerExpirations()).toBe(0);
  });

  it('notifies again once the repeat interval has passed', async () => {
    lastPump(320, 300);
    prisma.notificationPreference.findMany.mockResolvedValue([
      pumpPreference({ lastTimerNotifiedAt: minutesAgo(60), timerIntervalMinutes: 30 }),
    ]);

    expect(await checkTimerExpirations()).toBe(1);
  });

  it('localizes the notification for the subscriber', async () => {
    prisma.caretaker.findUnique.mockResolvedValue({ language: 'de' });
    lastPump(210, 190);

    await checkTimerExpirations();

    const de = loadTranslations('de');
    const [push] = dispatched();
    expect(push.payload.title).toBe(de['notification.timer.pump.title']);
    expect(push.payload.body).toBe(
      de['notification.timer.pump.body']
        .replace('{babyName}', 'Ada')
        .replace('{timeElapsed}', '3 Stunden 10 Minuten')
    );
  });
});

describe('resetTimerNotificationState', () => {
  it('clears the pump timer state when a pump is logged', async () => {
    await resetTimerNotificationState('baby1', 'pump');

    expect(prisma.notificationPreference.updateMany).toHaveBeenCalledWith({
      where: { babyId: 'baby1', eventType: NotificationEventType.PUMP_TIMER_EXPIRED },
      data: { lastTimerNotifiedAt: null },
    });
  });
});
