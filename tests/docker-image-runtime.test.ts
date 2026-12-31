import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'fs';
import path from 'path';

/**
 * Guards for the multi-stage Docker image (issue #282).
 *
 * The final image only contains production dependencies, but the container still
 * runs CLI tools on every start (Prisma generate/migrate, the tsx seed and cron
 * setup). Any of those moving to devDependencies breaks startup, not the build.
 */
const read = (rel: string) => readFileSync(path.join(process.cwd(), rel), 'utf-8');

const pkg = JSON.parse(read('package.json'));
const dockerfile = read('Dockerfile');
const startup = read('docker-startup.sh');
const finalStage = dockerfile.slice(dockerfile.lastIndexOf('\nFROM '));

/** First word of each command an npm script runs, following nested `npm run`s. */
function scriptBinaries(name: string): string[] {
  return (pkg.scripts[name] as string).split('&&').flatMap((part) => {
    const words = part.trim().split(/\s+/);
    return words[0] === 'npm' && words[1] === 'run' ? scriptBinaries(words[2]) : [words[0]];
  });
}

describe('Docker image runtime dependencies (issue #282)', () => {
  const npmScripts = [...startup.matchAll(/^\s*npm run ([\w:]+)/gm)].map((m) => m[1]);
  const npxBinaries = [...startup.matchAll(/^\s*npx ([\w-]+)/gm)].map((m) => m[1]);
  const seedBinary = read('prisma.config.ts').match(/seed: '(\S+)/)?.[1];
  const binaries = new Set(
    [...npmScripts.flatMap(scriptBinaries), ...scriptBinaries('start'), ...npxBinaries, seedBinary].filter(
      (bin) => bin !== 'node'
    )
  );

  it('finds the CLI tools the container runs', () => {
    expect([...binaries].sort()).toEqual(['next', 'prisma', 'tsx']);
  });

  it.each([...binaries])('%s is a production dependency', (bin) => {
    expect(Object.keys(pkg.dependencies)).toContain(bin);
  });

  it('prunes dev dependencies and keeps build tools out of the final stage', () => {
    expect(dockerfile).toContain('npm prune --omit=dev');
    expect(finalStage).toContain('COPY --from=builder');
    expect(finalStage).not.toMatch(/\bpython3\b|\bg\+\+|\bnpm ci\b/);
  });

  // Next bundles most packages, so they can be dev dependencies. These it can't:
  // the server still loads them (or, for exceljs, its `rimraf`) from node_modules.
  it.each(['@prisma/client', '@prisma/adapter-pg', '@prisma/adapter-better-sqlite3', 'better-sqlite3', 'sharp', 'exceljs'])(
    '%s stays a production dependency',
    (name) => {
      expect(Object.keys(pkg.dependencies)).toContain(name);
    }
  );

  it('fails the build when the prune removes a package the server loads', () => {
    expect(dockerfile).toMatch(/find -L \.next\/node_modules -type l/);
  });

  it('has no TypeScript Next config, which would need the removed SWC compiler to start', () => {
    expect(dockerfile).toContain('node_modules/@next/swc-*');
    expect(existsSync(path.join(process.cwd(), 'next.config.ts'))).toBe(false);
    expect(existsSync(path.join(process.cwd(), 'next.config.mjs'))).toBe(true);
  });

  it("keeps sharp's fallback for older x64 CPUs", () => {
    expect(dockerfile).not.toContain('node_modules/@img/sharp-wasm32');
  });
});
