#!/usr/bin/env bash
set -Eeuo pipefail

# Generate due reminders, complete pending exports, and deliver pending
# browser/WeChat notifications.
# The host cron invokes this script every minute; flock prevents overlapping
# runs when a slow push provider or a busy database delays one invocation.
#
# 2 vCPU/1.6GB 小机器资源铁律：每分钟为每个作业新起一个一次性容器，会让机器
# 持续读镜像层、重新分配内存并挤出页缓存；生产实测把 API 请求拖到 5-12 秒。
# 因此每轮优先在常驻的 api 容器里启动一个 Node 进程，依次执行各项作业。
# 只有 api 容器不可用时才回退到一次性容器。
DEPLOY_DIR=/opt/schedule
COMPOSE_FILE=infra/docker/compose.prod.yml
API_CONTAINER=medical-schedule-prod-api-1
JOB_RUNNER=apps/api/dist/jobs/run-job.js
LOCK_FILE=/run/lock/schedule-notifications.lock

cd "$DEPLOY_DIR"
exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  exit 0
fi

api_is_running() {
  [ "$(docker inspect --format '{{.State.Running}}' "$API_CONTAINER" 2>/dev/null || true)" = "true" ]
}

fallback=(docker compose --env-file .env.production -f "$COMPOSE_FILE" run --rm api)

# Rollback keeps the installed scheduler while swapping the API artifact. Check
# the runner that each dispatch path will use before passing the new flag.
if api_is_running; then
  if docker exec "$API_CONTAINER" grep -Fq -- '--minute-jobs' "$JOB_RUNNER" 2>/dev/null; then
    exec docker exec "$API_CONTAINER" node "$JOB_RUNNER" --minute-jobs
  fi
elif grep -Fq -- '--minute-jobs' "$JOB_RUNNER" 2>/dev/null; then
  exec "${fallback[@]}" node "$JOB_RUNNER" --minute-jobs
fi

run_legacy_job() {
  if api_is_running; then
    docker exec "$API_CONTAINER" node "$JOB_RUNNER" "--job=$1"
  else
    "${fallback[@]}" node "$JOB_RUNNER" "--job=$1"
  fi
}

status=0
for job in export-jobs duty-reminders external-duty-check notification-retry; do
  if ! run_legacy_job "$job"; then
    echo "[notifications] $job failed" >&2
    status=1
  fi
done
exit "$status"
