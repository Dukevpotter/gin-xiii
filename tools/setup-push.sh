#!/usr/bin/env bash
# One-time: turn on push notifications for Gin XIII (run in Cloud Shell as the project owner).
set -euo pipefail
P=gin-xiii; REPO=Dukevpotter/gin-xiii; BR=${BR:-main}
echo "== billing"; gcloud beta billing projects describe $P --format='value(billingEnabled)' 2>/dev/null || true
echo "== turning on Google services (first time takes a minute)"
gcloud services enable cloudfunctions.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com run.googleapis.com \
  eventarc.googleapis.com secretmanager.googleapis.com pubsub.googleapis.com --project $P
cd ~ && rm -rf gin13push && gh repo clone $REPO gin13push -- -q --depth 1 -b "$BR"
cd gin13push/web/functions && npm install --silent --no-audit --no-fund
if ! gcloud secrets describe VAPID_PRIVATE --project $P >/dev/null 2>&1; then
  echo "== making push keys"
  node -e "const k=require('web-push').generateVAPIDKeys();const fs=require('fs');fs.writeFileSync('/tmp/gpub',k.publicKey);fs.writeFileSync('/tmp/gpriv',k.privateKey)"
  gcloud secrets create VAPID_PRIVATE --data-file=/tmp/gpriv --project $P >/dev/null
  gcloud secrets create VAPID_PUBLIC --data-file=/tmp/gpub --project $P >/dev/null
  rm -f /tmp/gpriv /tmp/gpub
fi
PUB=$(gcloud secrets versions access latest --secret VAPID_PUBLIC --project $P)
echo "== public push key: $PUB"
SHA=$(gh api "repos/$REPO/contents/web/public/push-key.txt?ref=main" -q .sha 2>/dev/null || true); [[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || SHA=""
gh api -X PUT repos/$REPO/contents/web/public/push-key.txt -f message="Push notifications: public key" \
  -f content="$(printf '%s' "$PUB" | base64 -w0)" -f branch=main ${SHA:+-f sha=$SHA} -q .commit.sha
echo "== deploying security rules and the notification sender"
cd .. && npx -y firebase-tools@13 deploy --only firestore:rules,functions --project $P --non-interactive --force
echo "PUSH_DONE"
