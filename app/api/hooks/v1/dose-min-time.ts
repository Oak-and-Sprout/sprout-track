/**
 * Normalizes a stored Medicine.doseMinTime to the hooks API contract:
 * `DD:HH:MM`, or `null` when no interval is set. Stored values may be empty
 * (saved from the UI with no interval) or legacy two-part `HH:MM`; anything
 * unparseable is reported as `null`.
 */
export function normalizeDoseMinTime(value: string | null | undefined): string | null {
  const parts = typeof value === 'string' ? value.trim().split(':') : [];
  if ((parts.length !== 2 && parts.length !== 3) || !parts.every((part) => /^\d+$/.test(part))) return null;
  const [minutes, hours, days = 0] = parts.map(Number).reverse();
  if (minutes > 59 || (parts.length === 3 && hours > 23)) return null;
  return [days + Math.floor(hours / 24), hours % 24, minutes].map((n) => String(n).padStart(2, '0')).join(':');
}

/**
 * When the next dose of a medicine is allowed, given its doseMinTime and the
 * last dose. `minutesRemaining` rounds up, so it is 0 only once the dose is
 * allowed. Returns null when there is no usable interval. Shared by the hooks
 * status endpoint and the Active Doses tab.
 */
export function nextDose(
  doseMinTime: string | null | undefined,
  lastDoseTime: Date,
  now: Date = new Date(),
): { nextDoseAllowedAt: Date; minutesRemaining: number } | null {
  const normalized = normalizeDoseMinTime(doseMinTime);
  if (!normalized) return null;
  const [days, hours, minutes] = normalized.split(':').map(Number);
  const nextDoseAllowedAt = new Date(lastDoseTime.getTime() + ((days * 24 + hours) * 60 + minutes) * 60000);
  return { nextDoseAllowedAt, minutesRemaining: Math.max(0, Math.ceil((nextDoseAllowedAt.getTime() - now.getTime()) / 60000)) };
}
