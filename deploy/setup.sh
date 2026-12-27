#!/usr/bin/env bash
# Prepares an empty Google Cloud project. Safe to run again: it creates only what is missing.
#
#   PROJECT_ID=... WEBHOOK_SECRET=... deploy/setup.sh
set -euo pipefail

: "${PROJECT_ID:?}" "${WEBHOOK_SECRET:?}"
REGION=${REGION:-me-central1}
export CLOUDSDK_CORE_PROJECT=$PROJECT_ID CLOUDSDK_CORE_DISABLE_PROMPTS=1
account=payments@$PROJECT_ID.iam.gserviceaccount.com

exists() { "$@" >/dev/null 2>&1; }
grant() {
  gcloud projects add-iam-policy-binding "$PROJECT_ID" --condition=None \
    --member="serviceAccount:$1" --role="$2" >/dev/null
}

gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com \
  secretmanager.googleapis.com sqladmin.googleapis.com iam.googleapis.com cloudresourcemanager.googleapis.com

exists gcloud artifacts repositories describe payments --location="$REGION" ||
  gcloud artifacts repositories create payments --repository-format=docker --location="$REGION"
# Cloud Build runs as this account, and a new project may give it no role.
number=$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')
grant "$number-compute@developer.gserviceaccount.com" roles/run.builder

exists gcloud iam service-accounts describe "$account" || gcloud iam service-accounts create payments

# Without --edition, PostgreSQL 16 and later get the expensive one. The public address accepts no
# direct connection: only an account with the cloudsql.client role gets as far as the password.
exists gcloud sql instances describe payments ||
  gcloud sql instances create payments --region="$REGION" --database-version=POSTGRES_18 \
    --edition=enterprise --tier=db-g1-small --storage-size=10 --backup-start-time=02:00 \
    --connector-enforcement=REQUIRED --deletion-protection
exists gcloud sql databases describe payments --instance=payments ||
  gcloud sql databases create payments --instance=payments

for name in webhook-secret database-url; do
  exists gcloud secrets describe "$name" || gcloud secrets create "$name"
done
# printf, not echo: a line break at the end would become part of the secret.
add() { printf %s "$2" | gcloud secrets versions add "$1" --data-file=-; }

# A changed secret becomes a new version, and the next deployment takes the newest one.
stored=$(gcloud secrets versions access latest --secret=webhook-secret 2>/dev/null) || stored=
[[ $stored == "$WEBHOOK_SECRET" ]] || add webhook-secret "$WEBHOOK_SECRET"

# Always version 1. The password is read back from it, so the secret and the database agree.
password=$(openssl rand -hex 24)
exists gcloud secrets versions describe 1 --secret=database-url || add database-url \
  "postgresql://app:$password@localhost/payments?host=/cloudsql/$PROJECT_ID:$REGION:payments"
password=$(gcloud secrets versions access 1 --secret=database-url | cut -d: -f3 | cut -d@ -f1)
exists gcloud sql users create app --instance=payments --password="$password" ||
  gcloud sql users set-password app --instance=payments --password="$password"

# On every run, not only after creating: a new account can take minutes to be known everywhere.
grant "$account" roles/cloudsql.client
for name in webhook-secret database-url; do
  gcloud secrets add-iam-policy-binding "$name" --member="serviceAccount:$account" \
    --role=roles/secretmanager.secretAccessor >/dev/null
done
