# Gin XIII

The family card game: website, iPhone app and Android app, owned by Apotheosis LLC.

| Folder | What it is |
|---|---|
| `web/` | The game itself (`src/`), built into `public/` by `./build.sh`, hosted on Firebase at gin-xiii.firebaseapp.com |
| `ios-app/` | iPhone app (Capacitor). Bundles `web/public` so it plays offline against the computer |
| `android/` | Google Play app (Trusted Web Activity). Opens the live site full screen |
| `storekit/` | Icons, screenshots, feature graphic and listing text for both stores |
| `.github/workflows/` | Cloud builds: publish website, compile iPhone app (on a Mac), build Android bundle |

## One-time setup checklist
1. **GitHub:** create a private repository, upload this folder, and connect GitHub to Claude (claude.ai › Settings › Connectors).
2. **Website auto-publish:** Firebase console › Project settings › Service accounts › Generate new private key. Save the JSON as GitHub secret `FIREBASE_SERVICE_ACCOUNT`. After that, every change to `web/` publishes itself.
3. **Apple** (after Apple Developer enrollment as Apotheosis LLC):
   - App Store Connect › Apps › New app: name Gin XIII, bundle ID `com.apotheosis.ginxiii`.
   - App Store Connect › Users and Access › Integrations › App Store Connect API: create a key with App Manager access.
   - GitHub secrets: `APPLE_TEAM_ID`, `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8_BASE64` (the .p8 file, base64-encoded).
   - Run the **iPhone app** workflow; the build appears in TestFlight.
4. **Google Play** (after Play Console enrollment as Apotheosis LLC):
   - Create an upload key: `keytool -genkeypair -v -keystore upload.keystore -alias ginxiii -keyalg RSA -keysize 2048 -validity 10000`
   - GitHub secrets: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_PASSWORD`.
   - Run the **Android app** workflow, download `gin-xiii.aab`, upload it to Play Console (Play App Signing on).
   - Copy the **app signing key SHA-256** from Play Console › App integrity into `web/public/.well-known/assetlinks.json` (template below) so the app opens without a browser bar.

```json
[{"relation":["delegate_permission/common.handle_all_urls"],
  "target":{"namespace":"android_app","package_name":"com.apotheosis.ginxiii",
            "sha256_cert_fingerprints":["PASTE:SHA256:FROM:PLAY:CONSOLE"]}}]
```

## Later (version 1.1)
- Google and Sign in with Apple inside the iPhone app (needs Apple account IDs).
- "Your turn" push notifications (needs Firebase pay-as-you-go plan and an Apple push key).
- Server-side ratings before opening to the public.
