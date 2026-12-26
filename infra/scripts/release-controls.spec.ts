import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

async function readScript(name: string): Promise<string> {
  return readFile(fileURLToPath(new URL(`./${name}`, import.meta.url)), 'utf8');
}

describe('production Mini Program capability control', () => {
  it('keeps P6 compatibility and adds the P7 feedback candidate', async () => {
    const environment = await readFile(
      fileURLToPath(new URL('../../.env.production.example', import.meta.url)),
      'utf8',
    );

    expect(environment).toContain(
      'MINIPROGRAM_SUPPORTED_CLIENT_VERSIONS=0.1.0-p6.20260824.78,0.1.0-p6.20260824.79,0.1.0-p6.20260824.80,0.1.0-p6.20260824.81,0.1.0-p7.20260824.85,0.1.0-p7.20260824.86,0.1.0-p7.20260824.87,0.1.0-p7.20260824.88,0.1.0-p7.20260824.89',
    );
    expect(environment).toContain('MINIPROGRAM_LEGACY_CLIENT_VERSION=0.1.0-p6.20260824.78');
    expect(environment).toContain('MINIPROGRAM_CAPABILITY_WORKFLOWS_ENABLED=true');
    expect(environment).not.toMatch(/\.82-leave|\.83-swap|\.84-duty/u);
  });

  it('uses the same strict semver-like validator in switch, deploy, and verify controls', async () => {
    const sources = await Promise.all(
      [
        'client-capability-switch.sh',
        'client-version-allowlist.sh',
        'ecs-update.sh',
        'ecs-verify.sh',
      ].map(readScript),
    );
    const validators = sources.map((source) =>
      source.slice(
        source.indexOf('is_valid_client_version()'),
        source.indexOf('validate_client_version_configuration()'),
      ),
    );

    expect(validators[0]).not.toBe('');
    expect(validators[1]).toBe(validators[0]);
    expect(validators[2]).toBe(validators[0]);
    expect(validators[0]).toContain('declare -A seen_versions');
    expect(validators[0]).toContain('\\+');
    expect(validators[0]).toContain('${#version}');
  });

  it('only accepts the seven frozen capability names and strict boolean values', async () => {
    const source = await readScript('client-capability-switch.sh');

    expect(source).toContain('global|core|workflows|organization|insights|externalMessages|guest');
    expect(source).toContain('true|false');
    for (const key of [
      'MINIPROGRAM_CAPABILITY_GLOBAL_ENABLED',
      'MINIPROGRAM_CAPABILITY_CORE_ENABLED',
      'MINIPROGRAM_CAPABILITY_WORKFLOWS_ENABLED',
      'MINIPROGRAM_CAPABILITY_ORGANIZATION_ENABLED',
      'MINIPROGRAM_CAPABILITY_INSIGHTS_ENABLED',
      'MINIPROGRAM_CAPABILITY_EXTERNAL_MESSAGES_ENABLED',
      'MINIPROGRAM_CAPABILITY_GUEST_ENABLED',
    ]) {
      expect(source).toContain(key);
    }
  });

  it('edits the production environment atomically under a lock and never sources secrets', async () => {
    const source = await readScript('client-capability-switch.sh');

    expect(source).toContain('flock -n 9');
    expect(source).toContain('mktemp "$DEPLOY_DIR/.env.production.capability.XXXXXX"');
    expect(source).toContain('chmod --reference="$ENV_FILE"');
    expect(source).toContain('chown --reference="$ENV_FILE"');
    expect(source).toContain('mv -f -- "$NEXT_ENV" "$ENV_FILE"');
    expect(source).not.toMatch(/(?:^|\n)\s*(?:source|\.)\s+[^\n]*\.env\.production/u);
    expect(source).toContain('PREVIOUS_VALUE=');
    expect(source).not.toContain('.env.production.capability.previous.');
    expect(source).not.toContain('PREVIOUS_ENV');
    expect(source).toContain('stat -c');
  });

  it('serializes capability changes with deployments and makes restoration failures explicit', async () => {
    const source = await readScript('client-capability-switch.sh');

    const releaseLockIndex = source.indexOf('/var/lock/schedule-release.lock');
    const capabilityLockIndex = source.indexOf('/var/lock/schedule-client-capability.lock');
    const mutationIndex = source.indexOf('write_environment_value "$DESIRED_VALUE"');
    expect(releaseLockIndex).toBeGreaterThan(-1);
    expect(capabilityLockIndex).toBeGreaterThan(releaseLockIndex);
    expect(mutationIndex).toBeGreaterThan(capabilityLockIndex);
    expect(source).toContain('write_environment_value "$PREVIOUS_VALUE"');
    expect(source).toContain('trap rollback_on_signal HUP INT TERM');
    expect(source).toContain('cleanup_on_exit');
    expect(source).toContain('自动恢复失败');
  });

  it('recreates only the API and restores the prior environment if health or policy probing fails', async () => {
    const source = await readScript('client-capability-switch.sh');

    expect(source).toContain('up -d --force-recreate api');
    expect(source).not.toContain('up -d --force-recreate api web');
    expect(source).toContain('restore_previous_environment');
    expect(source).toContain('/api/client-capabilities');
    expect(source).toContain('--data-urlencode "version=$version"');
    expect(source).toContain('effective capability response mismatch');
  });
});

