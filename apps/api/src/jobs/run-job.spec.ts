import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { close, createDatabaseClient, loadEnvironment, recordJobRun, runJob } = vi.hoisted(() => ({
  close: vi.fn<() => Promise<void>>(),
  createDatabaseClient: vi.fn(),
  loadEnvironment: vi.fn(() => ({})),
  recordJobRun: vi.fn(),
  runJob: vi.fn(),
}));

vi.mock('@schedule/database', () => ({ createDatabaseClient }));
vi.mock('../config/env.js', () => ({ loadEnvironment }));
vi.mock('./job-runs.js', () => ({ recordJobRun }));
vi.mock('./runner.js', () => {
  const jobNames = [
    'database-backup',
    'duty-reminders',
    'export-jobs',
    'external-duty-check',
    'notification-retry',
  ];
  return { isJobName: (value: string) => jobNames.includes(value), jobNames, runJob };
});

const minuteJobs = ['export-jobs', 'duty-reminders', 'external-duty-check', 'notification-retry'];
const argv = process.argv;
const exitCode = process.exitCode;

describe('scheduled job command', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    process.exitCode = undefined;
    close.mockResolvedValue(undefined);
    createDatabaseClient.mockImplementation(() => ({ close }));
    recordJobRun.mockImplementation(
      async (_client, jobName: string, run: () => Promise<unknown>) => ({
        result: await run(),
        runId: `${jobName}-test-run`,
      }),
    );
    runJob.mockImplementation(async () => ({}));
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    process.argv = argv;
    process.exitCode = exitCode;
    vi.restoreAllMocks();
  });

  it('runs the minute jobs in order after one process initialization', async () => {
    let closedClients = 0;
    close.mockImplementation(async () => {
      await Promise.resolve();
      closedClients += 1;
    });
    createDatabaseClient.mockImplementation(() => {
      expect(closedClients).toBe(createDatabaseClient.mock.calls.length - 1);
      return { close };
    });
    process.argv = [argv[0]!, 'run-job.js', '--minute-jobs'];
    vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('The CLI rejected the scheduled jobs');
    });

    await import('./run-job.js');

    expect(loadEnvironment).toHaveBeenCalledTimes(1);
    expect(runJob.mock.calls.map(([name]) => name)).toEqual(minuteJobs);
    expect(recordJobRun.mock.calls.map(([, name]) => name)).toEqual(minuteJobs);
    expect(createDatabaseClient).toHaveBeenCalledTimes(4);
    expect(close).toHaveBeenCalledTimes(4);
    expect(process.exitCode).toBeUndefined();
  });

  it('continues after a job or its database close fails and exits unsuccessfully', async () => {
    process.argv = [argv[0]!, 'run-job.js', '--minute-jobs'];
    vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('The CLI rejected the scheduled jobs');
    });
    runJob.mockRejectedValueOnce(new Error('synthetic job failure'));
    close.mockRejectedValueOnce(new Error('synthetic close failure'));

    await import('./run-job.js');

    expect(runJob.mock.calls.map(([name]) => name)).toEqual(minuteJobs);
    expect(close).toHaveBeenCalledTimes(4);
    expect(console.log).toHaveBeenCalledTimes(3);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('synthetic job failure'));
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('synthetic close failure'));
    expect(process.exitCode).toBe(1);
  });

  it('still runs a single explicitly selected job', async () => {
    process.argv = [argv[0]!, 'run-job.js', '--job=database-backup'];

    await import('./run-job.js');

    expect(runJob.mock.calls.map(([name]) => name)).toEqual(['database-backup']);
    expect(close).toHaveBeenCalledTimes(1);
    expect(process.exitCode).toBeUndefined();
  });

  it('rejects an unknown job without connecting to the database', async () => {
    process.argv = [argv[0]!, 'run-job.js', '--job=unknown'];
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('CLI exit');
    });

    await expect(import('./run-job.js')).rejects.toThrow('CLI exit');

    expect(exit).toHaveBeenCalledWith(1);
    expect(createDatabaseClient).not.toHaveBeenCalled();
  });
});
