#!/usr/bin/env bash
# Fires gamePush once with a throwaway table, prints the function's log lines, then deletes the table.
set -euo pipefail
P=gin-xiii; T=$(gcloud auth print-access-token); B="https://firestore.googleapis.com/v1/projects/$P/databases/(default)/documents"
H=(-H "Authorization: Bearer $T" -H "x-goog-user-project: $P" -H 'Content-Type: application/json')
curl -fsS -X PATCH "${H[@]}" "$B/games/zzpushtest" -d '{"fields":{"id":{"stringValue":"zzpushtest"},"name":{"stringValue":"Push test"},"status":{"stringValue":"lobby"},"hostName":{"stringValue":"Test"},"invited":{"arrayValue":{}}}}' >/dev/null
sleep 3
curl -fsS -X PATCH "${H[@]}" "$B/games/zzpushtest?updateMask.fieldPaths=invited" -d '{"fields":{"invited":{"arrayValue":{"values":[{"stringValue":"nobody-test-uid"}]}}}}' >/dev/null
sleep 25
gcloud functions logs read gamePush --region us-central1 --project $P --limit 15 2>/dev/null | tail -15 || true
curl -fsS -X DELETE "${H[@]}" "$B/games/zzpushtest" >/dev/null
echo SELFTEST_DONE
