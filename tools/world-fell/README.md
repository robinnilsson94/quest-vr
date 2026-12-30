# Fjällets tillgångar

Kräver Python med numpy, scipy, Pillow och bpy.

1. Hämta källorna i docs/licenses/fell.md från Poly Haven till `<källmapp>`: `sky/k5.hdr` (kloppenheim_05_puresky, 4k), `tex/<namn>_diff.jpg` och `tex/<namn>_nor_gl.jpg` (2k), `mod/<namn>/<namn>.gltf` (1k).
2. `python -I bake_assets.py <källmapp> <public>` gör himmel, ytor och stenblock.
3. `python -I bake_plants.py <public>` gör risets bildkort.
4. `python -I bake_terrain.py <arbetsmapp> <public>` gör höjder, normaler, solljus och snö. Ändras solens riktning här ska den ändras i `src/world/fell/shading.ts` också.
