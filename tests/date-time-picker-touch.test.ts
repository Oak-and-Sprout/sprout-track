import { afterEach, describe, expect, it, vi } from 'vitest';
import { isValidElement, type ReactElement } from 'react';
import { readFileSync } from 'node:fs';
import DateTimePicker from '@/src/components/ui/date-time-picker';

vi.mock('react', async (getOriginal) => {
  const original = await getOriginal<typeof import('react')>();
  return {
    ...original,
    useState: (value: unknown) => [typeof value === 'function' ? value() : value, vi.fn()],
    useEffect: vi.fn(),
  };
});
const settings = vi.hoisted(() => ({ timeFormat: '12h' }));
vi.mock('@/app/context/timezone', () => ({
  useTimezone: () => ({ dateFormat: 'MM/dd/yyyy', timeFormat: settings.timeFormat }),
}));
vi.mock('@/src/context/localization', () => ({ useLocalization: () => ({ t: (value: string) => value }) }));

function walk(value: unknown): ReactElement<any>[] {
  if (Array.isArray(value)) return value.flatMap(walk);
  if (!isValidElement(value)) return [];
  const element = value as ReactElement<any>;
  return [element, ...walk(element.props.children)];
}

function picker(value: Date | null, disabled = false) {
  const onChange = vi.fn();
  const nodes = walk(DateTimePicker({ value, onChange, disabled }));
  const native = nodes.find(node => node.type === 'input' && node.props.type === 'time');
  const desktop = nodes.find(node => typeof node.props.className === 'string' &&
    node.props.className.includes('date-time-picker-desktop-trigger'));
  return { native, desktop, onChange };
}

afterEach(() => {
  vi.useRealTimers();
  settings.timeFormat = '12h';
});

describe('shared date/time picker on touch devices', () => {
  it('uses a labeled time input and changes time without changing the selected day', () => {
    const initial = new Date(2026, 11, 19, 4, 55, 31, 920);
    const { native, desktop, onChange } = picker(initial);
    expect(native).toBeDefined();
    expect(native!.props['aria-label']).toBe('Select time');
    expect(native!.props.value).toBe('04:55');
    expect(desktop).toBeDefined();
    native!.props.onChange({ currentTarget: { value: '23:59' } });
    expect(onChange).toHaveBeenCalledExactlyOnceWith(new Date(2026, 11, 19, 23, 59, 0, 0));
    expect(initial).toEqual(new Date(2026, 11, 19, 4, 55, 31, 920));
  });

  it('keeps a blank field blank and ignores partial or invalid input', () => {
    const { native, onChange } = picker(null);
    expect(native!.props.value).toBe('');
    for (const value of ['', '7:1', '24:00', '17:60']) {
      native!.props.onChange({ currentTarget: { value } });
    }
    expect(onChange).not.toHaveBeenCalled();
  });

  it('uses the current local day when choosing a time from an empty field', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 19, 20, 12));
    const { native, onChange } = picker(null);
    native!.props.onChange({ currentTarget: { value: '00:03' } });
    expect(onChange).toHaveBeenCalledExactlyOnceWith(new Date(2026, 11, 19, 0, 3, 0, 0));
  });

  it('preserves disabled state on both controls', () => {
    const { native, desktop } = picker(new Date(2026, 11, 19), true);
    expect(native!.props.disabled).toBe(true);
    expect(desktop!.props.disabled).toBe(true);
  });

  it('keeps valid 24-hour input values in both display formats', () => {
    for (const format of ['12h', '24h']) {
      settings.timeFormat = format;
      const { native, desktop } = picker(new Date(2026, 11, 19, 13, 45));
      expect(native!.props.value).toBe('13:45');
      expect(desktop).toBeDefined();
    }
  });

  it('keeps the native control hidden on fine pointers and the desktop clock hidden on coarse pointers', () => {
    const css = readFileSync('src/components/ui/date-time-picker/date-time-picker.css', 'utf8');
    expect(css).toMatch(/\.date-time-picker-touch-time\s*\{\s*display:\s*none;/);
    expect(css).toMatch(/@media\s*\(pointer:\s*coarse\)\s*\{[\s\S]*?\.date-time-picker-desktop-content\s*\{\s*display:\s*none;/);
    expect(css).toMatch(/\.date-time-picker-touch-time\s*\{\s*display:\s*inline-flex;/);
    expect(css).toMatch(/\.date-time-picker-native-time\s*\{[^}]*font-size:\s*16px;/);
  });
});
