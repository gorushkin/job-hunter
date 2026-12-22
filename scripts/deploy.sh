#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

new_image=${1:?Image with SHA tag is required}
compose_file=compose.prod.yaml
env_file=.env
env_next=.env.next
env_previous=.env.previous
state_file=.image

[[ -f "$compose_file" ]] || { echo "Missing $compose_file" >&2; exit 1; }
[[ -f "$env_next" ]] || { echo "Missing $env_next" >&2; exit 1; }

previous_image=""
if [[ -s "$state_file" ]]; then
  previous_image=$(tr -d '\r\n' < "$state_file")
fi

if [[ -f "$env_file" ]]; then
  cp "$env_file" "$env_previous"
  chmod 600 "$env_previous"
fi

run_compose() {
  local env_path=$1 image=$2
  shift 2
  JOB_HUNTER_IMAGE="$image" docker compose --env-file "$env_path" -f "$compose_file" "$@"
}

rollback_needed=false
succeeded=false

rollback() {
  if [[ -z "$previous_image" || ! -f "$env_previous" ]]; then
    echo "No previous image and environment; cannot roll back" >&2
    return 1
  fi
  cp "$env_previous" "$env_file"
  chmod 600 "$env_file"
  run_compose "$env_file" "$previous_image" up -d --wait --wait-timeout 60 --no-deps --force-recreate job-hunter
}

cleanup() {
  local status=$?
  trap - EXIT
  if [[ "$succeeded" != true && "$rollback_needed" == true ]]; then
    echo "Deployment failed; attempting to roll back job-hunter" >&2
    if rollback; then
      echo "Rolled back to $previous_image" >&2
    else
      echo "Rollback unavailable or failed; manual intervention required" >&2
    fi
  fi
  rm -f "$env_next"
  if [[ "$succeeded" == true ]]; then
    rm -f "$env_previous"
  fi
  exit "$status"
}
trap cleanup EXIT

docker pull "$new_image"
rollback_needed=true
run_compose "$env_next" "$new_image" up -d --wait --wait-timeout 60 --no-deps --force-recreate job-hunter

mv "$env_next" "$env_file"
chmod 600 "$env_file"
printf '%s\n' "$new_image" > "${state_file}.tmp"
mv "${state_file}.tmp" "$state_file"
chmod 600 "$state_file"
succeeded=true
echo "Deployment healthy: $new_image"
