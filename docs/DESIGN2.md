# Etapp 2: banor, AR, fler discar

Läs DESIGN.md först. Nedan gäller gränssnitten mellan delarna. Ändra dem inte utan att skriva det i rapporten.

## Banor – `src/world/courses.ts` (ägs av speltråden, finns redan)
Varje bana är en modul som exporterar `create(renderer, { quality }): Promise<Course>` och laddas med dynamisk import.
Bara en bana är laddad åt gången; `dispose()` ska frigöra all geometri, alla texturer och render targets.
Marken är y = 0 och plan inom 15 m från korgen (origo), spelaren står på +Z. Budget som i DESIGN.md.
Texturer heter `public/textures/<id>-*`, modeller `public/models/<id>-*.glb`. Max 8 MB per ny bana.
Skogsparkens moduler (src/world/*.ts) får importeras men inte ändras så att skogsparken ser annorlunda ut.

## Fysik och ljud – yta
`Surface = 'grass' | 'snow' | 'rock' | 'floor'` exporteras från `src/physics/types.ts`.
`PuttSimulation.surface: Surface` (standard 'grass') styr studs, friktion och glid.
`GameAudio.setSurface(surface)` väljer markljud. `GameAudio.setAmbience('forest' | 'winter' | 'sea' | 'none')`.

## Discar och korgar – `src/basket/`
`DISC_DESIGNS: readonly { id; name; color; foil; plastic: 'premium' | 'base' | 'glow'; stamp: number }[]`
`DiscView.createDesign(id): Object3D`; `DiscView.create(color)` finns kvar.
`BASKET_STYLES: readonly { id; name }[]`; `BasketView.setStyle(id)`; måtten i basketDimensions.ts gäller alla stilar.
`BasketView.setGlow(amount: number)` ger svagt självlysande band för kvällsbanan.

## AR – `src/game/ar.ts` + spelet
`immersive-ar` med genomsikt. Korgen ställs på det riktiga golvet. Banans scen laddas inte.
