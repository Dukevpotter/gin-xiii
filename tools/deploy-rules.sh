#!/usr/bin/env bash
# Publishes web/firestore.rules from GitHub to the live gin-xiii Firestore (run in Cloud Shell).
set -euo pipefail
P=gin-xiii
T=$(gcloud auth print-access-token)
RULES=$(gh api repos/Dukevpotter/gin-xiii/contents/web/firestore.rules -H 'Accept: application/vnd.github.raw')
BODY=$(python3 -c 'import json,sys; print(json.dumps({"source":{"files":[{"name":"firestore.rules","content":sys.stdin.read()}]}}))' <<<"$RULES")
RS=$(curl -fsS -X POST -H "Authorization: Bearer $T" -H "x-goog-user-project: $P" -H 'Content-Type: application/json' \
  "https://firebaserules.googleapis.com/v1/projects/$P/rulesets" -d "$BODY" | python3 -c 'import json,sys; print(json.load(sys.stdin)["name"])')
echo "ruleset: $RS"
curl -fsS -X PATCH -H "Authorization: Bearer $T" -H "x-goog-user-project: $P" -H 'Content-Type: application/json' \
  "https://firebaserules.googleapis.com/v1/projects/$P/releases/cloud.firestore" \
  -d "{\"release\":{\"name\":\"projects/$P/releases/cloud.firestore\",\"rulesetName\":\"$RS\"}}" >/dev/null
echo "RULES_LIVE"
