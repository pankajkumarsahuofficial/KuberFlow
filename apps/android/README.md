# KuberFloww for Android

A small Android app that opens the live web app (`https://kuberflow.vercel.app`) full screen, as a
[Trusted Web Activity](https://developer.chrome.com/docs/android/trusted-web-activity). Login, data and every page
are the same as on the web, and a web deploy updates the app without a new APK.

It adds: home screen icon with shortcuts, "Share to KuberFloww" for PDF/Excel/CSV statements, and opening
KuberFloww links in the app.

## Build

Needs JDK 17+ and the Android SDK (platform 36).

```bash
cd apps/android
./gradlew assembleRelease -PkeystoreProperties=/path/to/keystore.properties   # app/build/outputs/apk/release
./gradlew bundleRelease   -PkeystoreProperties=/path/to/keystore.properties   # .aab for Play Store
```

Before giving out an APK, run the launch test (it opens the app from its icon with the real manifest):

```bash
./gradlew testDebugUnitTest
```

Copy the signed release APK to `apps/web/public/KuberFloww.apk`: the website's "Download the Android app" button serves it.

Raise `versionCode` in `app/build.gradle` for every APK given to users.

## Signing key

The key is **not** in this repository. Keep `kuberflow-release.jks` and `keystore.properties` safe: phones accept an
update only when it is signed with the same key. The key's SHA-256 fingerprint is in
`apps/web/public/.well-known/assetlinks.json`; without a match there, Android shows the browser address bar in the app.
If Play App Signing is used later, add Google's fingerprint to that file too.

## Changing the domain

Change `webHost` in `app/build.gradle` and make sure the new site serves the same `assetlinks.json`.
