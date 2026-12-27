#!/usr/bin/env bash
# Builds the last commit, updates the database, checks the new version, and sends it the traffic.
#
#   PROJECT_ID=... deploy/deploy.sh
set -euo pipefail

: "${PROJECT_ID:?}"
REGION=${REGION:-me-central1}
export CLOUDSDK_CORE_PROJECT=$PROJECT_ID CLOUDSDK_RUN_REGION=$REGION CLOUDSDK_CORE_DISABLE_PROMPTS=1
cd "$(dirname "$0")/.."

if [[ -n $(git status --porcelain) ]]; then
  echo "Commit first: the image is named after the commit." >&2
  exit 1
fi
commit=$(git rev-parse --short HEAD)
image=$REGION-docker.pkg.dev/$PROJECT_ID/payments/api:$commit
# A changed secret or a retry deploys the same commit again, and its image is already there.
gcloud artifacts docker images describe "$image" >/dev/null 2>&1 ||
  gcloud builds submit --tag "$image"

common=(--image "$image" --service-account "payments@$PROJECT_ID.iam.gserviceaccount.com"
  --set-cloudsql-instances "$PROJECT_ID:$REGION:payments")

# The old version still serves while this runs, so a change to the table must not break it.
gcloud run jobs deploy payments-migrate "${common[@]}" --set-secrets DATABASE_URL=database-url:1 \
  --command node --args dist/migrate.js --wait

# Empty before the first version works. Then there is nothing to protect, and gcloud needs that.
live=$(gcloud run services list --filter=metadata.name=payments \
  --format='value(status.latestReadyRevisionName)')
# By number, so that a running version keeps the secret it started with.
version=$(gcloud secrets versions describe latest --secret=webhook-secret \
  --format='value(name.basename())')
release=$commit-$(date +%s)

# The new version is reachable only at its own address until it passes the checks.
# 3 instances with 5 connections each, twice during a deployment, stay below the database's 50.
gcloud run deploy payments "${common[@]}" --revision-suffix "$release" --tag candidate \
  ${live:+--no-traffic} --no-invoker-iam-check --min 1 --max-instances 3 --timeout 10s \
  --set-secrets "DATABASE_URL=database-url:1,WEBHOOK_SECRET=webhook-secret:$version"
trap 'gcloud run services update-traffic payments --remove-tags candidate >/dev/null' EXIT

# None of these stores anything. The 400 needs the right secret, and the 404 needs the database.
url=$(gcloud run services describe payments --format='value(status.url)')
candidate=${url/https:\/\//https://candidate---}
secret=$(gcloud secrets versions access "$version" --secret=webhook-secret)
signature=$(printf '{}' | openssl dgst -sha256 -hmac "$secret" -r | cut -d' ' -f1)
check() {
  local expected=$1 got
  shift
  got=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 30 "$@")
  [[ $got == "$expected" ]] ||
    { echo "Expected $expected, got $got.${live:+ The traffic was not moved.}" >&2; exit 1; }
}
check 401 "$candidate/webhooks/payments" -d '{}'
check 400 "$candidate/webhooks/payments" -d '{}' -H "X-Signature: $signature"
check 404 "$candidate/payments/no-such-payment"
gcloud run services update-traffic payments --to-revisions "payments-$release=100"
echo "$url"
