import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const minuteJobs = ['export-jobs', 'duty-reminders', 'external-duty-check', 'notification-retry'];

describe('production recurring jobs', () => {
  it.each([true, false])('dispatches one batch with the API running=%s', (running) => {
    const result = simulateCron({ running, supportsBatch: true });
    expect(result.exitCode).toBe(0);
    expect(result.jobs).toEqual([`${running ? 'exec' : 'compose'} --minute-jobs`]);
  });

  it.each([true, false])(
    'keeps all jobs running after rollback with the API running=%s',
    (running) => {
      const result = simulateCron({
        running,
        supportsBatch: false,
        failingJob: '--job=duty-reminders',
      });
      expect(result.exitCode).toBe(1);
      expect(result.jobs).toEqual(
        minuteJobs.map((job) => `${running ? 'exec' : 'compose'} --job=${job}`),
      );
    },
  );

  it('does not replay a modern batch when a job failed', () => {
    const result = simulateCron({
      running: true,
      supportsBatch: true,
      failingJob: '--minute-jobs',
    });
    expect(result.exitCode).toBe(1);
    expect(result.jobs).toEqual(['exec --minute-jobs']);
  });

  it.each([true, false])(
    'uses the running artifact during a release swap with batch support=%s',
    (supportsBatch) => {
      const result = simulateCron({
        running: true,
        supportsBatch,
        hostSupportsBatch: !supportsBatch,
      });
      expect(result.exitCode).toBe(0);
      expect(result.jobs).toEqual(
        supportsBatch ? ['exec --minute-jobs'] : minuteJobs.map((job) => `exec --job=${job}`),
      );
    },
  );

  it('does not dispatch a job while the previous cron tick holds the lock', () => {
    const result = simulateCron({ running: true, supportsBatch: true, locked: true });
    expect(result).toEqual({ exitCode: 0, jobs: [] });
  });
});

function simulateCron(options: {
  readonly running: boolean;
  readonly supportsBatch: boolean;
  readonly hostSupportsBatch?: boolean;
  readonly failingJob?: string;
  readonly locked?: boolean;
}) {
  const bash =
    process.platform === 'win32'
      ? ['C:/Program Files/Git/bin/bash.exe', 'C:/Program Files/Git/usr/bin/bash.exe'].find(
          existsSync,
        )
      : 'bash';
  expect(bash, 'existing Bash runtime is required').toBeDefined();
  const root = resolve('runtime/audit/notification-cron-tests');
  mkdirSync(root, { recursive: true });
  const directory = mkdtempSync(join(root, 'tick-'));
  const bin = join(directory, 'bin');
  const runner = join(directory, 'apps/api/dist/jobs/run-job.js');
  const warmRunner = join(directory, 'warm-runner.js');
  const script = join(directory, 'schedule-notifications.sh');
  mkdirSync(bin);
  mkdirSync(dirname(runner), { recursive: true });
  writeFileSync(
    runner,
    (options.hostSupportsBatch ?? options.supportsBatch) ? '"--minute-jobs"\n' : '"--job="\n',
  );
  writeFileSync(warmRunner, options.supportsBatch ? '"--minute-jobs"\n' : '"--job="\n');
  writeFileSync(
    script,
    readFileSync('infra/scripts/schedule-notifications.sh', 'utf8')
      .replace('DEPLOY_DIR=/opt/schedule', 'DEPLOY_DIR="$TEST_CRON_ROOT"')
      .replace(
        'LOCK_FILE=/run/lock/schedule-notifications.lock',
        'LOCK_FILE="$DEPLOY_DIR/test.lock"',
      ),
  );
  writeFileSync(join(bin, 'flock'), '#!/usr/bin/env bash\nexit "${TEST_CRON_LOCKED}"\n', {
    mode: 0o755,
  });
  writeFileSync(
    join(bin, 'docker'),
    `#!/usr/bin/env bash
case "$1 $3" in
  'inspect '*) echo "$TEST_CRON_RUNNING"; exit 0 ;;
  'exec grep') shift 3; exec grep "$1" "$2" "$3" "$TEST_CRON_ROOT/warm-runner.js" ;;
esac
for argument; do last="$argument"; done
echo "$1 $last"
[[ "$last" != "$TEST_CRON_FAILS" ]]
`,
    { mode: 0o755 },
  );

  try {
    const path = directory
      .replaceAll('\\', '/')
      .replace(/^([A-Za-z]):/u, (_, drive: string) => `/${drive.toLowerCase()}`);
    const result = spawnSync(
      bash!,
      [
        '--noprofile',
        '--norc',
        '-c',
        'export PATH="$TEST_CRON_ROOT/bin:$PATH"; exec "$BASH" "$TEST_CRON_ROOT/schedule-notifications.sh"',
      ],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          TEST_CRON_ROOT: path,
          TEST_CRON_RUNNING: String(options.running),
          TEST_CRON_LOCKED: options.locked ? '1' : '0',
          TEST_CRON_FAILS: options.failingJob ?? '',
        },
      },
    );
    expect(result.error).toBeUndefined();
    return { exitCode: result.status, jobs: result.stdout.trim().split(/\r?\n/u).filter(Boolean) };
  } finally {
    if (dirname(directory) === root) rmSync(directory, { recursive: true, force: true });
  }
}
