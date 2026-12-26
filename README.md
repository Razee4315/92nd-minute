# 92nd Minute

[Play 92nd Minute](https://razee4315.github.io/92nd-minute/) · [Free kicks](https://razee4315.github.io/92nd-minute/?kick) · [Counterattack](https://razee4315.github.io/92nd-minute/?break)

A local Three.js football game with 11v11 exhibitions, a five-match Valley league, three-on-two attacks and three free-kick modes. The game varies faces, hair and kit details across the squad and keeps each player's look consistent through replays.

**Second Touch · 1.7.0** brings six local forwards to different teams and updates the movement, shooting, keeper, crowd and match audio. Push the stick to its gold rim to sprint. Tap **Keeper** to rush or hold it for a longer run. See the [first match guide](FIRST-TOUCH.md#first-match).

**Android** · [Get the latest APK](https://github.com/Razee4315/92nd-minute/releases/latest). For a new install or the regular game, choose the file ending in `-android.apk`. If you play **92nd Minute First Touch**, choose `-first-touch.apk` to keep your existing saves. [Installation and compatibility](ANDROID.md)

**Windows** · [Download the setup program or MSI](https://github.com/Razee4315/92nd-minute/releases/latest). The installers are unsigned, so Windows may ask for confirmation. To build them on Windows with Rust and the Visual Studio C++ build tools, run `npm ci` and `npm run windows`. Files go to `src-tauri/target/release/bundle`.

## Run

On Windows, after `npm ci` and `npm run build`, double-click [Play in browser.cmd](Play%20in%20browser.cmd) for a local preview. Keep the window open during play. Press Ctrl+C to stop the server.

For the web game, use Node 24 and npm. Run `npm ci` once on a fresh checkout and `npm run dev` to serve it at [localhost:4339](http://localhost:4339). Press Ctrl+C to stop. All runtime assets are local. Playing requires WebGL 2. No Colab session, API key, Python or GPU training is needed to play.

| Command | What it checks |
| --- | --- |
| `npm test` | Physics, weather, tactics, player motion, camera tracking, replay interpolation, league results, challenges and graphics pacing |
| `npm run build` | Type checking and production bundling |
| `npm run test:browser` | Menus, touch, league, match, cameras, commentary, replays, ceremony, skinned poses and challenges in installed Chrome. The command starts and closes its own Vite fixture. |
| `npm run test:browser -- mobile` | Six club home screens, stick speed, two-finger controls, hand preference, free kicks and Counterattack in touch emulation. |
| `npm run test:production` | Kick-off in `dist` and an offline run with the packaged app’s URL and content policy. Run `npm run build` first. |
| `npm run test:rig` | Posed skin against the physical ball, neck seams, joint continuity, movement, strikes, controls, restarts, saves, blocks and dribbling. Set `MOTION_STILLS=1` for the action sheets. |
| `npm run test:passes` | Passes in both directions, changing receiver speeds, held input, through balls, lobs and pressure. |
| `npm run test:field` | Chrome team selection, receiving by keyboard, venue and crowd reaction tests. |
| `npm run test:live` | Real-time Chrome match with rendering and both halves. |
| `npm run test:browser -- frames` | Optional Chrome frame timing at each detail level. Set `GRAPHICS_TIERS=-1` to exercise Auto, `MATCH_GROUND=skardu` to measure the soil venue and `MATCH_WEATHER=rain` or `snow` to measure the weather. |
| `npm run test:endurance -- --minutes=90 --seed=94` | AI against AI through both halves without clock jumps. Add `--realtime` to include real timer jitter and pauses for restarts. |

## Play the Valley league

Pick a club and face all five rivals once, with two or three games at home. Choose the lineup before each kickoff. Wins earn three points and draws earn one. Goal difference and goals scored break ties. Clubs still level share a position.

Finishing a match saves the table on this device. Leaving mid-match keeps the fixture open. Start a new season to try another club or difficulty. A gold star marks each club you've led to the title and the club selector shows your hardest title win. If storage is blocked, progress lasts for the current session.

## Play a match

Select **Play match** for a single-player exhibition. Choose your club on the left and an opponent on the right from six (Skardu, Shigar, Khaplu, Hunza, Olding and Sundus). Ground, weather, match length and difficulty sit below and can be left alone. Press one to see its choices, with pictures of each ground and weather. **Kick off** starts at once; **Formation** lets you change the shape and swap starters first. Home kicks off and attacks right in the first half. Teams swap ends and Away kicks off at half-time. Starting the match opens a skippable walkout, club anthem and formation graphic. Reduced-motion mode goes straight to kick-off. The match clock scales the chosen length to 90 minutes and stops for restarts and celebrations. The 90-minute option uses real-time halves and a more patient opponent that looks for clear shooting lanes.

Choose a **Ground** alongside match length and difficulty. City stadium is played on grass under floodlights. Skardu, the default, is an interpretation of the valley's terraces and mountain skyline with a chalked soil pitch. Balls roll farther and bounce higher there. Exhibitions remember your choice. In the Valley league, Skardu, Shigar and Khaplu host at the Skardu ground, and Hunza, Olding and Sundus at the City stadium.

Choose the **Weather** beside the ground. It works at both and exhibitions remember it.

| Weather | How it plays | How it looks |
| --- | --- | --- |
| Sunny | The default. | The usual light at each ground |
| Rain | The ball skids, rolls about a fifth farther and bites less when it lands. Slide tackles carry farther. | Falling rain, a dark sky and a wet shine on the pitch, with rain on the soundtrack |
| Snow | The ball stops about a sixth shorter and bounces lower. | Falling snow, a dusted pitch with the lines swept clear, footprints and an orange ball |

Passes and the restart guide allow for the weather, so a pass still reaches its target at the usual pace. Each league match has its own weather, shown before kickoff when it isn't sunny. Most are dry, and a retry gets the same conditions. Lower graphics levels draw fewer drops and flakes. Reduced motion thins and slows them.

The Skardu scenery is original 3D geometry inspired by [this photograph of the Skardu sports ground](https://www.geo.tv/latest/314540-skardu-becomes-worlds-highest-baseball-field). The game bundles no photos of the venue.

Each club has 11 starters and five substitutes. The new centre-forwards are Saqlain (Skardu), Saqib (Shigar), Khurram (Khaplu), Anas (Hunza), Sami (Olding) and Ali (Sundus). Their club draw is fixed across matches and replays. Other squad members are fictional. Pause, open **Team** and select an outfield player to see their full name and remaining stamina.

The first match explains itself: a line at the top says what to do next and disappears once you have done it. The cross beside it turns that off, and **Settings → Tips while playing** brings it back. **How to play**, on the home screen and in the pause menu, shows every button for touch, keyboard or controller.

Start with **S** or tap **Pass** at kick-off. During play, tap for a nearby teammate or hold for more power. Adjust the arrow until you release. The white ring suggests a receiver and turns amber for offside. On snow it is dark blue. Pressure, sprinting and rushed first touches can send the ball wide. A defender can intercept it or take a heavy touch away from you. The mini-map shows both teams during open play.

In open play, you can run in one direction and pass in another. Hold **Pass** or **Lob**, slide your thumb from the button in the direction you want, then release. With a keyboard, hold **S** or **A** and turn the arrow with **J** or **L**. This bypasses receiver assistance. A rushed strike under pressure can still drift.

### Aim a restart

Corners, free kicks, goal kicks, throw-ins and penalties have a flight guide. Choose where the ball should go and the kick is worked out to reach it. The dashed line shows the expected path. The mark shows where the ball comes down, or where it crosses the goal line, and turns red when it would miss the goal. Throws and goal kicks start aimed at a teammate and follow them until you steer. When you take a penalty, the camera stands behind the taker with the whole goal in view. Reduced motion keeps the main camera for every restart except penalties, which cut straight to a still view.

| Adjustment | Keyboard | Touch or mouse | Controller |
| --- | --- | --- | --- |
| Move the target | Arrow keys | Tap the spot, drag the pitch or steer the stick | Left stick or D-pad |
| Bend the ball | J / L | Slide sideways off Shoot | LB / RB |
| Hit it harder or softer | + / − | Hold the button for harder | Hold the button for harder |
| Exact height and speed (optional) | None | Height and Speed sliders | None |

On the pitch, up and down move the target further away or closer. In front of goal, they raise or lower it. Release the stick to keep your aim. Tap **S** for a short ball along the ground, **A** for a lob or **D** to shoot. On corners, throws and goal kicks, **D** takes the long option. Holding the button hits the ball harder and flatter at the same target. Once you set the height or speed with a slider or + / −, the kick uses exactly those values until you move the target closer or further away.

### Save a penalty

When you give one away, the camera moves behind your keeper. Pick one of six places to dive: left, centre or right, high or low. Left and right are as you see them. You have about three seconds before the run-up and can change your mind until the ball is struck.

| Keyboard | Touch or mouse | Controller |
| --- | --- | --- |
| Arrow keys, one zone at a time | Tap a zone in the goal or point the stick at it | Left stick or D-pad |

Watch the kicker. He usually lines up across from his target and runs towards it, though not always, and the hint is weaker on harder levels. The right zone saves most kicks. The right side at the wrong height stops a few and the wrong side almost none. If you make no choice, your keeper guesses. The ball only stays out when it meets his gloves or body, and a parry leaves a live rebound.

### Match controls

| Action | Keyboard | Standard gamepad |
| --- | --- | --- |
| Move and aim | Arrow keys | Left stick or D-pad |
| Sprint | W or either Shift | Right trigger |
| Pass or switch defender | S | Left face button |
| Lob or slide | A | Top face button |
| Through ball, or bring the keeper out | E | Right face button |
| Shoot, or tackle (hold to chase) | D or Space | Bottom face button |
| Shield the ball, or contain on foot | C | Left trigger |
| Finesse, driven or chip shot | Hold Q, C or Z while shooting | LB for finesse, RB for driven |
| Camera | V | Camera button on screen |
| Pause and settings | P or Escape | Start |
| Replay the last play | R | Last goal on the results screen |
| Skip highlight | Enter or Space | Bottom face button |

Hold shoot, aim with up or down and release in the green zone for a glowing Star Strike. On a touchscreen, drag off **Shoot** to place the ball in the goal. The crosshair opens when a rushed or off-balance shot is likely to miss. You can start charging as a pass comes in, or queue a first-time pass or shot in the last second before receiving it. The ball can hit the frame, be blocked or saved, and rebound into play. Scores trigger a run and a skippable alternate-angle replay. Corner decisions replay the build-up before returning to the corner flag. The results screen includes possession, shots, passes, saves, corners, fouls, cards and offsides.

Ease off the sprint before cutting inside for a tighter touch. The receiver goes to meet an ordinary pass. The direction used to aim the pass is ignored until you change it. Steer in a new direction to take over. Point into space just as the ball arrives to carry it straight into your run. From the wing, lob into the box and queue a shot as the ball approaches your striker to go for a header. When a high ball comes to you the buttons change to **Header**, **Head pass** and **Clear**. Left alone, your player goes up by himself when a rival is beside him and only a head can reach the ball.

**Pause** lists everything in one place: Team, Replay last play, How to play, Settings and **Leave**, which asks before it ends the game. Every screen inside it has **Back**, and Escape or the Android Back button does the same.

Open **Team** from pause, or **Manage team** at half-time, to switch formation or replace up to five outfield players. Select a player on the pitch diagram, choose a substitute and press **Replace**. The bars show stamina. Changes queued during play take effect at the next stoppage and can be cancelled before then. At a restart or half-time, a substitution is immediate. Replays keep the lineup from the original goal.

Press **R** in a match or choose **Replay last play** in Pause. Use **K** to inspect a key event and **[** or **]** to select the previous or next one. **Comma** and **period** step through the recorded frames. **V** changes camera. Drag or use Shift with the arrow keys to orbit, and scroll, pinch or press **−** or **=** to zoom. Look for **Offside check** on the frame the pass left the boot. The line belongs to that frame, even if the whistle comes later. Review is for inspection and leaves the referee's decision in place.

Freeze the replay, drag the timeline or change the speed. The **Movement stick** option swaps the stick and action buttons for right-thumb movement. Auto graphics lowers detail after sustained slow frames. Pick a fixed level to keep the same detail throughout.

On touchscreens, start dragging low on the stick side of the screen. A slight movement walks, a larger one runs, and pushing to the rim sprints. Look for the gold ring and ease back to slow down. You can steer and hold a pass with different thumbs. **Settings → Controls** lets you switch the stick side and adjust button size and transparency with a preview. The four action buttons switch to defensive actions when the opponent has possession. Use **Throw** for a short throw-in or **Long** to reach a more distant teammate. At a corner, hold **Cross** or tap **Pass** for the player coming short. Choose **Settings → Graphics → Fast** on the home screen or in the pause menu. The game mixes [recorded stadium sound and effects](public/audio/CREDITS.txt) with local audio cues. The [soundtrack](public/music/CREDITS.txt) uses CC0 instrumentals by HoliznaCC0. Skardu supporters play an original Balti-inspired dhol. In **Settings → Sound**, change **Music volume** or turn off **Music during play**. Open Settings to turn the commentary off, change its volume or show it as captions.

Keep your body between a defender and the ball to shield it. Hold **Tackle** to run to the ball carrier and stay goal-side of them, and tap it to make the challenge. A tap from a few strides away runs in and tackles on arrival. On Easy and Normal, containing long enough also pokes an open ball away for you, passes aimed near a teammate bend to them, and loose passes are easier to read. Hard gives no help. A standing tackle needs a clear reach. A slide sweeps the extended boot through the ball and nearby players and bends slightly towards the ball. From behind it is nearly always a foul. A well-timed tackle can knock the ball loose. Late slides can cause a fall, a direct free kick or a penalty. Direction, speed and contact order affect discipline. A second yellow or a straight red removes the player for the rest of the match. During free kicks and penalties, hold Shoot, aim, then release.

Keepers track the angle and gather or parry shots automatically. You choose their dive when you face a penalty. Once your keeper has the ball in their hands you take over: walk around the area while your team moves upfield, then **S** throws, **E** rolls it out, **A** kicks and **D** kicks long. Aim with the stick or arrows. Let it go within eight seconds, or the other side gets a corner. On Easy the keeper clears it for you. When the other side has the ball, tap **E** or **Keeper** for a brief rush or hold it to extend the run. The keeper can take the ball from an approaching dribbler before a shot. A deliberate back-pass gives you control at the keeper's feet. The match uses simplified officiating and allows a draw after two halves. A side reduced to fewer than seven players forfeits. Physics steps are at most 1/90 second. The pitch is 105 by 68 metres. The Broadcast camera shows about 42 metres of its length on a wide screen, Close about 30 and Wide about 50. The visual ball grows by up to 70% in wide shots for legibility, with the physical radius unchanged.

## Challenges

Look for the optional bonus each attempt. Scoring while meeting it earns 75 extra points. The result shows the skills used and progress toward your next tier. Both challenges keep local records and replays leave your totals unchanged.

[Counterattack](http://localhost:4339/?break) gives you five chances to beat two defenders and a keeper. The 14-second clock starts with your first move, pass or shot. Your player has a yellow star. Face a teammate to move the white pass marker. On the pitch map, blue dots are teammates. Use the ring to find the intended receiver when they are outside the camera view.

| Action | Keyboard | Standard gamepad |
| --- | --- | --- |
| Move or aim | Arrows | Left stick or D-pad |
| Sprint | W or either Shift | Right trigger |
| Pass or lob | S or A | Left or top face button |
| Charge and release a shot | D or Space | Bottom face button |
| Bend left or right | Z or C | Shoulder buttons |
| Replay from the result | R | Left face button |
| Continue | Enter or Space | Bottom face button |
| Pause and settings | P or Escape | Start |

Hold shoot and steer the crosshair. Release when the white needle enters the green band for a star strike. Try aiming inside the far post. Use the same stick to sprint in Counterattack. The **Bend** button selects the shot curve. Replays keep up to five seconds of the actual attack in memory, then play it from the side at 0.55×. They never add another goal.

[Free kicks](http://localhost:4339/?kick) starts with five set pieces. Drag to aim or use the arrows. The arrow shows the launch direction, and the dots show the predicted flight at ideal power. The star is worth 150 extra points. Open **Change game** in the pause menu to choose **Sudden death** or **Duel**. In a duel, alternate kicks on the same device. Both players get the same five positions. Free-kick replays run at 0.4×.

The challenges use a 240 Hz shot simulation with drag, curve, rebounds and a deforming net. Passes follow an assisted path and goalkeeper saves use a timed reach envelope. The visual ball is enlarged by up to 23% at long camera distances for readability. The collision radius stays fixed. Graphics start on Auto. Pause to change this or see the controls. Sound, quality and free-kick personal bests are local to the browser.

## Deployment

A push to `main` runs the tests and publishes the production assets to GitHub Pages. The workflow uses Node 24 and serves `dist/`. Run `npm run build -- --base=./` for an equivalent local build. See the [mobile and desktop build notes](ANDROID.md) for packaged builds.

## Attribution

[Match data provided by StatsBomb](https://github.com/hudl/open-data). This is an unofficial, non-commercial project. See [CREDITS.md](CREDITS.md) for assets and permissions.

<img src="public/statsbomb.png" width="200" alt="StatsBomb">
