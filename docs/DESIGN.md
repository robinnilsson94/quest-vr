# Discgolfputtning i WebXR – teknisk design

Mål: verklighetstroget puttingspel i Quests webbläsare (Quest 2/3/3S), stabila 72 fps, gratis, GitHub Pages.

## Regler för alla moduler
- Meter, sekunder, kg, radianer. Y uppåt, y=0 är marken vid korgen. Högerhänt koordinatsystem (three.js).
- Korgen står i origo. Spelaren står på +Z och kastar mot -Z. Marken är plan inom 15 m från korgen.
- TypeScript strict, `noUnusedLocals`. Svenska kommentarer, korta, bara där de behövs. Ingen allokering per bildruta.
- Total budget per öga: <= 100 draw calls, <= 300k trianglar på Quest 2, <= 560k på Quest 3 (Metas riktvärde är 1,3-1,8 miljoner; emulatorns räknare visar båda ögonen tillsammans), nedladdning <= 25 MB, texturer <= 2048 (helst 1024) i webp/jpg.
  Inga postprocess-pass, ingen transmission, inga realtidsskuggor utom ev. en liten karta runt korg/disc. Bakat ljus föredras.
- Solens riktning (mot solen): normalize(0.45, 0.62, 0.35), varm sen eftermiddag. ACES/AgX-tonemapping sätts i main.
- Assets: endast CC0, MIT eller egengjort. CC-BY bara om det inte finns alternativ. Varje fil skrivs i docs/licenses/<modul>.md (källa, licens, URL).
  Ingen kopierad logotyp eller varumärke (generisk korg och generiska discar).
- Källskript för genererade assets ligger i tools/<modul>/ så att de kan köras om.

## Moduler och gränssnitt
Budget: korg+kedjor+disc 40k tris / 8 calls; människa 30k tris / 4 calls; värld 180k tris / 40 calls.

physics (`src/physics/`), ren TS utan three-beroende utom Vector3/Quaternion:
  DiscState { position, velocity: Vector3; orientation: Quaternion (lokal +Y = discens ovansida); angularVelocity: Vector3 (världsrymd) }
  DiscSpec { name, mass, diameter, height, rimDepth, aero-koefficienter }
  class PuttSimulation { constructor(spec); wind: Vector3; release(state); step(dt); state: DiscState; status: 'idle'|'flying'|'inChains'|'settled'; result: 'none'|'made'|'missed'; chains: ChainSystem; onEvent(cb) }
  SimEvent = { type: 'chain'|'pole'|'rim'|'cage'|'band'|'ground'|'made'|'missed'; position: Vector3; speed: number (normal-anslagshastighet m/s); }
  ChainSystem: strands[] med noder (Float32Array xyz) som uppdateras varje steg; ordning och antal i `basketDimensions.ts`.
  `src/physics/basketDimensions.ts` äger ALLA korgmått och är sanningen även för modellen.
basket (`src/basket/`): class BasketView { group: Group; static load(): Promise<BasketView>; update(chains: ChainSystem): void }; class DiscView { static load(); create(color): Object3D (origo i discens tyngdpunkt, +Y upp) }
world (`src/world/`): createWorld(renderer): Promise<{ scene: Scene; update(time: number, wind: Vector3, camera: Camera): void }>
audio (`src/audio/`): class GameAudio { constructor(); unlock(): Promise<void>; setListener(position, forward, up); impact(event: SimEvent); chainMotion(energy: number, position); discAir(speed, spin, position|null); ambience(on); ui('grab'|'release'|'made'|'missed'|'streak') }
human (`src/human/`): class PutterCharacter { group: Group; static load(): Promise<PutterCharacter>; play(name: 'idle'|'putt'|'celebrate'|'disappointed'): void; update(dt): void; onRelease(cb): void }
game (huvudtråden): kast med handkontroll, regler, poäng, XR, UI, main.ts.
