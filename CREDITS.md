# Sources and permissions

- Match 267569, event coordinates and shot freeze frame in data/goal.json supplied for this project. Shirt numbers checked against the [StatsBomb open data lineup](https://github.com/statsbomb/open-data/blob/master/data/lineups/267569.json). Match data and [attribution logo](https://github.com/hudl/open-data/tree/master/img) from [StatsBomb Open Data](https://github.com/hudl/open-data). Unofficial, non-commercial use.
- [Three.js](https://github.com/mrdoob/three.js) including FBXLoader for offline conversion, MIT. [Vite](https://vite.dev), MIT. [TypeScript](https://github.com/microsoft/TypeScript), Apache 2.0.
- The crowd and turf textures in public were generated for this project with OpenAI image generation and converted to WebP locally. No third-party images were imported. The stadium, net grid, ball, lighting and print masks are original procedural work.
- The menu artwork in public/ui and the soil, terrace, building, mountain and tree textures in public/world were also generated with OpenAI image generation, then trimmed and converted locally. The Skardu buildings and landmarks are original models of real places, simplified and not to scale.
- Commentary voices, sound effects and music are credited in public/audio/CREDITS.txt and public/music/CREDITS.txt.
- The original eight player faces use Rocketbox head textures repainted with OpenAI image generation. The six additional players use fitted head meshes, UV textures and accessories based on photographs supplied by the project owner. Source photographs are excluded from the game. Check permission from those pictured before distributing a build with their likenesses.
- [Archivo](https://github.com/Omnibus-Type/Archivo) by Omnibus-Type, SIL Open Font License 1.1. The Latin variable font is bundled locally by Fontsource.
- [Playwright Core](https://github.com/microsoft/playwright) under Apache 2.0 drives local export. [FFmpeg](https://ffmpeg.org) with libx264 is used as an installed external encoder, not distributed here.
- The close-up materials, net strands, ball panels and particle effects were built for this project.
- Ground, plaster, concrete, stone and tin start from [Poly Haven](https://polyhaven.com/license) scans under CC0 1.0: [baseball playground](https://polyhaven.com/a/baseball_playground), [concrete wall 006](https://polyhaven.com/a/concrete_wall_006), [kloofendal 48d partly cloudy puresky](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky), [overcast soil puresky](https://polyhaven.com/a/overcast_soil_puresky), [painted plaster wall](https://polyhaven.com/a/painted_plaster_wall), [snow 02](https://polyhaven.com/a/snow_02), [snow field 2 puresky](https://polyhaven.com/a/snow_field_2_puresky), [snow floor](https://polyhaven.com/a/snow_floor), [stadium limestone gravel floor](https://polyhaven.com/a/stadium_limestone_gravel_floor), [worn corrugated iron](https://polyhaven.com/a/worn_corrugated_iron).
- Winter mountains, trees and houses, spectators, touchline staff and fine skin detail were made for this game with FLUX.2-klein-4B (Apache 2.0) and edited by hand and by script.
- Stadium light was baked in [Blender](https://www.blender.org) Cycles from the game's own scenery. The nets were simulated with [NVIDIA Warp](https://github.com/NVIDIA/warp) (Apache 2.0). Neither program is distributed here.
- The figures, base skin, boots, uniform fabric, rig and native motion capture come from [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox). Converted from the facial FBX versions of Sports Male 01 through 04 and Male Adult 11, 12, 13 and 16. Kits are recoloured and numbered in the shader. No broadcast footage is included.
- Turns, stops, idles, claps and cheers are further Rocketbox animations under the same licence. Kicks and several runs and walks come from the Carnegie Mellon University motion capture database: "The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217." They were read from the BVH files in [una-dinosauria/cmu-mocap](https://github.com/una-dinosauria/cmu-mocap), then retargeted, trimmed and resampled by tools/motion/build.mjs into public/players/motion.bin.
- Some player animations (goalkeeping, headers, tackles, falls, ball control and reactions) were generated with [NVIDIA Kimodo-SOMA-RP-v1.2](https://huggingface.co/nvidia/Kimodo-SOMA-RP-v1.2) from key poses made for this game and refined with [MuJoCo](https://github.com/google-deepmind/mujoco). Licensed by NVIDIA Corporation under the NVIDIA Open Model License. The model itself is not distributed here.

## Microsoft Rocketbox


MIT License

Copyright (c) 2020 Microsoft

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
