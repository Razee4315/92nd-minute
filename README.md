# 92nd Minute

A local Three.js interpretation of the 23 April 2017 counterattack in Madrid. The supplied event file anchors the animation. Generic athletes represent the players. No match video is used.

## Run

Use Node 24 and npm. Run `npm ci` once and `npm run dev` to serve the viewer at [localhost:4339](http://localhost:4339). With the server running, use `node verify.mjs` for a Chrome playback and controls check. Use `npm test` for the physics checks and `npm run build` for type checking and production bundling.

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

## Attribution

[Data: StatsBomb](https://github.com/statsbomb/open-data). StatsBomb's terms ask for their logo when publishing. This local unofficial recreation does not include that logo. Review the terms before any publication. See [CREDITS.md](CREDITS.md) for assets and permissions.
