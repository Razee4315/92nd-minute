# New football motion from the GPU

Makes the clips the game still computes by code: keeper saves, tackles, ball control and reactions. Candidates come from real captures and from NVIDIA Kimodo, are cleaned up by physics, judged, and exported as one small file. A Node script puts that file on the game's rig and joins it to `motion.bin`.

## Run it on Colab

Use an A100 runtime. L4 works; T4 is slow. One of these:

- **Notebook.** Open `football_motion.ipynb`, choose Run all. `SMOKE = True` tries every stage on four clips; set it to `False` for the real run.
- **Zip.** Upload `motion-pipeline.zip` to `/content`, then:

```
unzip -oq /content/motion-pipeline.zip -d /content/motion-code
bash /content/motion-code/start.sh smoke
bash /content/motion-code/start.sh full
```

Work is saved in `MyDrive/92nd-minute-gpu/motion`, and finished parts are skipped when run again. Drive must be mounted first. Without Drive, add `--out /content/motion-out` to each command; that folder is lost with the runtime, so copy the results out.

Single stages: `start.sh full physics final export --out ...`. Settings go last: `--set minutes_free=90 physics_samples=1024`.

| Stage | What it does | Smoke test, measured on an A100 | Full run, estimated |
|---|---|---|---|
| setup | pinned packages, public weights, captures | under 1 min | done once per runtime |
| `capture` | searches 34 Carnegie Mellon takes | 8 s | 3 to 8 min |
| `free` | Kimodo from hand-made key poses, no text | 59 s | 45 min, set by `minutes_free` |
| `shortlist` | best 12 per clip, all different | 1 s | 1 min |
| `physics` | simulates the shortlist in MuJoCo Warp | not measured yet | 15 to 40 min |
| `final`, `export` | judges again, draws sheets and films, writes the file | 6 s | 5 to 10 min |
| `text-encode`, `text` | optional takes from prompts | not run yet | 45 min, set by `minutes_text` |

Look at `preview/<clip>.jpg` and `.mp4`; the numbers are in `scores.json`. Lower scores are better. The export holds up to three takes per clip.

### What only you can do

- Allow Colab to use your Google Drive.
- For the optional prompt stages only: accept Meta's terms for `meta-llama/Meta-Llama-3-8B-Instruct` on Hugging Face, wait for approval, and keep a read token in Colab Secrets as `HF_TOKEN`. It is read from there, used for one download, and never printed or saved. The encoded prompts are kept, so the token is needed once.

## Bring it into the game

```
npx tsx tools/gpu/motion/verify.mjs football-motion.bin
node tools/gpu/motion/import.mjs football-motion.bin new-motion.bin --pick save_low=2
```

The importer never writes to `public/players/motion.bin`. Old rows are copied untouched. Takes marked as failed are left out unless `--failed` is given or the take is picked by name.

New entries work like the kicks: 30 frames a second, `contact` is a frame number, hips are over the origin at the contact, and `trail` holds the path of the body. `event` says what the contact is. Clips with `sided` are made for the player's left; play the right side with `samplePose(..., true)`. A second take is named `<clip>_b` and carries `of: "<clip>"`.

Look at a new file in the real match before shipping it, and run the tests on it:

```
npx vite --port 4339
node tools/gpu/motion/ingame.mjs new-motion.bin .capture/motion save,tackle,slide,header,catch,fall,throw
MOTION_BIN=new-motion.bin node --import tsx captured-test.ts
MOTION_BIN=new-motion.bin node --import tsx motion-test.ts
```

`src/captured.ts` and `src/liveMotion.ts` play the clips. A clip that is missing falls back to the coded pose.

Size: `motion.bin` is 329 kB today. A test export with all 31 clips made it 727 kB.

## Clips

Times are seconds from the start of the clip. The real contact can move a little; the file has the exact frame.

