'use client';

import React, { useEffect, useState } from 'react';
import { Baby, NotificationEventType } from '@prisma/client';
import { Button } from '@/src/components/ui/button';
import { Input } from '@/src/components/ui/input';
import { Label } from '@/src/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/src/components/ui/select';
import { Switch } from '@/src/components/ui/switch';
import { useToast } from '@/src/components/ui/toast';
import { useLocalization } from '@/src/context/localization';
import { useTimezone } from '@/app/context/timezone';
import { formatDateTimeDisplay } from '@/src/utils/dateFormat';
import {
  checkPushSupport,
  requestNotificationPermission,
  getVapidPublicKey,
  subscribeToPush,
  sendSubscriptionToServer,
  unsubscribeFromPush,
  getCurrentSubscription,
  checkSubscriptionStatus,
} from '@/src/lib/notifications/client';
import { Card, CardContent } from '@/src/components/ui/card';
import { Loader2, Trash2, Bell, BellOff, ChevronDown, ChevronUp } from 'lucide-react';
import { isNativeApp } from '@/src/utils/native-app';

const ALL_ACTIVITY_TYPES = [
  'feed', 'diaper', 'sleep', 'bath', 'pump', 'medicine', 'supplement', 'play', 'note', 'milestone', 'measurement',
] as const;

interface NotificationSettingsProps {
  babies: Baby[];
  loading: boolean;
}

