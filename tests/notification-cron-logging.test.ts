import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  pushSubscription: { count: vi.fn(), deleteMany: vi.fn() },
  notificationLog: { count: vi.fn(), deleteMany: vi.fn() },
  notificationPreference: { findMany: vi.fn() },
}));

vi.mock('@/app/api/db', () => ({ default: prismaMock }));
vi.mock('@/src/lib/notifications/config', () => ({
  isNotificationsEnabled: vi.fn().mockResolvedValue(true),
  getNotificationConfig: vi.fn().mockResolvedValue({ logRetentionDays: 30 }),
}));

import { runCleanup } from '@/src/lib/notifications/cleanup';
import { checkTimerExpirations } from '@/src/lib/notifications/timerCheck';

// The notification cron runs every minute. A run with nothing to do used to write
// eleven lines, so the server log was almost entirely cron output.
describe('notification cron logging', () => {
  let log: MockInstance<typeof console.log>;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.NOTIFICATION_DEBUG;
    log = vi.spyOn(console, 'log').mockImplementation(() => {});
    prismaMock.pushSubscription.count.mockResolvedValue(0);
    prismaMock.notificationLog.count.mockResolvedValue(0);
    prismaMock.notificationPreference.findMany.mockResolvedValue([]);
  });

  afterEach(() => {
    log.mockRestore();
    delete process.env.NOTIFICATION_DEBUG;
  });

  it('writes nothing when there is nothing to clean up or send', async () => {
    await checkTimerExpirations();
    await runCleanup();
    expect(log).not.toHaveBeenCalled();
  });

  it('still logs what the cleanup deleted', async () => {
    prismaMock.pushSubscription.count.mockResolvedValue(2);
    prismaMock.pushSubscription.deleteMany.mockResolvedValue({ count: 2 });

    const result = await runCleanup();

    expect(result.subscriptionsCleaned).toBe(2);
    const lines: string[] = log.mock.calls.map((call: unknown[]) => String(call[0]));
    expect(lines.some((line) => line.includes('Cleaned up 2 failed push subscription(s)'))).toBe(true);
    expect(lines.some((line) => line.includes('Cleanup completed'))).toBe(true);
  });

  it('writes the routine lines with NOTIFICATION_DEBUG=true', async () => {
    process.env.NOTIFICATION_DEBUG = 'true';
    await checkTimerExpirations();
    await runCleanup();
    const lines: string[] = log.mock.calls.map((call: unknown[]) => String(call[0]));
    expect(lines).toContain('[TimerCheck] Starting timer expiration check...');
    expect(lines).toContain('[Cleanup] Starting cleanup operations...');
  });
});