| Clip | Length | Contact aimed for | Sided | Takes shipped | Captures searched |
|---|---|---|---|---|---|
| `save_low` | 2.1 | 0.62 contact | yes | 2 | none |
| `save_mid` | 2.3 | 0.70 contact | yes | 2 | 127_23, 127_24, 128_10, 128_11 |
| `save_high` | 2.6 | 0.76 contact | yes | 2 | none |
| `catch_chest` | 1.7 | 0.60 contact | no | 1 | 143_20, 33_01, 34_01 |
| `gather_low` | 2.2 | 0.72 contact | no | 1 | none |
| `catch_high` | 1.9 | 0.72 contact | no | 1 | 13_10, 13_12, 14_07, 14_08 |
| `parry` | 1.5 | 0.50 contact | yes | 1 | none |
| `save_rise` | 2.0 | 1.45 upright | yes | 1 | 140_03, 140_04, 111_06, 111_07, 111_08, 77_16, 77_17 |
| `throw_over` | 1.9 | 0.95 release | no | 1 | 143_20, 143_22, 33_01, 34_01, 111_33, 113_24 |
| `throw_under` | 1.8 | 0.85 release | no | 1 | none |
| `punt` | 2.0 | 0.95 kick | no | 1 | none |
| `tackle_stand` | 1.4 | 0.48 contact | no | 1 | none |
| `tackle_slide` | 1.7 | 0.72 contact | no | 2 | none |
| `tackle_rise` | 1.6 | 1.15 upright | no | 1 | 111_06, 111_07, 111_08, 140_08, 140_09, 77_18 |
| `stumble` | 1.8 | 0.35 hit | no | 1 | 22_12, 104_13, 91_59, 105_59 |
| `fall` | 2.0 | 0.80 land | no | 1 | 90_16, 90_18, 85_15, 88_04 |
| `trap` | 1.3 | 0.45 contact | no | 1 | none |
| `chest_control` | 1.4 | 0.45 contact | no | 1 | none |
| `dribble_touch` | 1.2 | 0.50 contact | no | 1 | none |
| `cut` | 1.4 | 0.58 contact | yes | 1 | none |
| `shield` | 2.0 | 0.60 brace | no | 1 | none |
| `header_stand` | 1.3 | 0.50 contact | no | 1 | none |
| `header_jump` | 1.8 | 0.72 contact | no | 1 | 13_10, 49_02, 49_03 |
| `throw_in` | 1.8 | 0.85 release | no | 1 | 143_22, 33_01 |
| `goal_run` | 2.4 | 1.00 beat | no | 1 | none |
| `goal_jump` | 1.9 | 0.75 beat | no | 1 | 49_02 |
| `goal_fists` | 2.2 | 0.90 beat | no | 1 | none |
| `miss_hands` | 2.4 | 0.80 beat | no | 1 | none |
| `miss_knees` | 2.6 | 1.10 beat | no | 1 | none |
| `card_protest` | 2.6 | 0.90 beat | no | 1 | none |
| `injury` | 3.0 | 1.40 beat | no | 1 | none |

## Licences

Checked in the repositories and licence files in December 2026.

| Used | Licence | Notes |
|---|---|---|
| [Kimodo-SOMA-RP-v1.2](https://huggingface.co/nvidia/Kimodo-SOMA-RP-v1.2) weights | [NVIDIA Open Model License](https://www.nvidia.com/en-us/agreements/enterprise-software/nvidia-open-model-license/) | Commercial use, worldwide, NVIDIA claims no rights in outputs. The model card lists game animation |
| [Kimodo](https://github.com/nv-tlabs/kimodo) code and SOMA skeleton | Apache-2.0 | `pipeline/neutral.json` holds its joint positions |
| [CMU motion capture](http://mocap.cs.cmu.edu), BVH files from [una-dinosauria/cmu-mocap](https://github.com/una-dinosauria/cmu-mocap) | Free to use, also in products; raw data may not be resold | Already credited in the game. Keep the credit |
| [MuJoCo](https://github.com/google-deepmind/mujoco), [MuJoCo Warp](https://github.com/google-deepmind/mujoco_warp), [Warp](https://github.com/NVIDIA/warp) | Apache-2.0 | Tools only, nothing ships |
| [LLM2Vec adapters](https://huggingface.co/McGill-NLP/LLM2Vec-Meta-Llama-3-8B-Instruct-mntp) (optional) | MIT | Need Meta's Llama 3 |
| [Llama 3 8B Instruct](https://huggingface.co/meta-llama/Meta-Llama-3-8B-Instruct) (optional) | Meta Llama 3 Community License, gated | Only turns prompts into numbers; nothing of it ships |

| Not used | Why |
|---|---|
| [HY-Motion 1.0](https://github.com/Tencent-Hunyuan/HY-Motion-1.0/blob/master/License.txt) | Outputs may not be used or distributed in the EU, UK or South Korea |
| [Kimodo-SMPLX-RP-v1](https://huggingface.co/nvidia/Kimodo-SMPLX-RP-v1) | NVIDIA's internal research licence |
| [BONES-SEED](https://bones.studio/info/seed-license) | Gated, limited by revenue, and the data may not be recoverable from the product |
| [Soccer-X / SMGDiff](https://github.com/Young2647/Soccer-X-Dataset), [Humanoid Goalkeeper](https://github.com/Sage-PhysicalAI/Humanoid-Goalkeeper) | CC BY-NC-SA |
| [PhysicsFC](https://github.com/dongdong2222/PhysicsFC) | Trained on a paid Unity Asset Store pack that is not included |
| [ARDY](https://github.com/nv-tlabs/ardy) | Needs the same gated Llama encoder |
| [MotionBricks](https://github.com/NVlabs/motionbricks) | Allowed and needs no text; the next thing to try if pose-driven takes fall short |

When clips ship, add to `CREDITS.md`: "Some player animations were generated with NVIDIA Kimodo-SOMA-RP-v1.2 and refined with MuJoCo."

## Change it

Edit `pipeline/` or `SETUP.sh`, then run `python tools/gpu/motion/make_notebook.py` to rebuild the notebook and the zip. Key poses, prompts and contact times are in `pipeline/clips.py`. `python pipeline/synthetic.py test.bin` makes an export without a GPU, for testing the importer.