describe('production application rollback', () => {
  it('confines an exact commit target to the immutable release directory', async () => {
    const source = await readScript('ecs-rollback.sh');

    expect(source).toContain('^[0-9a-f]{40}$');
    expect(source).toContain('readlink -f --');
    expect(source).toContain('"$DEPLOY_DIR/releases/$TARGET_RELEASE"');
    expect(source).toContain('flock -n 9');
    expect(source).toContain('ALLOWED_ROLLBACK_CANDIDATE');
    expect(source).toContain('TARGET_RELEASE" != "$ALLOWED_ROLLBACK_CANDIDATE');
  });

  it('backs up the database but never performs a database downgrade or restore', async () => {
    const source = await readScript('ecs-rollback.sh');

    const backupIndex = source.indexOf('schedule-backup.sh');
    const updateIndex = source.indexOf('bash "$UPDATE_SCRIPT"');
    expect(backupIndex).toBeGreaterThan(-1);
    expect(updateIndex).toBeGreaterThan(backupIndex);
    expect(source).not.toContain('restore-backup');
    expect(source).not.toContain('DROP DATABASE');
    expect(source).toContain('TARGET_DATABASE_SCHEMA_MIN');
    expect(source).toContain('TARGET_DATABASE_SCHEMA_MAX');
    expect(source).toContain('CURRENT_DATABASE_SCHEMA');
  });

  it('copies retained artifacts to a temporary directory before update and verifies afterward', async () => {
    const source = await readScript('ecs-rollback.sh');

    const temporaryIndex = source.indexOf('mktemp -d "$DEPLOY_DIR/.rollback.XXXXXX"');
    const copyIndex = source.indexOf('schedule-dist.tar.gz" "$ROLLBACK_TMP/');
    const rollbackStepIndex = source.indexOf('echo "[rollback] 2/3');
    const updateIndex = source.indexOf('bash "$UPDATE_SCRIPT"', rollbackStepIndex);
    const verifyIndex = source.indexOf('bash "$VERIFY_SCRIPT"', updateIndex);
    expect(temporaryIndex).toBeGreaterThan(-1);
    expect(copyIndex).toBeGreaterThan(temporaryIndex);
    expect(updateIndex).toBeGreaterThan(copyIndex);
    expect(verifyIndex).toBeGreaterThan(updateIndex);
  });

  it('restores the original application automatically if post-rollback verification fails', async () => {
    const source = await readScript('ecs-rollback.sh');

    expect(source).toContain('ORIGINAL_RELEASE');
    expect(source).toContain('ROLLBACK_APPLIED="true"');
    expect(source).toContain('restore_original_release');
    expect(source).toContain('rollback_on_error');
  });

  it('hands its already-held release lock to the trusted updater', async () => {
    const source = await readScript('ecs-rollback.sh');

    expect(source).toContain('SCHEDULE_PRESERVE_CONTROL_PLANE=true');
    expect(source).toContain('SCHEDULE_RELEASE_LOCK_FD=9');
    expect(source).toContain('bash "$UPDATE_SCRIPT"');
  });
});

