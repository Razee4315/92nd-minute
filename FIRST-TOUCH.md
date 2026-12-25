# 92nd Minute · First Touch

This is the **android/first-touch** test branch. First Touch runs offline and installs as `app.minute92.firsttouch`. The regular game and First Touch keep separate saves. Use Android 8.0 or newer with an up-to-date Android System WebView and hardware WebGL 2 support.

## Install the test build

1. Sign in to GitHub and open [Android test APK runs for this branch](https://github.com/Razee4315/92nd-minute/actions/workflows/android.yml?query=branch%3Aandroid%2Ffirst-touch). Choose a run for the commit you want. Check **Build and verify signed test APK** and the separate **Play the signed APK on Android 15** result. Simulation-only runs produce no APK.
2. Under **Artifacts**, download **92nd-Minute-FirstTouch-Android** and extract the ZIP. The artifact expires after 30 days. The ordinary Releases page carries a different build.
3. Open `92nd-Minute-universal-test.apk` on the phone. If prompted, allow installation from the file manager you used, then turn that permission off again. The APK covers ARM64, ARMv7 and x86-64.

To check the download in PowerShell, run `Get-FileHash .\92nd-Minute-universal-test.apk -Algorithm SHA256` in the extracted folder. Compare the hash with the run summary or the included `SHA256SUMS`. If an update fails, check that the run is newer and on this branch. Uninstalling First Touch erases its saves and settings.

## First match

- Tap **Play match**, pick two clubs, then **Kick off**. Choose **Formation** first if you want to change the lineup.
- Tap **Pass** to start play. Drag the stick gently to walk and push to the gold rim to sprint. Hold a direction through a short pass and watch the highlighted receiver meet the ball. Release and steer again to take over.
- Hold **Shoot** and release in the green. Use **Pause → Replay last play → Inspect** to check the contact. Change the angle or step through the frames.
- Try switching apps mid-match and returning. The game should wait for **Resume**. Check audio and touch response on the phone. For slow play, try **Pause → Settings → Picture → Graphics → Fast**.

## Request a fresh build

The repository owner can start the [GitHub Actions workflow](https://github.com/Razee4315/92nd-minute/actions/workflows/android.yml) manually. Choose **Run workflow**, select **android/first-touch** and choose **universal**. If the form omits the gameplay checks option, use GitHub CLI to request those checks explicitly.

```sh
gh workflow run android.yml --repo Razee4315/92nd-minute --ref android/first-touch -f package=universal -f checks=true
```

GitHub handles Android compilation, signing and verification. The emulator job uses the uploaded APK. Its **FirstTouch-Android-evidence** artifact contains screenshots and logs when available and expires after seven days. Check installation, frame pacing and sound on real hardware too.

## Play in a desktop browser

Start from the [First Touch source](https://github.com/Razee4315/92nd-minute/tree/android/first-touch) using **Code → Download ZIP** or an existing branch checkout. With Node.js 24 installed, run these commands in the folder containing `package.json`. No Android SDK is needed.

```sh
npm ci
npm run dev
```

Open [the local game](http://localhost:4339/) in Chrome or Edge. Use the arrow keys to move, **S** to pass, **Shift** to sprint, **D** to charge and release a shot, **P** to pause and **R** for replay. Stop the server with **Ctrl+C**.
