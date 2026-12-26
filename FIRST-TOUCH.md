# 92nd Minute First Touch

First Touch and the regular game have the same match features. First Touch keeps the app ID used by the Android previews, so you can update them in place.

## Update your phone

Choose the file ending in `-first-touch.apk` from the [latest release](https://github.com/Razee4315/92nd-minute/releases/latest). Open it on the phone and choose **Update**. Keep the previous app installed to retain seasons and settings. See [Android installation](ANDROID.md) for both editions.

## First match

- Tap **Play match**, pick two clubs, then **Kick off**. Choose **Formation** first if you want to change the lineup.
- Tap **Pass** to start play. Drag the stick gently to walk and push to the gold rim to sprint. Hold a direction through a short pass and watch the highlighted receiver meet the ball. Release and steer again to take over.
- Hold **Shoot** and release in the green. When through on goal, aim to one side or chip a keeper who has come off his line. A straight dribble can end in a low pickup, including in Counterattack. A clean pickup appears as **Keeper claim** in the match replay and does not increase the shot or save counts.
- Defending, tap **Keeper** for a short rush. Hold for a longer run. The button reads **Rushing** while the call is active. If the action is too far away the game explains why. When you have possession that button becomes **Through**.
- Open **Pause → Replay last play → Inspect** to check a kick or keeper claim. Change the angle or step through the frames.
- In **Settings → Sound**, turn off **Music during play** to hear the stadium and commentary alone in the match. Set **Music volume** to zero to silence the soundtrack everywhere. The [music credits](public/music/CREDITS.txt) list the recordings and their licenses.
- Try switching apps mid-match and returning. The game should wait for **Resume**. Check audio and touch response on the phone. For slow play, try **Pause → Settings → Picture → Graphics → Fast**.

## Build and test

The [GitHub build guide](ANDROID.md#github-builds) explains the two signing paths. On a development checkout with Node.js 24, run `npm ci` followed by `npm run dev`. Open [the local game](http://localhost:4339/).

The following workflow choices run tests without building an APK. **field** exercises the browser game, including 72 receiver routes, touch controls, the stadium, sound and replay. **motion** measures contacts on the moving models. **records** uses the first version's match engine to reproduce the same nine games with the updated animations. **quick**, **unseen** and **simulation** run match simulations with different durations. **touch** focuses on the recent phone issues.

For closer inspection, **cadence** checks play at 15 Hz, 24 Hz and varying frame times. **high** repeats a falling cross at different stride phases and angles. **cushion** shows the same throw-in on the earlier and current physics engines with five frames after chest contact. **footage** saves 48 frames per strike from three angles, including a volley and a header. **mix** captures the audio graph and **stands** renders the crowd at both grounds. **live** plays a rainy match in Chrome. Its saved contact inputs work with `node tools/pose-lab.mjs path/to/cases-live.json`.