describe('release control installation and backward compatibility', () => {
  it('installs root-owned trusted controls while allowing pre-P6 retained releases', async () => {
    const updateSource = await readScript('ecs-update.sh');
    const verifySource = await readScript('ecs-verify.sh');

    expect(updateSource).toContain('archive_has_path');
    expect(updateSource).toContain('/usr/local/lib/schedule/ecs-update.sh');
    expect(updateSource).toContain('/usr/local/lib/schedule/ecs-verify.sh');
    expect(updateSource).toContain('/usr/local/bin/schedule-ecs-rollback');
    expect(updateSource).toContain('/usr/local/bin/schedule-client-capability');
    expect(updateSource).toContain('/usr/local/bin/schedule-client-version-allowlist');
    expect(verifySource).toContain('if [ "$RELEASE_FEATURE_LEVEL" = "$P6_RELEASE_FEATURE_LEVEL" ]');
    expect(verifySource).toContain('pre-P6 release: capability endpoint probe skipped');
  });

  it('requires root, canonicalizes inputs, and serializes deploys under the release lock', async () => {
    const updateSource = await readScript('ecs-update.sh');

    expect(updateSource).toContain('if [ "$(id -u)" -ne 0 ]');
    expect(updateSource).toContain('readlink -f -- "$DIST_TAR"');
    expect(updateSource).toContain('/var/lock/schedule-release.lock');
    expect(updateSource).toContain('SCHEDULE_RELEASE_LOCK_FD');
    expect(updateSource).toContain('CANONICAL_RELEASE_LOCK_PATH');
    expect(updateSource).toContain('readlink -f -- "$RELEASE_LOCK_PATH"');
  });

  it('retains artifacts without failing when an operator supplies the retained path itself', async () => {
    const updateSource = await readScript('ecs-update.sh');

    expect(updateSource).toContain('copy_retained_artifact()');
    expect(updateSource).toContain('if [ "$source_path" = "$destination_path" ]');
    expect(updateSource).not.toContain('cp "$DIST_TAR" "$RELEASE_DIR/schedule-dist.tar.gz"');
  });

  it('never downgrades the trusted control plane during rollback and restores partial installs', async () => {
    const updateSource = await readScript('ecs-update.sh');
    const verifySource = await readScript('ecs-verify.sh');

    expect(updateSource).toContain('SCHEDULE_PRESERVE_CONTROL_PLANE');
    expect(updateSource).toContain('preserving the installed trusted control plane');
    expect(updateSource).toContain('system-controls.tar.gz');
    expect(updateSource).toContain('restore_system_controls');
    expect(updateSource).toContain('control-plane-manifest.json');
    expect(verifySource).toContain('control-plane-manifest.json');
    expect(verifySource).toContain('releaseFeatureLevel');
    expect(updateSource).toContain('trap rollback_on_signal HUP INT TERM');
    expect(updateSource).toContain('cleanup_on_exit');
  });

  it('bounds migrations independently and classifies DDL failures before restoring the prior release', async () => {
    const source = await readScript('ecs-update.sh');

    expect(source).toContain('MIGRATION_TOTAL_TIMEOUT_SECONDS=300');
    expect(source).toContain('timeout --foreground --signal=TERM --kill-after=15');
    expect(source).toContain('medical-schedule-prod-api-migrate');
    expect(source).toContain('metadata-lock-timeout');
    expect(source).toContain('index-definition-conflict');
    expect(source).toContain('ddl-execution-failed');
    expect(source).toContain('deployment-migration-timeout');
    expect(source).toContain('restore_deployment_state');
    const stopIndex = source.indexOf('compose stop api');
    const migrateIndex = source.indexOf('run_database_migrations', stopIndex);
    const restartIndex = source.indexOf('compose up -d --force-recreate api web', migrateIndex);
    expect(stopIndex).toBeGreaterThan(-1);
    expect(migrateIndex).toBeGreaterThan(stopIndex);
    expect(restartIndex).toBeGreaterThan(migrateIndex);
  });
});

