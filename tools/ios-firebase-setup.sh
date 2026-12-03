#!/usr/bin/env bash
# Run once in Cloud Shell. Registers the iPhone app with Firebase, saves its (public) GoogleService-Info.plist
# into the GitHub repo, and turns on Sign in with Apple in Firebase Auth. Prints nothing secret.
set -euo pipefail
P=gin-xiii; B=com.apotheosis.ginxiii; R=Dukevpotter/gin-xiii
cd ~ && mkdir -p gin13-ios && cd gin13-ios
APP=$(firebase apps:list IOS --project $P --json | python3 -c "import sys,json;a=[x for x in json.load(sys.stdin)['result'] if x.get('bundleId')=='$B'];print(a[0]['appId'] if a else '')")
if [ -z "$APP" ]; then
  firebase apps:create IOS "Gin XIII iPhone" --bundle-id $B --project $P >/dev/null
  sleep 5
  APP=$(firebase apps:list IOS --project $P --json | python3 -c "import sys,json;a=[x for x in json.load(sys.stdin)['result'] if x.get('bundleId')=='$B'];print(a[0]['appId'])")
fi
echo "iOS app: $APP"
for i in 1 2 3 4 5 6; do
  firebase apps:sdkconfig IOS "$APP" --project $P --out GoogleService-Info.plist >/dev/null 2>&1 || firebase apps:sdkconfig IOS "$APP" --project $P > GoogleService-Info.plist
  grep -q REVERSED_CLIENT_ID GoogleService-Info.plist && break
  echo "waiting for Google iOS client..."; sleep 20
done
grep -q REVERSED_CLIENT_ID GoogleService-Info.plist && echo "plist has Google client: yes" || echo "plist has Google client: NO"
SHA=$(gh api repos/$R/contents/ios-app/ios/App/App/GoogleService-Info.plist -q .sha 2>/dev/null || true)
[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || SHA=""
gh api -X PUT repos/$R/contents/ios-app/ios/App/App/GoogleService-Info.plist -f message="Add Firebase iOS config (GoogleService-Info.plist)" -f content="$(base64 -w0 GoogleService-Info.plist)" ${SHA:+-f sha=$SHA} -q .commit.sha
TOKEN=$(gcloud auth print-access-token)
H=(-H "Authorization: Bearer $TOKEN" -H "x-goog-user-project: $P" -H "Content-Type: application/json")
U=https://identitytoolkit.googleapis.com/admin/v2/projects/$P/defaultSupportedIdpConfigs
if curl -fsS "${H[@]}" "$U/apple.com" >/dev/null 2>&1; then
  curl -fsS -X PATCH "${H[@]}" "$U/apple.com?updateMask=enabled,clientId" -d "{\"enabled\":true,\"clientId\":\"$B\"}" >/dev/null && echo "Apple sign-in: updated"
else
  curl -fsS -X POST "${H[@]}" "$U?idpId=apple.com" -d "{\"enabled\":true,\"clientId\":\"$B\"}" >/dev/null && echo "Apple sign-in: enabled"
fi
curl -fsS "${H[@]}" "$U/google.com" | python3 -c "import sys,json;print('Google sign-in enabled:',json.load(sys.stdin).get('enabled'))"
echo ALL_DONE
