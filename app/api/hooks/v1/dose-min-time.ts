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
