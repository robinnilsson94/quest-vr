# Quest VR

Ett litet WebXR-spel för Meta Quest, byggt med TypeScript, Three.js och Vite. Det spelas direkt i Quests webbläsare.

## Publicera

1. Skapa ett publikt repo på GitHub.
2. Välj **Settings → Pages → Source: GitHub Actions**.
3. Pusha till `main`. Varje push bygger och publicerar sidan.

Adressen blir `https://<användare>.github.io/<repo>/`. Om den första körningen misslyckades för att Pages inte var påslaget: slå på det och kör om jobbet under **Actions**.

## Köra lokalt

```sh
npm install
npm run dev
```

Scenen syns i en vanlig webbläsare, men VR kräver ett headset och HTTPS (eller `localhost`).

## Koden

| Fil | Innehåll |
| --- | --- |
| `src/main.ts` | Startar renderaren och kör loopen |
| `src/xrSession.ts` | Enter VR-knappen och bildfrekvensen |
| `src/controllers.ts` | Kontrollernas utseende, knappar och vibration |
| `src/world.ts` | Golv, ljus och riktmärken |
| `src/infoPanel.ts` | Testpanel med fps och knappstatus |

## Assets

Allt är byggt av enkla former i kod. Inga externa modeller, ljud eller bilder används.
