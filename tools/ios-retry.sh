#!/usr/bin/env bash
# Restarts the newest iPhone build of each app on main when GitHub cancelled it for want of a
# free Mac (it gives up after 15 minutes in the queue). Builds older than a day are left alone.
# Run by .github/workflows/ios-retry.yml. DRY=1 only says what it would restart.
set -euo pipefail
: "${REPO:?owner/name}"
since=$(date -u -d '24 hours ago' +%Y-%m-%dT%H:%M:%SZ)

for app in dogear pedigree satchel schnauzer; do
  run=$(gh api "repos/$REPO/actions/workflows/$app-ios.yml/runs?branch=main&per_page=20" \
    --jq '[.workflow_runs[] | select(.event != "pull_request")][0] // empty | [.id, .status, .conclusion // "-", .created_at] | @tsv')
  [ -n "$run" ] || { echo "$app: no builds"; continue; }
  read -r id status conclusion created <<< "$run"
  if [ "$status" != completed ] || [ "$conclusion" = success ]; then echo "$app: $status $conclusion"; continue; fi
  if [[ "$created" < "$since" ]]; then echo "$app: older than a day, left alone"; continue; fi

  # Only this reason: a real failure, or a build someone stopped, needs a person.
  noMac=0
  for job in $(gh api "repos/$REPO/actions/runs/$id/jobs?per_page=50" --jq '.jobs[] | select(.conclusion == "cancelled") | .id'); do
    if gh api "repos/$REPO/check-runs/$job/annotations" --jq '.[].message' | grep -q 'not acquired by Runner'; then noMac=1; fi
  done
  if [ "$noMac" = 0 ]; then echo "$app: ended for another reason, left alone"; continue; fi

  echo "$app: no Mac was free, restarting run $id"
  [ -n "${DRY:-}" ] || gh api -X POST "repos/$REPO/actions/runs/$id/rerun-failed-jobs" > /dev/null
done
