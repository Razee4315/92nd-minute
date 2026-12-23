# Light and textures made on Colab

Baked light, pitch surfaces, weather skies, reflections, winter scenery and more night spectators for Skardu and City stadium. The heavy work runs in [looks.ipynb](looks.ipynb) on a Colab GPU. 

The pictures below are the real game with small test files and a rough light bake made on a laptop, so the Colab results should be cleaner. Rows are sunny, rain and snow. [Snow at City stadium](review/night-snow-far.mp4) and [snow in Skardu](review/skardu-snow-broadcast.mp4) show the motion.

![Skardu](review/skardu.jpg)
![City stadium](review/night.jpg)
![Lightning](review/lightning.jpg)

## What was weak, most visible gain first

| # | What you see today | What replaces it | Phone | Extra work per pixel |
| --- | --- | --- | --- | --- |
| 1 | The pitch fills most of every frame. Grass is flat, bright plastic green. Skardu's soil is blurred, with camouflage patches. | Turf modelled blade by blade, scanned soil with its relief painted in, new wear map | 1.1 MB | Grass: one texture read. Dry soil: none |
| 2 | Buildings and stands look like cardboard. Nothing is darker under a crowd, a roof or a tree. | One baked light map per ground, valid in every weather | 1.2 MB | One read on scenery |
| 3 | Rain and snow would play under a summer sky. | Real skies with the sun where the game has it, plus matching light colours | 0.2 MB | One read on the sky, replacing one |
| 4 | Snow would fall in front of summer mountains and green trees. | The same mountains, town and trees in winter, snow on roofs and steps | 0.7 MB | None |
| 5 | Players, ball and posts reflect nothing. | A small reflection picture per weather | 0.02 MB | Players, ball and posts only |
| 6 | Three in four club-coloured fans at night share six faces. | Up to 16 more people | 0.2 MB | None |
| 7 | Cloth and skin are smooth in close-ups. | Mesh and pore relief, computers only | 0 | Two reads, close-ups only |

New wall textures were tried and dropped. The stone and brick in the game are as good or better.

## Run it

**In Colab:** open `looks.ipynb`, pick an A100 runtime and choose **Run all**. Set `SMOKE = True` in the first cell for a quick pass over every stage. Allowing Google Drive is optional and you must approve it yourself. With it, finished work is kept in `92nd-minute-gpu/looks` and a new session carries on from there. No token, account or model agreement is needed.

**From a terminal in Colab:** upload `bundle/looks-3.zip`, unzip it in `/content`, then run `bash looks/SETUP.sh` and `bash looks/run.sh smoke`. The full stages are `light`, `surfaces`, `sky`, `paint` and `finish`.

**On this computer:**

| Command | What it does |
| --- | --- |
| `node tools/gpu/looks/export.mjs <folder>` | Takes the geometry out of the running game and lays out the light map. Checks that phone and desktop build the same walls. |
| `python tools/gpu/looks/bundle.py <export> <out>` | Packs scripts and geometry for upload |
| `python tools/gpu/looks/make-notebook.py <bundle zip>` | Rebuilds the notebook around a bundle |
| `python tools/gpu/looks/convert.py <results> <out>` | Makes the phone and HD files and `sizes.json` |
| `node tools/gpu/looks/preview.mjs <converted> <out> [phone\|hd] [ground:weather]` | Photographs the new art in the live game and times a frame |
| `node tools/gpu/looks/live.mjs <out> <ground:weather> [camera] [phone]` | Frames of a running match |
| `node tools/gpu/looks/shots.mjs <out>` | Photographs the game as it is |
| `node tools/gpu/looks/bake-cpu.mjs <export> <ground> <out.npy>` | A rough bake without Blender, for testing |

**When scenery geometry changes,** export and bake that ground again. `uv-<ground>.bin` carries a fingerprint of the geometry, and the game refuses a light map that no longer fits.

## Sizes

The converter picks the best quality that stays under each limit. These are the limits. `sizes.json` lists the exact bytes after each run.

