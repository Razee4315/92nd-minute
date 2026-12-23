# Motion pack two

157 clips for what the game still poses by code: shooting before and after the ball, turns, starts and stops, sideways and backward footwork, dribbling, half-time, substitutions, and more goalkeeping. Made on the GPU with the environment of [pack one](../motion/README.md), without prompts, tokens or Drive.

## Run it on Colab

An A100 runtime that has run pack one is ready. Upload `motion2-pipeline.zip` to `/content`, then:

```
unzip -oq /content/motion2-pipeline.zip -d /content/motion2-code
bash /content/motion2-code/start.sh smoke
bash /content/motion2-code/start.sh full
```

On a fresh runtime the script first prepares pack one's environment (3 to 6 minutes). Everything goes to `/content/motion2-out`, which is lost with the runtime, so copy it out.

The full run works through five waves. Each ends with an export of everything finished so far, so `football-motion-2.bin` can be used while the next wave is running. After a disconnect of the notebook, or an error, give the same command again: finished parts are skipped.

| Wave | Clips | What is in it | Estimate |
|---|---|---|---|
| `shots` | 22 | run-ups, five kinds of shot, penalties and free kicks, what he does after a goal, save, post or miss | 40 min |
| `footwork` | 50 | turns, starts, stops, side-steps, backpedal, dribbling, looking round, idles, keeper's feet | 95 min |
| `breaks` | 28 | half-time, full-time, coming back out, substitutions | 45 min |
| `keeper` | 22 | dives, tips, punches, smother, second save, penalty routine | 45 min |
| `rest` | 35 | passes, volleys, headers, shielding, celebrations, referee | 45 min |

That is about 4.5 hours, or 43 compute units at 9.6 an hour. **These are estimates**; only pack one's smoke test has been timed. The run prints its real speed after each wave. Useful variations:

```
bash /content/motion2-code/start.sh full --wave shots breaks        only these waves
bash /content/motion2-code/start.sh full --set minutes_free=120     more candidates
bash /content/motion2-code/start.sh full --stage final export         choose and export again
```

`minutes_free`, `minutes_evolve` (used twice) and `minutes_physics` are totals over all waves and set most of the length of the run.

## How a clip is made

1. **capture** searches 136 Carnegie Mellon takes. Among them are basketball defence drills, which are real side-steps and backpedals, and running turns, starts and stops.
2. **free** makes candidates with Kimodo from hand-made key poses. Turns and shots also get a path, and the exact poses of the game's own stride at both ends.
3. **polish** refines every kept take by gradient descent on the GPU: planted feet stay put, nothing sinks or hovers, the body falls like a body, the hand or boot meets the ball.
4. **evolve**, twice, makes new candidates from moments of the best polished takes instead of the stiff hand-made poses, then polishes them.
5. **physics** simulates dives, falls and jumps as in pack one.
6. **final** refines the best 16 for longer and keeps up to three that differ.

At steps 3, 5 and 6 a changed take is kept only when it scores better than the one it came from.

About using the card: batches are sized to fill it (around 1,850 takes at once on 40 GB), the processors judge one batch while the GPU makes the next, and films are drawn beside the next wave.

### Loops and chained clips

- A **loop** is one cycle with the hips on the spot. The best closing cycle is cut from a take of two to four cycles and the seam is shut, so speed is constant by construction. Phase 0 is the middle of the left foot's contact, as in the strides already shipped.
- A **chained** clip begins or ends on the exact pose, speed and heading of a stride in `motion.bin`. `enter` and `leave` name the stride, its phase, speed in metres a second and heading in degrees (90 is his left). Steer the stride to `enter.phase` before the clip starts, and set it to `leave.phase` after.
- `drop_turn` is the exception: he starts out running backwards, which has no shipped stride, so its `enter` says `exact: false`.

### Scoring

Pack one's score, plus: the gap at a loop's seam, rhythm of left and right foot, speed, distance from the stride at chained ends, distance from the path, drift of planted feet, and balance. Lower is better. Every part is in `scores-<wave>.json`; look at `preview/<clip>.jpg` and `.mp4` before shipping anything. The score cannot see whether a movement looks like football.

## Bring it into the game

