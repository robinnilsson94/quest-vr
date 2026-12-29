# Korg och disc – källor och licenser

Allt är egengjort för projektet. Inga tredjepartsmodeller, foton eller logotyper ingår.

| Fil | Källa |
| --- | --- |
| `public/models/basket.glb` | Genererad av `tools/basket/build.py` (Blender 5.3.1 som Python-modul) |
| `public/models/basket-portable.glb` | Genererad av `tools/basket/build_portable.py`, delar material med `basket.glb` |
| `public/textures/basket/shadow-portable.webp`, `public/textures/*-basket-shadow-portable.webp` | Beräknade ur samma modell |
| `public/models/disc.glb` | Genererad av `tools/basket/build.py` |
| `public/textures/basket/shadow.webp` | Beräknad ur modellen, solriktning enligt DESIGN.md |
| `public/textures/basket/disc.webp`, texturerna i basket.glb | Ritade av `tools/basket/textures.py` |
| `public/textures/basket/stamps.webp` | Åtta egna folietryck, ritade av `tools/basket/stamps.py` |

- Text i trycken är rastrerad med typsnittet Inter (SIL Open Font License 1.1, https://github.com/rsms/inter). Typsnittsfilen distribueras inte.
- Discarnas namn (Fjällglimt, Skogskung, Bölja, Norrsken, Nattuggla, Vindros, Glöd, Kotte) är egna namn på generiska discar. Någon varumärkessökning är inte gjord.
- Mått har jämförts med PDGA:s offentliga uppgifter om godkända korgar och discar (https://www.pdga.com/node/257041, https://www.pdga.com/node/20519).

Bygg om: `<python med bpy, pillow, scipy> tools/basket/build.py <arbetsmapp> [--render]` och `tools/basket/build_portable.py <vinterns layout.json>`

## Referensfoton
Den portabla korgens form är byggd efter en bild från projektets ägare. Bilden ingår inte, och bandets logotyp är utelämnad.

Endast för jämförelse av form och proportioner, inget av dem ingår i spelet: Wikimedia Commons
"Disc golf basket.jpg", "Disc golf in basket.JPG", "Disc golfer and basket.jpg", "Orange Chainstar Pro disc golf basket at John S Taylor Disc Golf Park.JPG".

För discarna: "Disc Golf Discs (3293584490).jpg", "Close up of disc golf disc pile (7685994078).jpg", "Colors of disc golf (12226441245).jpg",
"Close up of Pile (7685909740).jpg", "Disc in Pile (7685918128).jpg", "Disc dump (10498832084).jpg",
"Disc golf discs from Disc Golf Course on Toronto Island.jpg", "Three Peaks Recreation Area 10th Anniversary and National Public Lands Day Celebration - 29608814640 - Rental disc golf discs.jpg".
Iakttaget: rundad kant som är mörkare och mer mättad än plattan, enfärgat metalliskt tryck med slitna fläckar, strömlinjer i plasten, infärgad kant, tuschmärken och repor.
