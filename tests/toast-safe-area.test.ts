import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const css = readFileSync('src/components/ui/toast/toast.css', 'utf8');
const desktop = css.match(/\.toast-container\s*\{([^}]*)\}/)?.[1] ?? '';
const mobile = css.match(/@media\s*\(max-width:\s*640px\)\s*\{\s*\.toast-container\s*\{([^}]*)\}/)?.[1] ?? '';

describe('toast safe-area positioning', () => {
  it('keeps the desktop gap and adds the top inset when present', () => {
    expect(desktop).toMatch(/top:\s*1rem;/);
    expect(desktop).toContain('top: calc(1rem + env(safe-area-inset-top, 0px));');
  });

  it('keeps a narrow-screen gap below the top inset', () => {
    expect(mobile).toMatch(/top:\s*0\.5rem;/);
    expect(mobile).toContain('top: calc(0.5rem + env(safe-area-inset-top, 0px));');
  });

  it('preserves both horizontal safe areas on narrow screens', () => {
    expect(mobile).toContain('left: calc(0.5rem + env(safe-area-inset-left, 0px));');
    expect(mobile).toContain('right: calc(0.5rem + env(safe-area-inset-right, 0px));');
  });

  it('lets both side insets determine narrow-screen width rather than overflowing', () => {
    expect(mobile).toContain('width: auto;');
    expect(mobile).toContain('transform: none;');
  });

  it('preserves desktop centering and toast pointer behavior', () => {
    expect(desktop).toContain('left: 50%;');
    expect(desktop).toContain('transform: translateX(-50%);');
    expect(desktop).toContain('pointer-events: none;');
    expect(css).toMatch(/\.toast-container\s*>\s*\*\s*\{\s*pointer-events:\s*auto;/);
  });
});
