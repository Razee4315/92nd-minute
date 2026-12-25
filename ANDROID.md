# Android test builds on GitHub

The [Android test APK workflow](.github/workflows/android.yml) runs on GitHub's Ubuntu runners. The computer used to edit or play the web game needs no Android SDK, NDK, Java installation or signing key.

## Get the game

1. Open the [latest release](https://github.com/Razee4315/92nd-minute/releases/latest) and download the file ending in `android.apk`. `SHA256SUMS` lists its checksum.
2. For a build of newer work, sign in to GitHub, open a successful [**Android test APK** run](https://github.com/Razee4315/92nd-minute/actions/workflows/android.yml) and extract **92nd-Minute-Android-universal** from **Artifacts**.
3. Transfer the APK to the test phone and open it with Android's package installer. The package ID is `app.minute92.game`. Use Android 8.0 or newer with a current Android System WebView and hardware WebGL 2 support.
4. Start **Play match** or **Valley league**. A match should work in airplane mode, including audio and replays. Rotate between the two landscape orientations to check the camera cutout and gesture bar.

The universal package includes 64-bit ARM, 32-bit ARM and x86-64. A smaller ARM64 build is available through the workflow's architecture option. These packages use a development key. The runner caches it to allow updates, but a cache eviction can produce a new key. Android rejects an update with a different key. Uninstalling the app erases saved seasons, records and settings.

## Build path

Pushing to `android/match-night` starts a universal test build. Once the workflow is on the default branch, **Actions → Android test APK → Run workflow** also supports a manual build. The workflow has read-only repository permissions and uploads a run artifact. It does not publish to Google Play or deploy the website.

1. The runner sets up Node 24, Java 17 and Rust with Android targets, selects its preinstalled Android SDK and NDK, then runs the game tests and APK verifier tests.
2. Tauri generates the Android project. [The preparation script](tools/android.mjs) copies the [activity](src-tauri/android/MainActivity.kt) and launcher artwork into the generated tree, sets landscape orientation, requests graphics acceleration and drops the network permission from packaged builds. Permanent changes belong in these source files, as the generated tree is disposable.
3. [The packaging script](tools/android-apk.mjs) enables test signing only for that invocation. Vite builds the offline assets and Tauri bundles them with the native library.
4. [The verifier](tools/verify-android.mjs) checks Android package identity, SDK levels, permissions, CPU architectures, native library alignment, ZIP alignment and APK signature. A separate check verifies the renderer recovery hook made it into the generated Wry client. GitHub uploads the APK and checksum after those checks pass.

## Device checks

- Press Back during play to pause. Inside the pause menu, Back goes up one screen and then returns to the match. From the main menu, Back hands control to Android.
- Hold Sprint or Shoot and switch apps. Audio should stop and play should stay paused after returning. Resume and confirm no action is still held.
- In Settings, swap the movement stick, change camera and adjust stadium volume. Reopen the app and check the saved preferences.
- Finish a league match, close the game, then reopen Valley league. Verify that points were counted once. A completed fixture survives a restart. An unfinished fixture starts over.
- Test **Free kicks** and **Counterattack** in airplane mode. Music and sound credits open inside the app. The data credit includes the project address.

The production web smoke test emulates app-origin asset requests, safe areas, blocked storage, Back, pause and a lost WebGL context in Chrome. The universal build also runs a separate Android 15 emulator job on GitHub. It installs the exact artifact, checks the menus, starts a match, passes the ball and switches away and back. Screenshots and a log are attached to the run for seven days. A physical device is still needed to evaluate Android WebView performance, gestures and audio interruptions.
