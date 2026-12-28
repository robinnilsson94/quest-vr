# Discgolfputtning i VR

Ett puttingspel i WebXR för Meta Quest, byggt med TypeScript, Three.js och Vite. Det spelas direkt i Quests webbläsare.

## Spela

| Kontroll | Gör |
| --- | --- |
| Håll in greppet eller avtryckaren | Tar fram en disc i handen |
| Svinga och släpp | Kastar. Fart, riktning och lutning kommer från handen |
| A / X | Hjälp av eller lätt |
| B / Y | Medspelaren visar en putt |
| Spak i sidled | Byter disc: stabil, understabil, överstabil |
| Spak upp / ned | Kraft, 60–180 % |

En runda är 20 puttar från 5 m. Sätter du får du avståndet i poäng och backar en meter. Missar du går du fram en meter.

Utan headset: dra uppåt över bilden och släpp. Tangenterna `b`, `h` och `d` motsvarar B, A och spaken i sidled.

`?q=low` ger enklare gräs och skuggor, `?q=high` tvingar full kvalitet. Quest 2 får låg kvalitet automatiskt.

## Publicera

1. Skapa ett publikt repo på GitHub.
2. Välj **Settings → Pages → Source: GitHub Actions**.
3. Pusha till `main`. Varje push bygger och publicerar sidan.

## Köra lokalt

```sh
npm install
npm run dev
npm test
```

VR kräver ett headset och HTTPS (eller `localhost`).

## Koden

| Mapp | Innehåll |
| --- | --- |
| `src/game/` | Kast, regler, händer, tavla och spelloop |
| `src/physics/` | Discens aerodynamik, kedjor och kollisioner. Källor i `docs/physics.md` |
| `src/basket/` | Korg, kedjelänkar och discar |
| `src/world/` | Bana, träd, gräs, himmel |
| `src/audio/` | Ljud i 3D |
| `src/human/` | Medspelaren och spelarens händer |
| `tools/` | Skript som bygger modeller, texturer och ljud |

## Licenser

Alla assets är CC0 eller egengjorda. Källorna finns i `docs/licenses/`.
