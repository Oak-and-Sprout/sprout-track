import { describe, it, expect, vi, beforeEach } from 'vitest';

// Push services treat a message without an Urgency header as "normal", and
// Android defers those while the device is in Doze — the reminder only appeared
// once the screen was switched on. Timer reminders must ask for "high".
const { sendNotificationRaw } = vi.hoisted(() => ({ sendNotificationRaw: vi.fn() }));

vi.mock('@/app/api/db', () => ({ default: {} }));

vi.mock('@/src/lib/notifications/config', () => ({
  getDecryptedNotificationConfig: vi.fn(),
  isWebPushInitialized: () => true,
  setWebPushInitialized: vi.fn(),
}));

vi.mock('web-push', () => ({
  setVapidDetails: vi.fn(),
  sendNotification: sendNotificationRaw,
}));

import { sendNotification } from '@/src/lib/notifications/push';

const SUB = { endpoint: 'https://push.example/x', p256dh: 'p', auth: 'a' };
const PAYLOAD = { title: 'T', body: 'B' };

describe('sendNotification urgency', () => {
  beforeEach(() => {
    sendNotificationRaw.mockReset();
    sendNotificationRaw.mockResolvedValue(undefined);
  });

  it('asks for high urgency by default', async () => {
    await sendNotification(SUB, PAYLOAD);

    expect(sendNotificationRaw.mock.calls[0][2]).toEqual({ urgency: 'high' });
  });

  it('lets the caller override urgency and keeps other options', async () => {
    await sendNotification(SUB, PAYLOAD, { urgency: 'low', TTL: 60 });

    expect(sendNotificationRaw.mock.calls[0][2]).toEqual({ urgency: 'low', TTL: 60 });
  });
});