interface PushSubscription {
  id: string;
  endpoint: string;
  deviceLabel: string | null;
  userAgent: string | null;
  failureCount: number;
  lastFailureAt: string | null;
  lastSuccessAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface NotificationPreference {
  id: string;
  // null for native-push preferences — there is no PushSubscription to hang
  // one off of inside a WKWebView / Android System WebView.
  subscriptionId: string | null;
  babyId: string;
  eventType: NotificationEventType;
  activityTypes: string | null;
  timerIntervalMinutes: number | null;
  lastTimerNotifiedAt: string | null;
  enabled: boolean;
  subscription: {
    id: string;
    deviceLabel: string | null;
    endpoint: string;
  } | null;
  baby: {
    id: string;
    firstName: string;
    lastName: string;
  };
}

/**
 * A "device" the per-baby preference grid is rendered for. In a normal
 * browser this is one entry per registered PushSubscription. Inside the
 * shell there is no PushSubscription at all (native push has no equivalent
 * of a browser subscription to register), so it's a single synthetic entry
 * with id: null — the shell's own push-intro screen is what actually
 * requests OS permission and registers the DeviceToken; by the time this
 * component renders, that's already done (or the user hasn't opted in, in
 * which case toggling here is inert until they do).
 */
interface DeviceEntry {
  id: string | null;
  label: string;
}

export default function NotificationSettings({
  babies,
  loading: parentLoading,
}: NotificationSettingsProps) {
  const { t } = useLocalization();
  const { dateFormat, timeFormat } = useTimezone();
  const { showToast } = useToast();
  const [subscriptions, setSubscriptions] = useState<PushSubscription[]>([]);
  const [preferences, setPreferences] = useState<NotificationPreference[]>([]);
  const [loading, setLoading] = useState(false);
  const [subscribing, setSubscribing] = useState(false);
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [subscriptionId, setSubscriptionId] = useState<string | undefined>();
  const [expandedActivities, setExpandedActivities] = useState<Record<string, boolean>>({});
  // isNativeApp() reads navigator, which doesn't exist during SSR — reading
  // it inline during render would be false on the server and true after
  // hydration, causing a hydration mismatch. Read it once into state instead
  // (same pattern as side-nav and AccountSettingsTab).
  const [inShell, setInShell] = useState(false);
  useEffect(() => {
    setInShell(isNativeApp());
  }, []);

  // Fetch subscriptions and preferences
  const fetchData = async () => {
    try {
      setLoading(true);
      console.log('[NotificationSettings] Fetching notification data...');
      const authToken = localStorage.getItem('authToken');
      const headers: HeadersInit = authToken
        ? { Authorization: `Bearer ${authToken}` }
        : {};

      const [subscriptionsResponse, preferencesResponse, statusResponse] =
        await Promise.all([
          fetch('/api/notifications/subscriptions', { headers }),
          fetch('/api/notifications/preferences', { headers }),
          checkSubscriptionStatus(),
        ]);

      if (subscriptionsResponse.ok) {
        const subsData = await subscriptionsResponse.json();
        if (subsData.success) {
          const subs = subsData.data || [];
          setSubscriptions(subs);
          console.log(`[NotificationSettings] Loaded ${subs.length} subscription(s)`);
        }
      } else {
        console.warn('[NotificationSettings] Failed to fetch subscriptions:', subscriptionsResponse.status);
      }

      if (preferencesResponse.ok) {
        const prefsData = await preferencesResponse.json();
        if (prefsData.success) {
          const prefs = prefsData.data || [];
          setPreferences(prefs);
          console.log(`[NotificationSettings] Loaded ${prefs.length} preference(s)`);
        }
      } else {
        console.warn('[NotificationSettings] Failed to fetch preferences:', preferencesResponse.status);
      }

      setIsSubscribed(statusResponse.isSubscribed);
      setSubscriptionId(statusResponse.subscriptionId);
      console.log('[NotificationSettings] Subscription status:', {
        isSubscribed: statusResponse.isSubscribed,
        subscriptionId: statusResponse.subscriptionId,
      });
    } catch (error) {
      console.error('[NotificationSettings] Error fetching notification data:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    console.log('[NotificationSettings] Component mounted, parentLoading:', parentLoading);
    if (!parentLoading) {
      fetchData();
    }
    return () => {
      console.log('[NotificationSettings] Component unmounting');
    };
  }, [parentLoading]);

  // Handle enabling notifications
  const handleEnableNotifications = async () => {
    try {
      setSubscribing(true);

      // Check browser support
      if (!checkPushSupport()) {
        showToast({
          variant: 'error',
          title: t('Error'),
          message: t('Your browser does not support push notifications'),
          duration: 5000,
        });
        return;
      }

      // Request permission
      const permission = await requestNotificationPermission();
      if (permission !== 'granted') {
        showToast({
          variant: 'error',
          title: t('Error'),
          message: t('Notification permission denied'),
          duration: 5000,
        });
        return;
      }

      // Get VAPID key and subscribe
      console.log('Getting VAPID public key...');
      const publicKey = await getVapidPublicKey();
      console.log('VAPID public key retrieved, length:', publicKey.length);
      
      console.log('Registering service worker and subscribing to push...');
      const subscription = await subscribeToPush(publicKey);
      console.log('Push subscription created, endpoint:', subscription.endpoint);

      // Send to server
      const deviceLabel = navigator.userAgent.includes('Mobile')
        ? 'Mobile Device'
        : 'Desktop Device';
      console.log('Sending subscription to server...');
      const subId = await sendSubscriptionToServer(
        subscription,
        deviceLabel,
        navigator.userAgent
      );
      console.log('Subscription saved to server, ID:', subId);

      showToast({
        variant: 'success',
        title: t('Success'),
        message: t('Notifications enabled successfully'),
        duration: 3000,
      });

      await fetchData();
    } catch (error: any) {
      console.error('Error enabling notifications:', error);
      console.error('Error details:', {
        message: error?.message,
        stack: error?.stack,
        name: error?.name,
      });
      showToast({
        variant: 'error',
        title: t('Error'),
        message: error?.message || t('Failed to subscribe to notifications'),
        duration: 5000,
      });
    } finally {
      setSubscribing(false);
    }
  };

  // Handle removing a device
  const handleRemoveDevice = async (subscription: PushSubscription) => {
    try {
      console.log('[NotificationSettings] Removing device:', {
        id: subscription.id,
        deviceLabel: subscription.deviceLabel,
        endpoint: subscription.endpoint?.substring(0, 50) + '...',
      });
      const authToken = localStorage.getItem('authToken');
      const response = await fetch(
        `/api/notifications/subscriptions/${subscription.id}`,
        {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${authToken}`,
          },
        }
      );

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || t('Failed to unsubscribe'));
      }

      console.log('[NotificationSettings] Device removed from server successfully');

      // Also unsubscribe from browser
      if (subscription.endpoint) {
        console.log('[NotificationSettings] Unsubscribing from browser push...');
        await unsubscribeFromPush(subscription.endpoint).catch((err) => {
          console.warn('[NotificationSettings] Error unsubscribing from browser (non-critical):', err);
        });
      }

      showToast({
        variant: 'success',
        title: t('Success'),
        message: t('Device removed successfully'),
        duration: 3000,
      });

      await fetchData();
    } catch (error: any) {
      console.error('[NotificationSettings] Error removing device:', error);
      showToast({
        variant: 'error',
        title: t('Error'),
        message: error.message || t('Failed to unsubscribe'),
        duration: 5000,
      });
    }
  };

  // Handle preference update. subscriptionId is null for the native (shell)
  // device entry — the server derives ownership from the auth token instead.
  const handlePreferenceUpdate = async (
    subscriptionId: string | null,
    babyId: string,
    eventType: NotificationEventType,
    updates: {
      enabled?: boolean;
      activityTypes?: string[] | null;
      timerIntervalMinutes?: number | null;
    }
  ) => {
    try {
      console.log('[NotificationSettings] Updating preference:', {
        subscriptionId,
        babyId,
        eventType,
        updates,
      });
      const authToken = localStorage.getItem('authToken');
      const response = await fetch('/api/notifications/preferences', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          ...(subscriptionId ? { subscriptionId } : {}),
          babyId,
          eventType,
          ...updates,
        }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || t('Failed to save preferences'));
      }

      const responseData = await response.json();
      console.log('[NotificationSettings] Preference updated successfully:', responseData);
      await fetchData();
    } catch (error: any) {
      console.error('[NotificationSettings] Error updating preference:', error);
      showToast({
        variant: 'error',
        title: t('Error'),
        message: error.message || t('Failed to save preferences'),
        duration: 5000,
      });
    }
  };

  // Get preference for a device (subscription id, or null for the native
  // shell device), baby, and event type
  const getPreference = (
    subscriptionId: string | null,
    babyId: string,
    eventType: NotificationEventType
  ): NotificationPreference | undefined => {
    return preferences.find(
      (p) =>
        p.subscriptionId === subscriptionId &&
        p.babyId === babyId &&
        p.eventType === eventType
    );
  };

  // Devices to render the per-baby preference grid for. In the shell there
  // is no PushSubscription — a single synthetic "this device" entry stands
  // in for it, keyed by subscriptionId: null.
  const deviceEntries: DeviceEntry[] = inShell
    ? [{ id: null, label: t('This Device') }]
    : subscriptions.map((s) => ({ id: s.id, label: s.deviceLabel || t('Device') }));

  // Parse activity types from JSON string
  const parseActivityTypes = (activityTypes: string | null): string[] => {
    if (!activityTypes) return [];
    try {
      return JSON.parse(activityTypes);
    } catch {
      return [];
    }
  };

  if (loading && subscriptions.length === 0) {
    return (
      <div className="border-t border-slate-200 pt-6">
        <div role="status" className="flex items-center justify-center py-8">
          <Loader2 aria-hidden="true" className="h-6 w-6 animate-spin text-gray-400" />
          <span className="sr-only">{t('Loading...')}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="border-t border-slate-200 pt-6">
      <h3 className="form-label mb-4">{t('Push Notifications')}</h3>

      {/* Enable Notifications Button - show when browser isn't subscribed OR no server subscriptions.
          Not shown in the shell: web-push subscribe (service worker, VAPID) can't work in a
          WKWebView / Android System WebView, and OS permission + DeviceToken registration is
          handled by the shell's own push-intro screen before this page is ever reached. The
          per-baby grid below is the native "enable" surface instead. */}
      {!inShell && (!isSubscribed || subscriptions.length === 0) && (
        <div className="mb-6">
          <Button
            onClick={handleEnableNotifications}
            disabled={subscribing || parentLoading}
            className="w-full sm:w-auto"
          >
            {subscribing ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />
                {t('Enabling...')}
              </>
            ) : (
              <>
                <Bell className="h-4 w-4 mr-2" aria-hidden="true" />
                {t('Enable Notifications')}
              </>
            )}
          </Button>
        </div>
      )}

      {/* Device Management */}
      {subscriptions.length > 0 && (
        <div className="space-y-4 mb-6">
          <Label className="form-label">{t('Registered Devices')}</Label>
          <div className="space-y-2">
            {subscriptions.map((subscription) => (
              <Card key={subscription.id}>
                <CardContent className="flex items-center justify-between p-3">
                  <div className="flex-1">
                    <Label className="form-label">
                      {subscription.deviceLabel || t('Device')}
                    </Label>
                    <div className="text-sm text-gray-500">
                      {subscription.lastSuccessAt
                        ? `${t('Last Success')}: ${formatDateTimeDisplay(new Date(
                            subscription.lastSuccessAt
                          ), dateFormat, timeFormat)}`
                        : subscription.lastFailureAt
                        ? `${t('Last Failure')}: ${formatDateTimeDisplay(new Date(
                            subscription.lastFailureAt
                          ), dateFormat, timeFormat)}`
                        : ''}
                      {subscription.failureCount > 0 && (
                        <span className="ml-2 text-red-600">
                          ({subscription.failureCount} {t('Failures')})
                        </span>
                      )}
                    </div>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleRemoveDevice(subscription)}
                    disabled={loading}
                  >
                    <Trash2 className="h-4 w-4 mr-2" aria-hidden="true" />
                    {t('Remove Device')}
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}


      {/* Per-Baby Configuration */}
      {deviceEntries.length > 0 && babies.length > 0 && (
        <div className="space-y-6">
          <Label className="form-label">{t('Notification Preferences')}</Label>
          {babies.map((baby) => (
            <Card key={baby.id}>
            <CardContent className="space-y-4 p-4">
              <Label className="form-label text-base">
                {baby.firstName} {baby.lastName}
              </Label>

              {deviceEntries.map((device) => (
                <div key={device.id ?? 'native'} className="space-y-4 pl-4 border-l-2 border-slate-200">
                  <div className="text-sm text-gray-600">
                    {device.label}
                  </div>

                  {/* Activity Created Preference */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label
                        className="text-sm"
                        htmlFor={`activity-created-${device.id}-${baby.id}`}
                      >
                        {t('Activity Created')}
                      </Label>
                      <Switch
                        id={`activity-created-${device.id}-${baby.id}`}
                        checked={
                          getPreference(
                            device.id,
                            baby.id,
                            NotificationEventType.ACTIVITY_CREATED
                          )?.enabled ?? false
                        }
                        onCheckedChange={(checked) =>
                          handlePreferenceUpdate(
                            device.id,
                            baby.id,
                            NotificationEventType.ACTIVITY_CREATED,
                            { enabled: checked }
                          )
                        }
                        disabled={loading}
                      />
                    </div>
                    {/* Activity Type Sub-Selections */}
                    {getPreference(
                      device.id,
                      baby.id,
                      NotificationEventType.ACTIVITY_CREATED
                    )?.enabled && (
                      <div className="space-y-2">
                        <button
                          type="button"
                          className="flex items-center gap-1 text-xs text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
                          onClick={() => {
                            const key = `${device.id}-${baby.id}`;
                            setExpandedActivities((prev) => ({
                              ...prev,
                              [key]: !prev[key],
                            }));
                          }}
                        >
                          {expandedActivities[`${device.id}-${baby.id}`] ? (
                            <ChevronUp className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="h-3 w-3" aria-hidden="true" />
                          )}
                          {t('Select Activities')}
                        </button>
                        {expandedActivities[`${device.id}-${baby.id}`] && (
                          <div className="grid grid-cols-2 gap-2 pl-2">
                            {ALL_ACTIVITY_TYPES.map((actType) => {
                              const pref = getPreference(
                                device.id,
                                baby.id,
                                NotificationEventType.ACTIVITY_CREATED
                              );
                              const currentTypes = parseActivityTypes(pref?.activityTypes ?? null);
                              const isAll = currentTypes.length === 0;
                              const isChecked = isAll || currentTypes.includes(actType);
                              return (
                                <label
                                  key={actType}
                                  className="flex items-center gap-2 text-sm cursor-pointer"
                                >
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={(e) => {
                                      let newTypes: string[];
                                      if (isAll) {
                                        // Was "all" - uncheck this one means select all except this
                                        newTypes = ALL_ACTIVITY_TYPES.filter((at) => at !== actType) as unknown as string[];
                                      } else if (e.target.checked) {
                                        newTypes = [...currentTypes, actType];
                                      } else {
                                        newTypes = currentTypes.filter((at) => at !== actType);
                                      }
                                      // If all selected, save as null (meaning all)
                                      const saveTypes =
                                        newTypes.length === ALL_ACTIVITY_TYPES.length ? null : newTypes;
                                      handlePreferenceUpdate(
                                        device.id,
                                        baby.id,
                                        NotificationEventType.ACTIVITY_CREATED,
                                        { activityTypes: saveTypes }
                                      );
                                    }}
                                    disabled={loading}
                                    className="rounded border-gray-300"
                                  />
                                  <Label className="form-label capitalize cursor-pointer">
                                    {t(actType.charAt(0).toUpperCase() + actType.slice(1))}
                                  </Label>
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Feed Timer Expired Preference */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label
                        className="text-sm"
                        htmlFor={`feed-timer-expired-${device.id}-${baby.id}`}
                      >
                        {t('Feed Timer Expired')}
                      </Label>
                      <Switch
                        id={`feed-timer-expired-${device.id}-${baby.id}`}
                        checked={
                          getPreference(
                            device.id,
                            baby.id,
                            NotificationEventType.FEED_TIMER_EXPIRED
                          )?.enabled ?? false
                        }
                        onCheckedChange={(checked) =>
                          handlePreferenceUpdate(
                            device.id,
                            baby.id,
                            NotificationEventType.FEED_TIMER_EXPIRED,
                            { enabled: checked }
                          )
                        }
                        disabled={loading}
                      />
                    </div>
                    {getPreference(
                      device.id,
                      baby.id,
                      NotificationEventType.FEED_TIMER_EXPIRED
                    )?.enabled && (
                      <Select
                        value={
                          getPreference(
                            device.id,
                            baby.id,
                            NotificationEventType.FEED_TIMER_EXPIRED
                          )?.timerIntervalMinutes?.toString() || 'null'
                        }
                        onValueChange={(value) =>
                          handlePreferenceUpdate(
                            device.id,
                            baby.id,
                            NotificationEventType.FEED_TIMER_EXPIRED,
                            {
                              timerIntervalMinutes:
                                value === 'null' ? null : parseInt(value),
                            }
                          )
                        }
                        disabled={loading}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder={t('Repeat Interval')} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="null">
                            {t('Once per expiration')}
                          </SelectItem>
                          <SelectItem value="15">{t('Every 15 minutes')}</SelectItem>
                          <SelectItem value="30">{t('Every 30 minutes')}</SelectItem>
                          <SelectItem value="60">{t('Every hour')}</SelectItem>
                          <SelectItem value="120">{t('Every 2 hours')}</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  </div>

                  {/* Diaper Timer Expired Preference */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label
                        className="text-sm"
                        htmlFor={`diaper-timer-expired-${device.id}-${baby.id}`}
                      >
                        {t('Diaper Timer Expired')}
                      </Label>
                      <Switch
                        id={`diaper-timer-expired-${device.id}-${baby.id}`}
                        checked={
                          getPreference(
                            device.id,
                            baby.id,
                            NotificationEventType.DIAPER_TIMER_EXPIRED
                          )?.enabled ?? false
                        }
                        onCheckedChange={(checked) =>
                          handlePreferenceUpdate(
                            device.id,
                            baby.id,
                            NotificationEventType.DIAPER_TIMER_EXPIRED,
                            { enabled: checked }
                          )
                        }
                        disabled={loading}
                      />
                    </div>
                    {getPreference(
                      device.id,
                      baby.id,
                      NotificationEventType.DIAPER_TIMER_EXPIRED
                    )?.enabled && (
                      <Select
                        value={
                          getPreference(
                            device.id,
                            baby.id,
                            NotificationEventType.DIAPER_TIMER_EXPIRED
                          )?.timerIntervalMinutes?.toString() || 'null'
                        }
                        onValueChange={(value) =>
                          handlePreferenceUpdate(
                            device.id,
                            baby.id,
                            NotificationEventType.DIAPER_TIMER_EXPIRED,
                            {
                              timerIntervalMinutes:
                                value === 'null' ? null : parseInt(value),
                            }
                          )
                        }
                        disabled={loading}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder={t('Repeat Interval')} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="null">
                            {t('Once per expiration')}
                          </SelectItem>
                          <SelectItem value="15">{t('Every 15 minutes')}</SelectItem>
                          <SelectItem value="30">{t('Every 30 minutes')}</SelectItem>
                          <SelectItem value="60">{t('Every hour')}</SelectItem>
                          <SelectItem value="120">{t('Every 2 hours')}</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  </div>

                  {/* Pump Timer Expired Preference */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label
                        className="text-sm"
                        htmlFor={`pump-timer-expired-${device.id}-${baby.id}`}
                      >
                        {t('Pump Timer Expired')}
                      </Label>
                      <Switch
                        id={`pump-timer-expired-${device.id}-${baby.id}`}
                        checked={
                          getPreference(
                            device.id,
                            baby.id,
                            NotificationEventType.PUMP_TIMER_EXPIRED
                          )?.enabled ?? false
                        }
                        onCheckedChange={(checked) =>
                          handlePreferenceUpdate(
                            device.id,
                            baby.id,
                            NotificationEventType.PUMP_TIMER_EXPIRED,
                            { enabled: checked }
                          )
                        }
                        disabled={loading}
                      />
                    </div>
                    {getPreference(
                      device.id,
                      baby.id,
                      NotificationEventType.PUMP_TIMER_EXPIRED
                    )?.enabled && (
                      <Select
                        value={
                          getPreference(
                            device.id,
                            baby.id,
                            NotificationEventType.PUMP_TIMER_EXPIRED
                          )?.timerIntervalMinutes?.toString() || 'null'
                        }
                        onValueChange={(value) =>
                          handlePreferenceUpdate(
                            device.id,
                            baby.id,
                            NotificationEventType.PUMP_TIMER_EXPIRED,
                            {
                              timerIntervalMinutes:
                                value === 'null' ? null : parseInt(value),
                            }
                          )
                        }
                        disabled={loading}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder={t('Repeat Interval')} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="null">
                            {t('Once per expiration')}
                          </SelectItem>
                          <SelectItem value="15">{t('Every 15 minutes')}</SelectItem>
                          <SelectItem value="30">{t('Every 30 minutes')}</SelectItem>
                          <SelectItem value="60">{t('Every hour')}</SelectItem>
                          <SelectItem value="120">{t('Every 2 hours')}</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  </div>

                  {/* Medicine Timer Expired Preference */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label
                        className="text-sm"
                        htmlFor={`medicine-timer-expired-${device.id}-${baby.id}`}
                      >
                        {t('Medicine Timer Expired')}
                      </Label>
                      <Switch
                        id={`medicine-timer-expired-${device.id}-${baby.id}`}
                        checked={
                          getPreference(
                            device.id,
                            baby.id,
                            NotificationEventType.MEDICINE_TIMER_EXPIRED
                          )?.enabled ?? false
                        }
                        onCheckedChange={(checked) =>
                          handlePreferenceUpdate(
                            device.id,
                            baby.id,
                            NotificationEventType.MEDICINE_TIMER_EXPIRED,
                            { enabled: checked }
                          )
                        }
                        disabled={loading}
                      />
                    </div>
                    {getPreference(
                      device.id,
                      baby.id,
                      NotificationEventType.MEDICINE_TIMER_EXPIRED
                    )?.enabled && (
                      <Select
                        value={
                          getPreference(
                            device.id,
                            baby.id,
                            NotificationEventType.MEDICINE_TIMER_EXPIRED
                          )?.timerIntervalMinutes?.toString() || 'null'
                        }
                        onValueChange={(value) =>
                          handlePreferenceUpdate(
                            device.id,
                            baby.id,
                            NotificationEventType.MEDICINE_TIMER_EXPIRED,
                            {
                              timerIntervalMinutes:
                                value === 'null' ? null : parseInt(value),
                            }
                          )
                        }
                        disabled={loading}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder={t('Repeat Interval')} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="null">
                            {t('Once per expiration')}
                          </SelectItem>
                          <SelectItem value="15">{t('Every 15 minutes')}</SelectItem>
                          <SelectItem value="30">{t('Every 30 minutes')}</SelectItem>
                          <SelectItem value="60">{t('Every hour')}</SelectItem>
                          <SelectItem value="120">{t('Every 2 hours')}</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                </div>
              ))}
            </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
