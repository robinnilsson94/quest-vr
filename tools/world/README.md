# Bygga om världens assets

Python: venv med bpy, numpy, scipy, pillow. Allt körs med en källmapp `dl/` (innehåller `ph/` och `acg/`) och en arbetsmapp `out/`.

1. Hämta källor: `fetch_polyhaven.py <repo> <prefix>` och `fetch_ambientcg.py <repo> <regex>` (kräver speglingens MANIFEST.tsv i `man/`). Se docs/licenses/world.md.
2. Hämta himlen i 8k från https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky till samma mapp. `read_hdr.py` gör `sky.npy`, sedan `bake_textures.py dl . ../../public/textures`.
3. `bake_trees.py dl out [atlas geo imp] [only=fir|pine|birch]` och `bake_props.py dl out ../../public`, sedan `pack.py dl out ../../public`.
   För `imp` är namnen spruce/pine/birch.
4. Starta vite. `PW_DIR=<mapp med playwright> node bake_light.mjs http://localhost:5173/tools/world/bake.html light light`,
   `finish_light.py light ../../public/textures light`, sedan samma sak med `env`.

Ljuskartan måste bakas om när något i `src/world/layout.ts`, träden eller korgens mått ändras.
`bake.html?basket=1` ger `window.bake.shot(x, y, z, yaw, pitch, fov)` för testbilder.

## Mätsida
`perf.html` (via `vite`) lägger `window.perf` på sidan: `load(id, quality)`, `draw()`, `time()`, `memory()`, `spin(n)` och `drop()`.
Den används för att jämföra bilder, leta minnesläckor mellan banbyten och mäta skräp per bildruta.
