/**
 * Routine notification-cron logging.
 *
 * The notification cron runs every minute, so lines written on every run (starting,
 * nothing to clean up, per-baby timer checks) fill a server log with thousands of lines
 * a day. They are written only when NOTIFICATION_DEBUG=true; anything that actually
 * happens (notifications sent, records deleted, warnings, errors) is always logged.
 */
export function isNotificationDebugEnabled(): boolean {
  return process.env.NOTIFICATION_DEBUG === 'true';
}

export function notificationDebug(...args: unknown[]): void {
  if (isNotificationDebugEnabled()) {
    console.log(...args);
  }
}
