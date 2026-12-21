# 92nd Minute

[Play 92nd Minute](https://razee4315.github.io/92nd-minute/) · [Free kicks](https://razee4315.github.io/92nd-minute/?kick) · [Counterattack](https://razee4315.github.io/92nd-minute/?break) · [Watch the film](https://razee4315.github.io/92nd-minute/?film)

A local Three.js football game with 11v11 exhibitions, a five-match Valley league, three-on-two attacks and three free-kick modes. The original film reconstructs the 23 April 2017 counterattack in Madrid from the supplied event file. The game varies faces, hair and kit details across the squad and keeps each player's look consistent through replays. The film retains its fixed cast. No match video is used.

**Android** · Get the test APK from [GitHub Actions](https://github.com/Razee4315/92nd-minute/actions?query=branch%3Aandroid%2Fmatch-night) or read [how the Tauri build works](ANDROID.md). The runner handles the Android SDK, signing and verification.

**Windows** · Run `npm run windows` on Windows with Rust and the Visual Studio C++ build tools. The installers land in `src-tauri/target/release/bundle`. They are not code-signed, so SmartScreen may ask before the first run.

## Run

For the web game, use Node 24 and npm. Run `npm ci` once and `npm run dev` to serve it at [localhost:4339](http://localhost:4339).

| Command | What it checks |
| --- | --- |
| `npm test` | Physics, tactics, player motion, camera tracking, replay interpolation, league results, challenges and graphics pacing |
| `npm run build` | Type checking and production bundling |
| `npm run test:browser` | League, match, ceremony, skinned poses, challenges and film in installed Chrome. The command starts and closes its own Vite fixture. |
| `npm run test:browser -- frames` | Optional Chrome frame timing at each detail level. Set `GRAPHICS_TIERS=-1` to exercise Auto and `MATCH_GROUND=skardu` to measure the soil venue. |
| `npm run test:endurance -- --minutes=90 --seed=94` | AI against AI through both halves without clock jumps. Add `--realtime` to include real timer jitter and pauses for restarts. |

## Play the Valley league

Pick a club and face all five rivals once, with two or three games at home. Choose the lineup before each kickoff. Wins earn three points and draws earn one. Goal difference and goals scored break ties. Clubs still level share a position.

Finishing a match saves the table on this device. Leaving mid-match keeps the fixture open. Start a new season to try another club or difficulty. A gold star marks each club you've led to the title and the club selector shows your hardest title win. If storage is blocked, progress lasts for the current session.

## Play a match

Select **Play match** for a single-player exhibition. Choose two of six clubs (Skardu, Shigar, Khaplu, Hunza, Olding and Sundus), select Home or Away, then set the match length and difficulty. The next screen lets you pick a formation and swap starters before kickoff. Home kicks off and attacks right in the first half. Teams swap ends and Away kicks off at half-time. Starting the match opens a skippable walkout, club anthem and formation graphic. Reduced-motion mode goes straight to kick-off. The match clock scales the chosen length to 90 minutes and stops for restarts and celebrations. The 90-minute option uses real-time halves and a more patient opponent that looks for clear shooting lanes.

Choose a **Ground** alongside match length and difficulty. City stadium is played on grass under floodlights. Skardu, the default, is an interpretation of the valley's terraces and mountain skyline with a chalked soil pitch. Balls roll farther and bounce higher there. Valley Park shares the mountain setting with grass and warmer light. Exhibitions remember your choice. In the Valley league, Skardu play their home games on the Skardu ground, Olding host at the City stadium and the other clubs host at Valley Park.

The Skardu scenery is original 3D geometry inspired by [this photograph of the Skardu sports ground](https://www.geo.tv/latest/314540-skardu-becomes-worlds-highest-baseball-field). The game bundles no photos of the venue.

Each of the six clubs has 11 starters and five substitutes. The players are invented, with names common around Skardu. Open **Manage team** and select an outfield player to see their full name and remaining stamina. The surname on their shirt matches the lineup and the in-game marker.

Start with **S** or tap **Pass** at kick-off. During play, tap for a nearby teammate or hold for more power. Adjust the arrow until you release. The white ring suggests a receiver and turns amber for offside. Pressure, sprinting and rushed first touches can send the ball wide. A defender can intercept it or take a heavy touch away from you. The mini-map shows both teams during open play.

In open play, you can run in one direction and pass in another. Hold **Pass** or **Lob**, slide your thumb from the button in the direction you want, then release. With a keyboard, hold **S** or **A** and turn the arrow with **J** or **L**. This bypasses receiver assistance. A rushed strike under pressure can still drift.

### Aim a restart

Corners, free kicks, goal kicks, throw-ins and penalties have a flight guide. Choose where the ball should go and the kick is worked out to reach it. The dashed line shows the expected path. The mark shows where the ball comes down, or where it crosses the goal line, and turns red when it would miss the goal. Throws and goal kicks start aimed at a teammate and follow them until you steer. Reduced motion keeps the main camera.

| Adjustment | Keyboard | Touch or mouse | Controller |
| --- | --- | --- | --- |
| Move the target | Arrow keys | Tap the spot, drag the pitch or steer the stick | Left stick or D-pad |
| Bend the ball | J / L | Slide sideways off Shoot | LB / RB |
| Hit it harder or softer | + / − | Hold the button for harder | Hold the button for harder |
| Exact height and speed (optional) | None | Height and Speed sliders | None |

On the pitch, up and down move the target further away or closer. In front of goal, they raise or lower it. Release the stick to keep your aim. Tap **S** for a short ball along the ground, **A** for a lob or **D** to shoot. On corners, throws and goal kicks, **D** takes the long option. Holding the button hits the ball harder and flatter at the same target. Once you set the height or speed with a slider or + / −, the kick uses exactly those values until you move the target closer or further away.

| Action | Keyboard | Standard gamepad |
| --- | --- | --- |
| Move and aim | Arrow keys | Left stick or D-pad |
| Sprint | W or left Shift | Right trigger |
| Pass or switch defender | S | Left face button |
| Lob or slide | A | Top face button |
| Through ball or press | E | Right face button |
| Shoot or standing tackle | D or Space | Bottom face button |
| Finesse, driven or chip shot | Hold Q, C or Z while shooting | LB for finesse, RB for driven |
| Camera | V | Camera button on screen |
| Pause and settings | P or Escape | Start |
| Replay the last goal | R | Last goal on the results screen |
| Skip highlight | Enter or Space | Bottom face button |

Hold shoot, aim with up or down and release in the green zone for a glowing Star Strike. On a touchscreen, drag off **Shoot** to place the ball in the goal. The crosshair opens when a rushed or off-balance shot is likely to miss. You can start charging as a pass comes in, or queue a first-time pass or shot in the last 0.45 seconds before receiving it. The ball can hit the frame, be blocked or saved, and rebound into play. Scores trigger a run and a skippable alternate-angle replay. Corner decisions replay the build-up before returning to the corner flag. The results screen includes possession, shots, passes, saves, corners, fouls, cards and offsides.

Release Sprint before cutting inside for a tighter touch. Point into space as a pass arrives to carry the ball straight into your run. From the wing, lob into the box and queue a shot as the ball approaches your striker to go for a header.

Open **Manage team** from pause or half-time to switch formation or replace up to five outfield players. Select a player on the pitch diagram, choose a substitute and press **Replace**. The bars show stamina. Changes queued during play take effect at the next stoppage and can be cancelled before then. At a restart or half-time, a substitution is immediate. Replays keep the lineup from the original goal.

Pause during play and select **Replay last play** to inspect a move. Freeze the replay, drag the timeline or change the speed. Skipping returns to pause. The **Movement stick** option swaps the stick and action buttons for right-thumb movement. Auto graphics lowers detail after sustained slow frames. Pick a fixed level to keep the same detail throughout.

On touchscreens, drag the left stick and use the buttons on the right. They switch to defensive actions when the opponent has possession. Use **Throw** for a short throw-in or **Long** to reach a more distant teammate. At a corner, hold **Cross** or tap **Pass** for the player coming short. Choose **Controls → Graphics → Performance** before kick-off or pause during play to change it. The game mixes [recorded stadium sound and effects](public/audio/CREDITS.txt) with local audio cues. The [music](public/music/CREDITS.txt) was composed for the game. Pause to turn the commentary off, change its volume or show it as captions.

Keep your body between a defender and the ball to shield it. A standing tackle needs a clear reach. A slide sweeps the extended boot through the ball and nearby players and bends slightly towards the ball. From behind it is nearly always a foul. A well-timed tackle can knock the ball loose. Late slides can cause a fall, a direct free kick or a penalty. Direction, speed and contact order affect discipline. A second yellow or a straight red removes the player for the rest of the match. During free kicks and penalties, hold Shoot, aim, then release.

Keepers track the angle, gather or parry shots and distribute automatically. A deliberate back-pass gives you control at the keeper's feet. The match uses simplified officiating and allows a draw after two halves. A side reduced to fewer than seven players forfeits. Physics steps are at most 1/90 second. The visual ball grows up to 46% in wide shots for legibility, with the physical radius unchanged.

## Challenges

Look for the optional bonus each attempt. Scoring while meeting it earns 75 extra points. The result shows the skills used and progress toward your next tier. Both challenges keep local records and replays leave your totals unchanged.

[Counterattack](http://localhost:4339/?break) gives you five chances to beat two defenders and a keeper. The 14-second clock starts with your first move, pass or shot. Your player has a yellow triangle. Face a teammate to move the white pass marker. On the pitch map, blue dots are teammates. Use the ring to find the intended receiver when they are outside the camera view.

| Action | Keyboard | Standard gamepad |
| --- | --- | --- |
| Move or aim | Arrows | Left stick or D-pad |
| Sprint | W or left Shift | Right trigger |
| Pass or lob | S or A | Left or top face button |
| Charge and release a shot | D or Space | Bottom face button |
| Bend left or right | Z or C | Shoulder buttons |
| Replay from the result | R | Left face button |
| Continue | Enter or Space | Bottom face button |
| Pause and settings | P or Escape | Start |

Hold shoot and steer the crosshair. Release when the white needle enters the green band for a star strike. Try aiming inside the far post. Touchscreens have a movement pad and action buttons. Replays keep up to five seconds of the actual attack in memory, then play it from the side at 0.55×. They never add another goal.

[Free kicks](http://localhost:4339/?kick) starts with five set pieces. Drag to aim or use the arrows. The arrow shows the launch direction, and the dots show the predicted flight at ideal power. The star is worth 150 extra points. Open **Free kick** at bottom left to choose **Sudden death** or **Duel**. In a duel, alternate kicks on the same device. Both players get the same five positions. Free-kick replays run at 0.4×.

The challenges use a 240 Hz shot simulation with drag, curve, rebounds and a deforming net. Passes follow an assisted path and goalkeeper saves use a timed reach envelope. The visual ball is enlarged by up to 23% at long camera distances for readability. The collision radius stays fixed. Graphics start on Auto. Pause to change this or see the controls. Sound, quality and free-kick personal bests are local to the browser.

## Watch the [original film](http://localhost:4339/?film)

The default Cinematic cut plays once in 26.25 seconds. Select **Slow motion kick** to freeze contact. Drag to orbit around the boot, pinch or scroll to zoom and press Play to replay the strike. Switch to **Real time** for the 15-second version with a half-speed replay. Switching modes preserves match time. The [Real time link](http://localhost:4339/?real) skips the film, as does a system preference for reduced motion. Use Space for play or pause, the arrow keys for quarter-second jumps, Shift and an arrow for one frame, and 1 through 5 for cameras. Drag the timeline to seek. Free view orbits the action with a pointer or touch. Use a wheel or pinch to zoom. Sound starts muted.

For a fixed shot-relative time use [the strike](http://localhost:4339/?t=0) or [the line crossing](http://localhost:4339/?t=0.6669&view=1). View indices start at zero. Fixed-time mode holds the high quality setting. Live playback can reduce resolution, multisampling, shadow count and lens effects on slow devices.

## Timing and reconstruction

- The StatsBomb pitch is scaled to 105 × 68 metres with the attacking goal at X = 105. The centreline across the width is Z = 0. Madrid event coordinates are mirrored on both axes. The shot freeze frame already shares the attacking coordinate system.
- The clip runs from −13.2 to +1.8 seconds relative to the shot. At 60 fps the strike is frame 792, counting from zero. The ball crosses at +0.6669 s, 0.914 m high and 2.975 m left of centre in the attacking direction. The estimate is 80.9 km/h off the boot and 66.8 km/h at the line. Neither speed was measured.
- A 240 Hz integrator models gravity, quadratic air drag, rolling resistance, bounce and a damped net response. Velocity is solved by iterating against the target. Ground spin follows distance over radius. Airborne spin is approximate. The net is a displaced grid.
- The first pass fits exactly. Alba's receipt and delivery tags are 40 ms and 0.976 m apart. One contact at their midpoint fits both within 0.488 m and 21 ms. The cutback receipt and shot share the shot point at 0 s, within 0.4996 m and 41 ms of the receipt. The shot itself matches the recorded start, end and duration.
- Roberto's recorded carry from −12.274 to −12.020 would require about 48 m/s. The route skips that conflicting intermediate foul location. His other main dribble anchors are retained. Four added touches are inferred. Pressure locations describe contests, so the markers are offset to avoid occupying the same space.
- The 12 freeze-frame positions are recorded. Other positions, routes, orientation, heights, faces, dribbling, player movement between tags, the keeper’s dive and the reactions are estimated. There are 11 blue and red players and 10 white-team players, including the keepers.
- Native Microsoft Rocketbox run, transition and breathing clips drive the skinned players. Height and speed affect cadence. Foot locks and two-link inverse kinematics blend into individual touch poses. The left-foot finish uses timed pelvis, chest, arm and ankle curves. The boot vertices determine the contact distance on the compressed ball. The keeper loads the right leg before diving. Post-goal routes integrate a smooth change in velocity from each player's reaction time. The most visible compromises are the joint and hand shapes, occasional foot drift during transitions, repeating spectators and simplified gaze. The stadium is an interpretation. Lens blur, depth shading and motion blur are screen-space approximations.

## Cinematic cut

The eight sequences follow the sprint, crane up for three seconds, track the receivers at shoulder height, meet the cutback at turf level, inspect the strike, chase the ball past defenders, follow the keeper’s reach, turn into the stretching mesh and face the scorer during the celebration. The portrait film has a separate field of view and reframing. The landscape master has 2.39:1 framing inside a 16:9 video.

The film integrates smooth playback-rate curves over screen time and evaluates the same match simulation at the resulting timestamp. The shot is still at match time zero, now 18.8 seconds into the film (frame 1,128, counting from zero). At 0.05× each frame advances the simulation by 1/1,200 second. The interpolated ball travels at the same physical speed as in Real time. All shots use the same panelled ball. The close-up adds turf spray and shows the studs, laces and knit of the boot upper. The ball squash, lifted turf, spray, fabric flex, crowd movement and sound are artistic effects. Cloth and crowd animation are simplified.

## Export

Run `npm run build -- --base=./` and keep the local server on port 4339. From the project root, use the following commands in sequence with the same output folder.

```powershell
node tools/strips.mjs "C:\path\to\review"
node --import tsx film-export.mjs "C:\path\to\review" --all
node tools/phone.mjs "C:\path\to\review"
```

The first command saves six 12-frame pose sheets. The second renders a silent 900-frame real-time master, eight clean stills and two 1,575-frame H.264 films with stereo AAC. Use `--broadcast`, `--stills`, `--landscape` or `--vertical` for partial output. The phone encoder retains the original dimensions and frame rate and checks that each copy is under 25 MB.

The two films share the soundtrack in `public/cinematic.m4a`. It can be regenerated with `node mix.mjs`.

Keep the dev server running. With Chrome and FFmpeg on the machine, run `node capture.mjs "C:\path\to\review"` to save phone and desktop stills and a silent H.264 video. This replaces the named outputs in the chosen directory. Append `--stills` to skip video. The browser renders the clean broadcast canvas at each of 900 timestamps and pipes JPEG frames to FFmpeg. The controls, replay and optional synthesized sound stay in the interactive viewer.

## Deployment

Push to `main` to run the tests and publish the production build to GitHub Pages. The workflow uses Node 24 and serves only the contents of `dist/`. Run `npm run build -- --base=./` for an equivalent local build.

## Attribution

[Match data provided by StatsBomb](https://github.com/hudl/open-data). This is an unofficial, non-commercial project. See [CREDITS.md](CREDITS.md) for assets and permissions.

<img src="public/statsbomb.png" width="200" alt="StatsBomb">
