# Install 92nd Minute on Android

Open the [latest release](https://github.com/Razee4315/92nd-minute/releases/latest) and choose the right APK for your phone.

| Current installation | File to download | App ID |
| --- | --- | --- |
| New player or regular game | `92nd-Minute-1.7.0-android.apk` | `app.minute92.game` |
| 92nd Minute First Touch, including the Second Touch preview | `92nd-Minute-1.7.0-first-touch.apk` | `app.minute92.firsttouch` |

Open the APK on the phone. When updating, keep the installed game and choose **Update**. The apps have separate saves. If Android offers a fresh installation when you expect an update, check which app is already installed. Uninstalling erases that app’s local leagues and settings. Both builds support ARM64, ARMv7 and x86-64 on Android 8 or newer with WebGL 2 and an up-to-date Android System WebView.

To check a file on Windows, run `Get-FileHash .\92nd-Minute-1.7.0-android.apk -Algorithm SHA256` with your chosen filename. Compare the result with the release’s `SHA256SUMS`.

## Start playing

Tap **Play match**, choose two clubs and tap **Kick off**. Press **Pass** to start. Use the [match and sound guide](FIRST-TOUCH.md#first-match). For slower phones, try **Settings → Picture → Graphics → Fast**. Gameplay, audio, replays and local league saves work offline.

## GitHub builds

The repository owner can start the [build workflow](https://github.com/Razee4315/92nd-minute/actions/workflows/android.yml) manually. A local Android SDK, NDK and keystore are unnecessary.

- With **universal** on `main` or `android/first-touch`, the runner signs the First Touch app with its dedicated identity and checks its certificate. The optional upgrade test installs two pinned previous phone builds while their GitHub artifacts are available.
- With **release** on `check/1.5.0`, the [packaging jobs](.github/workflows/packages.yml) produce the regular APK, Windows setup program and MSI. This is the historical branch that retains the regular Android development signing identity. Fast-forward it to the reviewed revision before packaging. A missing identity stops the build. The certificate must match the verified 1.6.0 download. The emulator installs 1.6.0 and upgrades it in place.
- [The verifier](tools/verify-android.mjs) checks the compiled manifest, allowed permissions, libraries, package identity, minimum Android version, alignment and signatures. The Android 15 emulator runs the uploaded bytes through match setup, kickoff, controls, pause and background recovery. The Windows runner launches the game after packaging.
- Installer artifacts stay in the workflow until the maintainer publishes the checked files as a GitHub release. These jobs do not publish to Google Play.

## On a real phone

Check a match in airplane mode. Turn the phone between landscape orientations to check cutouts. Switch apps with the movement stick held, return and confirm the game is paused with no input stuck. Try the graphics settings and verify crowd, music and commentary volume after a restart. A physical phone is necessary to evaluate sustained frame rate, battery use, gesture latency and speaker balance.
