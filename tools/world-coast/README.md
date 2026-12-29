# Bygga om Skärgårdens assets

Python med numpy, scipy och pillow. Källorna (alla CC0, se docs/licenses/coast.md) läggs i en egen mapp `dl/`:

| Fil i `dl/` | Källa (dl.polyhaven.org/file/ph-assets/…) |
|---|---|
| kloppenheim_06_puresky.4k | HDRIs/hdr/4k/kloppenheim_06_puresky_4k.hdr |
| t_rock_08_2k.jpg, n_rock_08_2k.jpg | Textures/jpg/2k/rock_08/rock_08_diff_2k.jpg, …_nor_gl_2k.jpg |
| t_rock_boulder_dry.jpg | Textures/jpg/1k/rock_boulder_dry/rock_boulder_dry_diff_1k.jpg |

`python -I bake_textures.py dl <repo> [sky,rock,macro,water,plants]` skriver `public/textures/coast-*.webp` och `src/world/coast/tufts.json`
(gräset ligger i sprickorna, så `macro` skriver båda).

Trädens och korgens skuggor ritas en gång vid laddning (`src/world/coast/shadows.ts`) och omgivningskartan görs av himlen,
så inget behöver bakas om när solen (`SUN` i shading.ts), träden eller korgens mått ändras.

Testbilder: starta vite, sedan
`PW_DIR=<mapp med playwright> CHROMIUM=<sökväg> node shots.mjs http://localhost:5173/tools/world-coast/view.html <utmapp> '[["fram",0,1.65,5,0,-5]]' free`.
Fälten är namn, x, y, z, gir, lutning, synfält. `free` laddar om banan och skriver ut antalet geometrier och texturer före och efter.
