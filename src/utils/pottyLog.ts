/** Potty log (#301): potty training and elimination communication. */
export const POTTY_OUTCOMES = ['SUCCESS', 'ACCIDENT', 'ATTEMPT'] as const;
export const POTTY_WHATS = ['WET', 'DIRTY', 'BOTH'] as const;

export type PottyOutcomeValue = (typeof POTTY_OUTCOMES)[number];
export type PottyWhatValue = (typeof POTTY_WHATS)[number];

export interface PottyInput {
  babyId?: string;
  time?: string;
  outcome?: PottyOutcomeValue;
  what?: PottyWhatValue | null;
  notes?: string | null;
}

const OUTCOME_LABELS: Record<PottyOutcomeValue, string> = {
  SUCCESS: 'In the potty',
  ACCIDENT: 'Accident',
  ATTEMPT: 'Tried, nothing came',
};

const WHAT_LABELS: Record<PottyWhatValue, string> = {
  WET: 'Wet',
  DIRTY: 'Dirty',
  BOTH: 'Wet and Dirty',
};

/** Translation keys for a potty entry's outcome and contents, as shown in the timeline. */
export const pottyOutcomeLabel = (outcome: string, t: (key: string) => string) =>
  t(OUTCOME_LABELS[outcome as PottyOutcomeValue] ?? outcome);

export const pottyWhatLabel = (what: string | null | undefined, t: (key: string) => string) =>
  what ? t(WHAT_LABELS[what as PottyWhatValue] ?? what) : '';

/** Timeline rows carry no type tag; 'outcome' is the column only PottyLog has. */
export const isPottyActivity = (activity: object): activity is { outcome: string; what: string | null; notes: string | null; time: string } =>
  'outcome' in activity;

type ParseResult = { ok: true; data: PottyInput } | { ok: false; error: string };

const isOneOf = <T extends string>(list: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (list as readonly string[]).includes(value);

/**
 * Reads a potty log request body, keeping only the fields a caller may set.
 * 'create' needs babyId, time and outcome; 'update' takes any subset but never babyId.
 * A try with nothing (ATTEMPT) never records what came out.
 */
export function parsePottyInput(body: unknown, mode: 'create' | 'update'): ParseResult {
  if (!body || typeof body !== 'object') return { ok: false, error: 'Invalid potty log' };
  const input = body as Record<string, unknown>;
  const data: PottyInput = {};

  if (mode === 'create') {
    if (typeof input.babyId !== 'string' || !input.babyId) return { ok: false, error: 'Baby is required' };
    data.babyId = input.babyId;
  }

  if (input.time !== undefined || mode === 'create') {
    if (typeof input.time !== 'string' || Number.isNaN(Date.parse(input.time))) return { ok: false, error: 'Invalid time' };
    data.time = input.time;
  }

  if (input.outcome !== undefined || mode === 'create') {
    if (!isOneOf(POTTY_OUTCOMES, input.outcome)) return { ok: false, error: 'Invalid potty outcome' };
    data.outcome = input.outcome;
  }

  if (input.what !== undefined && input.what !== null) {
    if (!isOneOf(POTTY_WHATS, input.what)) return { ok: false, error: 'Invalid potty contents' };
    data.what = input.what;
  } else if (input.what === null) {
    data.what = null;
  }

  if (data.outcome === 'ATTEMPT') data.what = null;

  if (input.notes !== undefined) {
    if (input.notes !== null && typeof input.notes !== 'string') return { ok: false, error: 'Invalid notes' };
    data.notes = input.notes;
  }

  return { ok: true, data };
}
