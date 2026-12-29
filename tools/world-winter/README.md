# Bygga om vinterbanans kartor

1. Hämta `snow_02_nor_gl_1k.jpg` och `snow_02_diff_1k.jpg` från https://polyhaven.com/a/snow_02 till en mapp `dl/`.
2. `npx esbuild tools/world-winter/export_layout.ts --bundle --platform=node --format=cjs --outfile=/tmp/ex.cjs && node /tmp/ex.cjs > /tmp/layout.json`
3. `python tools/world-winter/bake.py /tmp/layout.json dl public/textures [snow light tracks basket-shadow twigs]` (numpy, scipy, pillow; ca 1 minut).

Kör om `light` när lampor, stig, träd eller bänk/räcken flyttas (lägena för bänk, räcken och stenar står även i bake.py),
och `basket-shadow` när första lampan eller korgens mått ändras.

Testbilder: starta vite och kör `PW_DIR=<mapp med playwright> CHROMIUM=<sökväg> node shots.mjs <url>/tools/world-winter/view.html <utmapp> '[["namn",x,y,z,yaw,pitch,fov]]'`.
Fjärrskogens kort ritas vid laddning (`renderImpostors`) och behöver inget byggsteg.
