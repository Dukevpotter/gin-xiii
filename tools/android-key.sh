#!/usr/bin/env bash
# Run once in Cloud Shell: makes the Android upload key, saves it as GitHub secrets, starts a signed build.
# The key stays in ~/gin13 (upload.keystore + upload-key-password.txt). Nothing secret is printed.
set -euo pipefail
R=Dukevpotter/gin-xiii
mkdir -p ~/gin13 && cd ~/gin13
if [ -f upload.keystore ]; then
  P=$(sed -n 's/^password=//p' upload-key-password.txt)
  echo "Upload key already exists; reusing it."
else
  P=$(openssl rand -base64 30 | tr -dc A-Za-z0-9 | head -c 24)
  keytool -genkeypair -keystore upload.keystore -alias ginxiii -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$P" -keypass "$P" -dname 'CN=Apotheosis LLC, O=Apotheosis LLC, L=Edmond, ST=Oklahoma, C=US' >/dev/null 2>&1
  printf 'alias=ginxiii\npassword=%s\n' "$P" > upload-key-password.txt
  chmod 600 upload.keystore upload-key-password.txt
  echo "Made a new upload key."
fi
base64 -w0 upload.keystore | gh secret set ANDROID_KEYSTORE_BASE64 -R $R
printf %s "$P" | gh secret set ANDROID_KEYSTORE_PASSWORD -R $R
printf %s "$P" | gh secret set ANDROID_KEY_PASSWORD -R $R
keytool -list -v -keystore upload.keystore -storepass "$P" | grep SHA256
gh workflow run android.yml -R $R --ref main
echo ALL_DONE