describe('production interactive services', () => {
  it.each(['api', 'web'])(
    'keeps the %s working set out of swap within its memory budget',
    async (service) => {
      const compose = await readFile(
        fileURLToPath(new URL('../docker/compose.prod.yml', import.meta.url)),
        'utf8',
      );
      const section = compose.split(`\n  ${service}:\n`)[1]?.split(/\n {2}\S/u)[0];
      const memory = section?.match(/^ {4}mem_limit: (\d+m)$/mu)?.[1];
      expect(memory).toBe(service === 'api' ? '768m' : '128m');
      expect(section?.match(/^ {4}memswap_limit: (\d+m)$/mu)?.[1]).toBe(memory);
    },
  );
});

describe('production directory query-plan control', () => {
  it('wires one startup-only global plan value through production compose with legacy default', async () => {
    const compose = await readFile(
      fileURLToPath(new URL('../docker/compose.prod.yml', import.meta.url)),
      'utf8',
    );
    const environment = await readFile(
      fileURLToPath(new URL('../../.env.production.example', import.meta.url)),
      'utf8',
    );

    expect(compose).toContain('DIRECTORY_QUERY_PLAN: ${DIRECTORY_QUERY_PLAN:-legacy}');
    expect(environment).toContain('DIRECTORY_QUERY_PLAN=legacy');
    expect(compose).toContain('HEAD_NECK_DOCX_EXPORT_CONFIG: ${HEAD_NECK_DOCX_EXPORT_CONFIG:-}');
  });

  it('uses a root-owned atomic global switch and recreates every compose API instance', async () => {
    const source = await readScript('directory-query-plan-switch.sh');

    expect(source).toContain('legacy|candidate');
    expect(source).toContain('/var/lock/schedule-release.lock');
    expect(source).toContain('mktemp "$DEPLOY_DIR/.env.production.directory-plan.XXXXXX"');
    expect(source).toContain('mv -f -- "$NEXT_ENV" "$ENV_FILE"');
    expect(source).toContain('up -d --force-recreate api');
    expect(source).toContain('compose ps -q api');
    expect(source).toContain('DIRECTORY_QUERY_PLAN');
    expect(source).not.toMatch(/(?:^|\n)\s*(?:source|\.)\s+[^\n]*\.env\.production/u);
  });

  it('requires exact migration and index readiness before candidate but always permits legacy rollback', async () => {
    const source = await readScript('directory-query-plan-switch.sh');
    const verifySource = await readScript('ecs-verify.sh');

    expect(source).toContain('0053_directory_candidate_covering_index.sql');
    expect(source).toContain('created_at = 1785542400053');
    expect(source).toContain('entry_id,type,normalized_value');
    expect(source).toContain('BTREE');
    expect(source).toContain('YES');
    expect(source).toContain('if [ "$DESIRED_PLAN" = "candidate" ]');
    expect(source).toContain('restore_legacy_after_failed_candidate');
    expect(source).toContain('legacy rollback remains active');
    expect(verifySource).toContain('migrations/0053_directory_candidate_covering_index.sql');
    expect(verifySource).toContain('created_at = 1785542400053');
    expect(verifySource).toContain('0053 migration journal 身份与 release SQL hash 不一致');
  });
});

describe('hash-identical release reuse', () => {
  it('updates only release metadata after verifying all retained artifact hashes', async () => {
    const source = await readScript('ecs-reuse-release.sh');

    expect(source).toContain('/var/lock/schedule-release.lock');
    expect(source).toContain('rollbackCandidate');
    expect(source).toContain('gitCommit');
    expect(source).toContain('distArchiveSha256');
    expect(source).toContain('apiRuntimeArchiveSha256');
    expect(source).toContain('cp --reflink=auto');
    expect(source).toContain('restore_previous_metadata');
    expect(source).toContain('ecs-verify.sh');
    expect(source).not.toContain('compose stop');
    expect(source).not.toContain('migrate.js');
    expect(source).not.toContain('force-recreate');
  });
});
