# 92nd Minute · First Touch

This is the **android/first-touch** test branch. First Touch runs offline and installs as `app.minute92.firsttouch`. The regular game and First Touch keep separate saves. Use Android 8.0 or newer with an up-to-date Android System WebView and hardware WebGL 2 support.

## Install the test build

This update uses the same First Touch app ID and signing key as the original phone test. Open the newer APK over the installed game and choose **Update**. Keep your existing installation to preserve the league and settings.

1. Sign in to GitHub and open [Android test APK runs for this branch](https://github.com/Razee4315/92nd-minute/actions/workflows/android.yml?query=branch%3Aandroid%2Ffirst-touch). Choose a run for the commit you want. Check **Build and verify signed test APK** and the separate **Play the signed APK on Android 15** result. Simulation-only runs produce no APK.
2. Under **Artifacts**, download **92nd-Minute-FirstTouch-Android** and extract the ZIP. The artifact expires after 30 days. The ordinary Releases page carries a different build.
3. Open `92nd-Minute-universal-test.apk` on the phone. If prompted, allow installation from the file manager you used, then turn that permission off again. The APK covers ARM64, ARMv7 and x86-64.

To check the download in PowerShell, run `Get-FileHash .\92nd-Minute-universal-test.apk -Algorithm SHA256` in the extracted folder. Compare the hash with the run summary or the included `SHA256SUMS`. If an update fails, check that the run is newer and on this branch. Uninstalling First Touch erases its saves and settings.

## First match

- Tap **Play match**, pick two clubs, then **Kick off**. Choose **Formation** first if you want to change the lineup.
- Tap **Pass** to start play. Drag the stick gently to walk and push to the gold rim to sprint. Hold a direction through a short pass and watch the highlighted receiver meet the ball. Release and steer again to take over.
- Hold **Shoot** and release in the green. When through on goal, aim to one side or chip a keeper who has come off his line. A straight dribble can end in a low pickup, including in Counterattack. A clean pickup appears as **Keeper claim** in the match replay and does not increase the shot or save counts.
- Defending, tap **Keeper** for a short rush. Hold for a longer run. The button reads **Rushing** while the call is active. If the action is too far away the game explains why. When you have possession that button becomes **Through**.
- Open **Pause → Replay last play → Inspect** to check a kick or keeper claim. Change the angle or step through the frames.
- In **Settings → Sound**, turn off **Music during play** to hear the stadium and commentary alone in the match. Set **Music volume** to zero to silence the soundtrack everywhere. The [music credits](public/music/CREDITS.txt) list the recordings and their licenses.
- Try switching apps mid-match and returning. The game should wait for **Resume**. Check audio and touch response on the phone. For slow play, try **Pause → Settings → Picture → Graphics → Fast**.

## Request a fresh build

The repository owner can start the [GitHub Actions workflow](https://github.com/Razee4315/92nd-minute/actions/workflows/android.yml) manually. Choose **Run workflow**, select **android/first-touch** and choose **universal**. If the form omits the gameplay checks option, use GitHub CLI to request those checks explicitly.

```sh
gh workflow run android.yml --repo Razee4315/92nd-minute --ref android/first-touch -f package=universal -f checks=true
```

GitHub handles Android compilation, signing and verification. The emulator job uses the uploaded APK. Its **FirstTouch-Android-evidence** artifact contains screenshots and logs when available and expires after seven days. Check installation, frame pacing and sound on real hardware too. To test both upgrades on the emulator, include `-f upgrade=true` while builds 1006031 and 1006084 are available as artifacts. This option checks that a custom music level survives the update. Without it, the emulator does a clean install.

Other workflow choices run tests without building an APK. **field** exercises the browser game, including 72 receiver routes, touch controls, the stadium, sound and replay. **motion** measures contacts on the moving models. **records** uses the first version's match engine to reproduce the same nine games with the updated animations. **quick**, **unseen** and **simulation** run match simulations with different durations. **touch** focuses on the recent phone issues.

For closer inspection, **cadence** checks play at 15 Hz, 24 Hz and varying frame times. **high** repeats a falling cross at different stride phases and angles. **cushion** shows the same throw-in on the earlier and current physics engines with five frames after chest contact. **footage** saves 48 frames per strike from three angles, including a volley and a header. **mix** captures the audio graph and **stands** renders the crowd at both grounds. **live** plays a rainy match in Chrome. Its saved contact inputs work with `node tools/pose-lab.mjs path/to/cases-live.json`.

## Play in a desktop browser

Start from the [First Touch source](https://github.com/Razee4315/92nd-minute/tree/android/first-touch) using **Code → Download ZIP** or an existing branch checkout. With Node.js 24 installed, run these commands in the folder containing `package.json`. No Android SDK is needed.

```sh
npm ci
npm run dev
```

Open [the local game](http://localhost:4339/) in Chrome or Edge. Use the arrow keys to move, **S** to pass, **Shift** to sprint, **D** to charge and release a shot, **P** to pause and **R** for replay. Stop the server with **Ctrl+C**.
