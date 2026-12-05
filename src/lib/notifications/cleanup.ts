import prisma from '../../../app/api/db';
import { isNotificationsEnabled, getNotificationConfig } from './config';
import { notificationDebug } from './debugLog';

/**
 * Cleanup failed push subscriptions
 * Deletes subscriptions where failureCount >= 5
 * @returns Number of subscriptions deleted
 */
export async function cleanupFailedSubscriptions(): Promise<number> {
  // Check if notifications are enabled
  if (!(await isNotificationsEnabled())) {
    notificationDebug('[Cleanup] Notifications disabled, skipping subscription cleanup');
    return 0; // No-op if disabled
  }

  notificationDebug('[Cleanup] Starting failed subscription cleanup...');
  try {
    // First, count how many will be deleted
    const countToDelete = await prisma.pushSubscription.count({
      where: {
        failureCount: {
          gte: 5,
        },
      },
    });

    if (countToDelete === 0) {
      notificationDebug('[Cleanup] No failed subscriptions to clean up (failureCount >= 5)');
      return 0;
    }

    console.log(`[Cleanup] Found ${countToDelete} subscription(s) with failureCount >= 5, deleting...`);
    const result = await prisma.pushSubscription.deleteMany({
      where: {
        failureCount: {
          gte: 5,
        },
      },
    });

    const deletedCount = result.count;
    if (deletedCount > 0) {
      console.log(`[Cleanup] ✓ Cleaned up ${deletedCount} failed push subscription(s)`);
    }

    return deletedCount;
  } catch (error) {
    console.error('[Cleanup] Error cleaning up failed subscriptions:', error);
    // Don't throw - this should never block cron execution
    return 0;
  }
}

/**
 * Cleanup old notification logs
 * Deletes logs older than the retention period (default 30 days)
 * @param retentionDays - Number of days to retain logs (default: 30)
 * @returns Number of logs deleted
 */
export async function cleanupOldNotificationLogs(
  retentionDays: number = 30
): Promise<number> {
  // Check if notifications are enabled
  if (!(await isNotificationsEnabled())) {
    notificationDebug('[Cleanup] Notifications disabled, skipping log cleanup');
    return 0; // No-op if disabled
  }

  notificationDebug(`[Cleanup] Starting old notification log cleanup (retention: ${retentionDays} days)...`);
  try {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - retentionDays);
    notificationDebug(`[Cleanup] Deleting logs older than ${cutoffDate.toISOString()}`);

    // First, count how many will be deleted
    const countToDelete = await prisma.notificationLog.count({
      where: {
        createdAt: {
          lt: cutoffDate,
        },
      },
    });

    if (countToDelete === 0) {
      notificationDebug(`[Cleanup] No old notification logs to clean up (older than ${retentionDays} days)`);
      return 0;
    }

    console.log(`[Cleanup] Found ${countToDelete} log(s) older than ${retentionDays} days, deleting...`);
    const result = await prisma.notificationLog.deleteMany({
      where: {
        createdAt: {
          lt: cutoffDate,
        },
      },
    });

    const deletedCount = result.count;
    if (deletedCount > 0) {
      console.log(`[Cleanup] ✓ Cleaned up ${deletedCount} old notification log(s) (older than ${retentionDays} days)`);
    }

    return deletedCount;
  } catch (error) {
    console.error('[Cleanup] Error cleaning up old notification logs:', error);
    // Don't throw - this should never block cron execution
    return 0;
  }
}

/**
 * Result of running cleanup operations
 */
export interface CleanupResult {
  subscriptionsCleaned: number;
  logsCleaned: number;
}

/**
 * Run all cleanup operations
 * @returns Summary of cleanup operations
 */
export async function runCleanup(): Promise<CleanupResult> {
  // Check if notifications are enabled
  if (!(await isNotificationsEnabled())) {
    notificationDebug('[Cleanup] Notifications disabled, skipping cleanup');
    return {
      subscriptionsCleaned: 0,
      logsCleaned: 0,
    };
  }

  notificationDebug('[Cleanup] Starting cleanup operations...');
  const startTime = Date.now();

  try {
    // Get retention days from DB config (with env var fallback)
    const config = await getNotificationConfig();
    let retentionDays = config?.logRetentionDays ?? 30;

    // Validate range
    retentionDays = Math.max(1, Math.min(365, retentionDays));

    notificationDebug(`[Cleanup] Using log retention period: ${retentionDays} days`);

    // Run cleanup operations
    const [subscriptionsCleaned, logsCleaned] = await Promise.all([
      cleanupFailedSubscriptions(),
      cleanupOldNotificationLogs(retentionDays),
    ]);

    const duration = Date.now() - startTime;
    const summary = `[Cleanup] Cleanup completed in ${duration}ms: ${subscriptionsCleaned} subscription(s) cleaned, ${logsCleaned} log(s) cleaned`;
    if (subscriptionsCleaned + logsCleaned > 0) {
      console.log(summary);
    } else {
      notificationDebug(summary);
    }

    return {
      subscriptionsCleaned,
      logsCleaned,
    };
  } catch (error) {
    console.error('[Cleanup] Error running cleanup:', error);
    // Don't throw - this should never block cron execution
    return {
      subscriptionsCleaned: 0,
      logsCleaned: 0,
    };
  }
}
