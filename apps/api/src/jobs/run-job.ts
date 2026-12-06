import { createDatabaseClient } from '@schedule/database';

import { loadEnvironment } from '../config/env.js';
import { recordJobRun } from './job-runs.js';
import { isJobName, jobNames, runJob, type JobName } from './runner.js';

const minuteJobs: readonly JobName[] = [
  'export-jobs',
  'duty-reminders',
  'external-duty-check',
  'notification-retry',
];
const requestedJobs = getRequestedJobs(process.argv.slice(2));
if (requestedJobs.length === 0) {
  console.error(`Usage: node dist/jobs/run-job.js --job=${jobNames.join('|')} or --minute-jobs`);
  process.exit(1);
}

const environment = loadEnvironment();
for (const jobName of requestedJobs) {
  try {
    await runRecordedJob(jobName);
  } catch (error) {
    reportJobFailure(jobName, error);
  }
}

async function runRecordedJob(jobName: JobName): Promise<void> {
  const client = createDatabaseClient({
    database: environment.MYSQL_DATABASE,
    host: environment.MYSQL_HOST,
    password: environment.MYSQL_PASSWORD,
    port: environment.MYSQL_PORT,
    user: environment.MYSQL_USER,
  });

  try {
    const { result, runId } = await recordJobRun(client, jobName, () =>
      runJob(jobName, client, environment),
    );
    console.log(JSON.stringify({ job: jobName, result, runId }));
  } catch (error) {
    reportJobFailure(jobName, error);
  } finally {
    await client.close();
  }
}

function reportJobFailure(jobName: JobName, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[jobs] ${jobName} failed: ${message}`);
  process.exitCode = 1;
}

function getRequestedJobs(args: readonly string[]): readonly JobName[] {
  if (args.length === 1 && args[0] === '--minute-jobs') return minuteJobs;
  const value = args.find((argument) => argument.startsWith('--job='))?.slice('--job='.length);
  return value !== undefined && isJobName(value) ? [value] : [];
}
