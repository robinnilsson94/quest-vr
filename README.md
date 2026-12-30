# Discgolfputtning i VR

Ett puttingspel i WebXR för Meta Quest, byggt med TypeScript, Three.js och Vite. Det spelas direkt i Quests webbläsare.

## Spela

**Spela på bana** (VR): Skogsparken, Vinterkväll, Skärgården, Klubbhuset (höst) eller Fjället. **Spela i vardagsrummet** (AR): korgen ställs på ditt eget golv.

| Kontroll | Gör |
| --- | --- |
| Håll in greppet eller avtryckaren, svinga, släpp | Kastar |
| A / X | Öppnar menyn. Peka och välj med avtryckaren. **Avsluta** lämnar VR |
| B / Y på bana | Medspelaren visar en putt |
| B / Y i rummet | Håll in, peka på golvet och släpp: flyttar korgen |
| Spak i sidled | Flygegenskap |

| Spel | Regler |
| --- | --- |
| Klassisk | 20 puttar. Satt putt ger avståndet i poäng och en meter bakåt, miss en meter framåt |
| Träning | Fritt antal puttar från valt avstånd, 5–20 m |
| Stegen | Sätt varje avstånd innan du får gå vidare, på så få kast som möjligt |
| Tidspress | Så många satta som möjligt på 60 sekunder |
| Stationer | Tretton stationer, tio med krav som vänster hand, anhyzer eller på knä och tre i cirkel 2. Tre försök per station |
| HORSE | Mot medspelaren Kim, bara på bana. Välj avstånd och kast, den som inte gör om det får en bokstav |

**Fart:** discen får samma fart som handen hade, 1×. Tavlan visar senaste kastets fart. Farthjälp i menyn förstärker upp till 2×. Sikthjälpen ändrar bara riktningen, aldrig farten.

Första gången visar Kim hur det går till. Genomgången går att hoppa över och finns kvar under Inställningar.

Utan headset: dra uppåt över bilden och släpp.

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

Alla assets är CC0 eller egengjorda, utom typsnittet Barlow (SIL Open Font License). Källorna finns i `docs/licenses/`.
