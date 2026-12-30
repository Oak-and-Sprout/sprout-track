import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync, readFileSync, readdirSync, mkdtempSync, mkdirSync, writeFileSync, copyFileSync, chmodSync, rmSync } from 'fs';
import { spawnSync } from 'child_process';
import { tmpdir } from 'os';
import path from 'path';

/**
 * Guards for the bare-metal deployment chain (deployment.sh -> update.sh -> service.sh),
 * which st-guardian runs non-interactively via POST /update.
 */
const updateShPath = path.join(process.cwd(), 'scripts/update.sh');
// .dockerignore keeps the bare-metal scripts and .git out of the Docker image, so
// there is nothing to guard when the suite runs inside a container.
const bareMetal = existsSync(updateShPath) ? describe : describe.skip;
const updateSh = existsSync(updateShPath) ? readFileSync(updateShPath, 'utf-8') : '';

bareMetal('update.sh', () => {
  it('applies migrations with prisma migrate deploy, never migrate dev', () => {
    // migrate dev offers to reset (wipe) the DB on drift in a terminal and refuses to run
    // non-interactively, which is how st-guardian invokes this script.
    expect(updateSh).toContain('npx prisma migrate deploy');
    expect(updateSh).not.toMatch(/prisma migrate dev|npm run prisma:migrate\b/);
  });

  it('only pops a stash that this run created', () => {
    // `git stash` exits 0 with "No local changes to save"; popping on that would apply an
    // unrelated older stash on top of the freshly pulled code.
    expect(updateSh).not.toContain('STASH_RESULT');
    expect(updateSh).toMatch(/git stash list \| wc -l/);
    for (const pop of updateSh.matchAll(/git stash pop/g)) {
      const before = updateSh.slice(Math.max(0, pop.index! - 120), pop.index);
      expect(before).toContain('STASHED');
    }
  });

  it('does not start the service after a failed build', () => {
    const buildIdx = updateSh.indexOf('npm run build');
    const failIdx = updateSh.indexOf('if [ $BUILD_STATUS -ne 0 ]', buildIdx);
    const startIdx = updateSh.indexOf('"$SCRIPT_DIR/service.sh" start', buildIdx);
    expect(failIdx).toBeGreaterThan(buildIdx);
    // the build-failure exit comes before the post-update service start
    expect(failIdx).toBeLessThan(startIdx);
    expect(updateSh.slice(failIdx, startIdx)).toMatch(/exit 1/);
  });
});

bareMetal('deployment scripts are executable in git', () => {
  // deployment.sh/backup.sh/update.sh call each other directly ("$SCRIPT_DIR/service.sh"), so a
  // script checked out as 0644 fails with "Permission denied" (servers with core.fileMode=false
  // can't rely on a local chmod surviving a pull).
  it('every scripts/*.sh is stored with mode 100755', () => {
    const out = spawnSync('git', ['ls-files', '-s', 'scripts/*.sh'], { encoding: 'utf-8' }).stdout;
    const notExecutable = out.trim().split('\n')
      .map((line) => line.split(/\s+/))
      .filter(([mode]) => mode !== '100755')
      .map((parts) => parts[3]);
    expect(notExecutable).toEqual([]);
  });
});