| Files | Phone | HD |
| --- | --- | --- |
| Grass, soil, dry grass | 1024, 1024, 768 px · 980 KB | 2048 px · 5.8 MB |
| Wear and weather maps | 768 and 512 px wide · 100 KB | 2048 px wide · 710 KB |
| Snow, trodden snow | 512 px · 170 KB | 2048 px · 2.2 MB |
| Light, both grounds | 1024 px · 0.8 MB | 4096 px · 6.4 MB |
| Skies, three | 2048 x 512 · 240 KB | 4096 x 1024 · 1.5 MB |
| Reflections, four | 256 x 128 · 60 KB | same |
| Winter mountains, winter trees, night fans | 1024 px wide · 770 KB | 2048 px wide · 2.6 MB |
| Relief for grass, soil, snow, cloth, skin | none | 5.7 MB |
| **Most it can be** | **3.2 MB** | **24.9 MB** |

About 1.9 MB of files in `public/` can go once these are in use: `grass`, `world/earth`, `world/drygrass`, `world/worn` and `world/clouds`, with their `-m` versions. Load one ground and one weather at a time: that is roughly 30 MB of graphics memory on a phone.

**Frame time** on this laptop at 1600 x 900, High detail, other work running: 10 to 12 ms today, 11 to 13 ms dry and 13 to 15 ms in rain or snow. An ordinary Android phone still has to be measured.

## How the game uses it

Put the output of `convert.py` in `public/looks/phone` and `public/looks/hd`, with a copy of each `uv-<ground>.bin` in both. To try art first, leave `public/` alone and start any Vite command with `LOOKS_ART=<folder with phone and hd>`.

`tools/looks-plugin.mjs` tells the game at build time which files exist. A missing file means today's shader is compiled instead, so nothing is requested that is not there and offline play keeps working. Android builds drop the `hd` folder. Computers with a screen of 1280 pixels or more use HD; phones and touch devices never ask for it.

| Files | Read by |
| --- | --- |
| `light/`, `uv-*.bin` | `src/skarduKit.ts`, `bakeLight()`. Skardu's end fence keeps the light of its corners. |
| `pitch/` | `src/stage.ts`, `src/skarduPitch.ts`, `src/weatherPitch.ts` |
| `sky/`, `world/range-snow` | `src/karakoram.ts`, `hangSky()` |
| `world/cutouts-snow` | `src/skarduTrees.ts`, `dressTrees()` |
| `world/fans-more` | `src/nightStadium.ts`, `fansPage()` |
| `env/` | `src/ground.ts`, `reflect()`, computers only |
| `detail/` | `src/playerShaders.ts`, High only |

Three things to know:

- Light maps and relief are three grey pictures stacked in one file, because WebP blurs colour. `planes()` in `src/looks.ts` unpacks them on the graphics card.
- Stored light is the square root of light divided by a range. The ranges are in `light.json` and `sky.json`.
- Add `?debug` to the address while changing shaders. Without it, a shader that fails to compile just makes its mesh vanish.

## Sources and licences

| Source | Used for | Licence | Checked at |
| --- | --- | --- | --- |
| Poly Haven: `stadium_limestone_gravel_floor`, `baseball_playground`, `snow_02`, `snow_floor` | Soil and snow | CC0 1.0 | https://polyhaven.com/license |
| Poly Haven: `kloofendal_48d_partly_cloudy_puresky`, `overcast_soil_puresky`, `snow_field_2_puresky` | Skies | CC0 1.0 | https://polyhaven.com/license |
| FLUX.2 [klein] 4B, revision `e7b7dc27` | Winter scenery, night fans | Apache 2.0, not gated | https://huggingface.co/black-forest-labs/FLUX.2-klein-4B/blob/main/LICENSE.md |
| Blender 4.5.18 | Baking and turf. A tool, not shipped. | GPL | https://www.blender.org/about/license/ |
| Art already in this repository | Starting point for winter scenery, fans and wear map | See CREDITS.md | |

FLUX.2 [klein] **9B** and [dev] were ruled out: their licences are non-commercial. Every download is pinned by checksum or revision. The spectators are invented, and prompts ask for no logos or text. Look at every face on the contact sheet before shipping. Add the rows above to `CREDITS.md` when the files go in.
