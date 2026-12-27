#!/usr/bin/env bash
# Cloud Shell: publish Firestore rules and Cloud Functions from main (run after: cd ~/gin13push && git fetch origin main && git checkout FETCH_HEAD)
cd ~/gin13push || exit 1
bash tools/deploy-rules.sh
cd web/functions && npm install --silent --no-audit --no-fund && cd ..
npx -y firebase-tools@13 deploy --only functions --project gin-xiii --non-interactive --force 2>&1 | tail -8
echo FN_END