```
node tools/gpu/motion2/import.mjs football-motion-2.bin new-motion.bin --base with-pack-one.bin --phone
npx tsx tools/gpu/motion2/verify.mjs football-motion-2.bin
```

It reads the same file layout as pack one's importer and never writes to the shipped file. `--groups shot,after` brings in part of the pack; `--pick`, `--only`, `--skip` and `--failed` work as before. Groups are `shot`, `after`, `move`, `idle`, `keeper`, `ball`, `break`, `subs`, `moment` and `referee`.

New fields for loops: `toward` is the direction of travel in degrees from the way he faces, `feet` holds each foot's contact window, `marks.touch` is the phase of a dribbling touch. Sided clips are made for the player's left. Shots and passes are right-footed and are mirrored for a left-footer, like the kicks already shipped.

Sizes, from the clip lengths:

| Set | Pack two | With today's file and pack one (about 730 kB) |
|---|---|---|
| Phone: one take of every clip (`--phone`) | 1.5 MB | 2.2 MB |
| HD: up to three takes | 2.5 MB | 3.3 MB |

Both fit the 4 MB budget; `--groups` or `--skip` trims further. Clips are decoded to 32-bit floats, so they take twice as much memory as space on disk.

## What the game shows today, by how often a player sees it

| | Seen | Today | New clips |
|---|---|---|---|
| 1 | Always, 20 players | Sideways and backward running are forward strides with turned or reversed feet (`gait.ts`, `gear` and `slant`) | `side_slow`, `side_fast`, `side_run`, `jockey`, `jockey_set`, `back_walk`, `back_jog` |
| 2 | Always | Turns, starts and stops are a lean and a turning body over the same stride | 16 `turn_*`, `start_*`, `stop_*`, `drop_turn`, `face_*` |
| 3 | Always near the ball | Dribbling is a stride with one boot pulled to the ball | 5 `drib_*` |
| 4 | Every attack | The keeper is a calm standing pose with gloves on a sine wave | `gk_set`, `gk_bounce`, `gk_split`, `gk_shuffle`, `gk_shuffle_fast`, `gk_back`, `gk_advance` |
| 5 | Every lull | Two idles and one ready pose for 22 players; heads turn by code | `idle_*`, `*_scan`, `*_tired`, `walk_hips` |
| 6 | Every shot | Six captured swings, with run-up, follow-through and recovery from the plain stride | 14 `shot`, 8 `after` |
| 7 | Most minutes | Shielding, one-touch passes, thigh control, volleys and shoulder duels are coded arms and legs | `shield_*`, `run_shoulder`, `pass_*`, `volley`, `trap_thigh`, `touch_away` |
| 8 | A few times a match | Pack one's dives share three heights and one length | `gk_collapse`, `gk_far_*`, `gk_tip_*`, `gk_top_corner`, `gk_smother`, `gk_second_save` and others |
| 9 | Half-time, full-time, substitutions | Clapping, waving and hands on hips laid over a walk | 21 `break`, 7 `subs` |
| 10 | Goals, cards, walkout | Coded arms over a standing body | `knee_slide`, `hug_*`, `group_jump`, `ref_*`, `plead`, `walkout`, `handshake` |

## Licences

Nothing new: Kimodo-SOMA-RP-v1.2, Kimodo's code, MuJoCo and the Carnegie Mellon captures, as listed in [pack one](../motion/README.md#licences). The note that comes with those captures says they are "free for use in research and commercial projects worldwide". Entry and exit poses come from the strides already in the game (Rocketbox, MIT, and Carnegie Mellon). No Llama and no research-only data.

## Not proven yet

- The pipeline has not run on a GPU. Here it ran from candidates to import on a few clips, with a stand-in for Kimodo; the physics stage could not be tried.
- Whether Kimodo makes good football shots, crossover steps or tight sprint turns from poses alone. The captures are the fallback for footwork.
- Two-man scenes (hugs, handshakes, shirt swap, huddle) are made one man at a time. The game has to place the partners, and hands may need a small correction. Bottles, gloves and shirts are not in the clips.
- The game does not play any of these yet.

## Change it

Key poses, paths and aims are in `pipeline/clips.py`. Run `python tools/gpu/motion2/make_bundle.py` after a change. Run `node tools/gpu/motion2/export-gait.mjs` first if the strides in `public/players/motion.bin` change, because chained clips end on them.