bareMetal('service.sh exit codes', () => {
  let root: string;
  const run = (action: string, sudoExit: number) =>
    spawnSync('bash', [path.join(root, 'scripts/service.sh'), action], {
      env: { ...process.env, PATH: `${path.join(root, 'bin')}:${process.env.PATH}`, SUDO_EXIT: String(sudoExit) },
      encoding: 'utf-8',
    });

  beforeAll(() => {
    root = mkdtempSync(path.join(tmpdir(), 'service-sh-'));
    mkdirSync(path.join(root, 'scripts'));
    mkdirSync(path.join(root, 'bin'));
    copyFileSync(path.join(process.cwd(), 'scripts/service.sh'), path.join(root, 'scripts/service.sh'));
    writeFileSync(path.join(root, '.env'), 'SERVICE_NAME="sprout-track-test"\n');
    // stub sudo: exits with $SUDO_EXIT instead of touching systemd
    writeFileSync(path.join(root, 'bin/sudo'), '#!/bin/bash\nexit "${SUDO_EXIT:-0}"\n');
    chmodSync(path.join(root, 'bin/sudo'), 0o755);
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  for (const action of ['start', 'stop', 'restart']) {
    it(`${action} exits non-zero when systemctl fails`, () => {
      const res = run(action, 5);
      expect(res.status).not.toBe(0);
      expect(res.stdout).not.toMatch(/successfully/);
    });

    it(`${action} exits 0 when systemctl succeeds`, () => {
      expect(run(action, 0).status).toBe(0);
    });
  }
});

const hasRsync = spawnSync('rsync', ['--version']).status === 0;

(hasRsync ? bareMetal : describe.skip)('backup.sh retention (BACKUP_KEEP)', () => {
  let parent: string;
  const project = () => path.join(parent, 'app');
  const backups = () =>
    readdirSync(parent).filter((name) => name.startsWith('app_backup_')).sort();

  const setUp = (oldBackups: string[], envLine?: string) => {
    parent = mkdtempSync(path.join(tmpdir(), 'backup-sh-'));
    mkdirSync(path.join(project(), 'scripts'), { recursive: true });
    copyFileSync(path.join(process.cwd(), 'scripts/backup.sh'), path.join(project(), 'scripts/backup.sh'));
    // stub service.sh: backup.sh stops and starts the service around the copy
    writeFileSync(path.join(project(), 'scripts/service.sh'), '#!/bin/bash\nexit 0\n');
    chmodSync(path.join(project(), 'scripts/service.sh'), 0o755);
    if (envLine) writeFileSync(path.join(project(), '.env'), `${envLine}\n`);
    for (const name of oldBackups) mkdirSync(path.join(parent, name));
  };
  const run = (env: Record<string, string> = {}) => {
    const { BACKUP_KEEP: _ignored, ...base } = process.env;
    return spawnSync('bash', [path.join(project(), 'scripts/backup.sh')], {
      env: { ...base, ...env },
      encoding: 'utf-8',
    });
  };
  const old = ['app_backup_20250101_000000', 'app_backup_20250102_000000', 'app_backup_20250103_000000'];

  afterAll(() => rmSync(parent, { recursive: true, force: true }));

  it('keeps every backup when BACKUP_KEEP is unset', () => {
    setUp(old);
    expect(run().status).toBe(0);
    expect(backups()).toHaveLength(4);
    rmSync(parent, { recursive: true, force: true });
  });

  it('keeps only the newest BACKUP_KEEP backups, including the new one', () => {
    setUp([...old, 'app_backup_notes', 'other_backup_20240101_000000']);
    expect(run({ BACKUP_KEEP: '2' }).status).toBe(0);
    const left = backups();
    // the newest old backup and the one just made; the oddly named folder is not touched
    expect(left).toContain('app_backup_20250103_000000');
    expect(left).toContain('app_backup_notes');
    expect(left.filter((name) => /_\d{8}_\d{6}$/.test(name))).toHaveLength(2);
    expect(existsSync(path.join(parent, 'other_backup_20240101_000000'))).toBe(true);
    rmSync(parent, { recursive: true, force: true });
  });

  it('reads BACKUP_KEEP from .env', () => {
    setUp(old, 'BACKUP_KEEP="1"');
    expect(run().status).toBe(0);
    const left = backups();
    expect(left).toHaveLength(1);
    expect(left[0]).not.toBe('app_backup_20250103_000000');
    rmSync(parent, { recursive: true, force: true });
  });

  it('keeps everything when BACKUP_KEEP is not a whole number', () => {
    setUp(old);
    const res = run({ BACKUP_KEEP: 'three' });
    expect(res.status).toBe(0);
    expect(res.stdout).toMatch(/not a whole number/);
    expect(backups()).toHaveLength(4);
  });
});
