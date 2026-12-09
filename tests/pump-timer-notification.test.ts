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

/**
 * The timer check asks for two rows: the latest finished session (by endTime)
 * and the latest record without an end time (by startTime).
 */
function pumpLogs({ lastEndedAt, lastOpenStartedAt }: { lastEndedAt?: Date; lastOpenStartedAt?: Date }) {
  prisma.pumpLog.findFirst.mockImplementation(async ({ where }: { where: { endTime: unknown } }) => {
    if (where.endTime === null) {
      return lastOpenStartedAt ? { startTime: lastOpenStartedAt } : null;
    }
    return lastEndedAt ? { endTime: lastEndedAt } : null;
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

  it('queries pump timer preferences along with the other timers', async () => {
    pumpLogs({});

    await checkTimerExpirations();

    const query = prisma.notificationPreference.findMany.mock.calls[0][0];
    expect(query.where.eventType.in).toContain(NotificationEventType.PUMP_TIMER_EXPIRED);
    expect(query.include.baby.select.pumpWarningTime).toBe(true);
  });

  it('sends a push once the last session ended longer ago than pumpWarningTime', async () => {
    pumpLogs({ lastEndedAt: minutesAgo(190) });

    const sent = await checkTimerExpirations();

    expect(sent).toBe(1);
    expect(dispatched()).toHaveLength(1);
    const [push] = dispatched();
    expect(push.eventType).toBe(NotificationEventType.PUMP_TIMER_EXPIRED);
    expect(push.payload.title).toBe('Pump Timer Expired');
    expect(push.payload.body).toBe('Last pump session for Ada was 3 hours 10 minutes ago');
    expect(push.payload.tag).toBe('timer-baby1-PUMP_TIMER_EXPIRED');
    expect(push.payload.data?.route).toBe('log-entry');
    expect(prisma.notificationPreference.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'pref1' }, data: { lastTimerNotifiedAt: expect.any(Date) } })
    );
  });

  it('stays quiet before pumpWarningTime is reached', async () => {
    pumpLogs({ lastEndedAt: minutesAgo(170) });

    expect(await checkTimerExpirations()).toBe(0);
    expect(dispatchTimerPush).not.toHaveBeenCalled();
  });

  it('uses the baby\'s own pumpWarningTime', async () => {
    prisma.notificationPreference.findMany.mockResolvedValue([
      pumpPreference({ baby: { ...BABY, pumpWarningTime: '04:00' } }),
    ]);
    pumpLogs({ lastEndedAt: minutesAgo(200) });

    expect(await checkTimerExpirations()).toBe(0);
  });

  it('counts an in-progress session from its start, like the pump tile', async () => {
    // Previous session ended 4 hours ago, a new one started 10 minutes ago.
    pumpLogs({ lastEndedAt: minutesAgo(240), lastOpenStartedAt: minutesAgo(10) });

    expect(await checkTimerExpirations()).toBe(0);
  });

  it('counts an older record without an end time from its start', async () => {
    pumpLogs({ lastOpenStartedAt: minutesAgo(200) });

    expect(await checkTimerExpirations()).toBe(1);
    expect(dispatched()[0].payload.body).toBe('Last pump session for Ada was 3 hours 20 minutes ago');
  });

  it('does not let an old open record outweigh a newer finished session', async () => {
    pumpLogs({ lastEndedAt: minutesAgo(60), lastOpenStartedAt: minutesAgo(600) });

    expect(await checkTimerExpirations()).toBe(0);
  });

  it('does nothing when the baby has no pump logs', async () => {
    pumpLogs({});

    expect(await checkTimerExpirations()).toBe(0);
  });

  it('treats a pumpWarningTime of 00:00 as off', async () => {
    prisma.notificationPreference.findMany.mockResolvedValue([
      pumpPreference({ baby: { ...BABY, pumpWarningTime: '00:00' } }),
    ]);
    pumpLogs({ lastEndedAt: minutesAgo(600) });

    expect(await checkTimerExpirations()).toBe(0);
  });

  it('notifies once per expiration unless a repeat interval is set', async () => {
    pumpLogs({ lastEndedAt: minutesAgo(300) });
    prisma.notificationPreference.findMany.mockResolvedValue([
      pumpPreference({ lastTimerNotifiedAt: minutesAgo(60) }),
    ]);
    expect(await checkTimerExpirations()).toBe(0);

    prisma.notificationPreference.findMany.mockResolvedValue([
      pumpPreference({ lastTimerNotifiedAt: minutesAgo(60), timerIntervalMinutes: 30 }),
    ]);
    expect(await checkTimerExpirations()).toBe(1);
  });

  it('localizes the notification for the subscriber', async () => {
    prisma.caretaker.findUnique.mockResolvedValue({ language: 'de' });
    pumpLogs({ lastEndedAt: minutesAgo(190) });

    await checkTimerExpirations();

    const [push] = dispatched();
    expect(push.payload.title).toBe('Abpumptimer abgelaufen');
    expect(push.payload.body).toBe('Letzte Abpumpsitzung für Ada vor 3 Stunden 10 Minuten');
  });

  it('a logged pump resets the pump timer state', async () => {
    await resetTimerNotificationState('baby1', 'pump');

    expect(prisma.notificationPreference.updateMany).toHaveBeenCalledWith({
      where: { babyId: 'baby1', eventType: NotificationEventType.PUMP_TIMER_EXPIRED },
      data: { lastTimerNotifiedAt: null },
    });
  });

  it('a feed does not reset the pump timer state', async () => {
    await resetTimerNotificationState('baby1', 'feed');

    const eventTypes = prisma.notificationPreference.updateMany.mock.calls.map(([args]) => args.where.eventType);
    expect(eventTypes).not.toContain(NotificationEventType.PUMP_TIMER_EXPIRED);
  });
});
