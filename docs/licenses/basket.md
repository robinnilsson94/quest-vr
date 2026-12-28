# Korg och disc – källor och licenser

Allt är egengjort för projektet. Inga tredjepartsmodeller, foton eller logotyper ingår.

| Fil | Källa |
| --- | --- |
| `public/models/basket.glb` | Genererad av `tools/basket/build.py` (Blender 5.3.1 som Python-modul) |
| `public/models/disc.glb` | Genererad av `tools/basket/build.py` |
| `public/textures/basket/shadow.webp` | Beräknad ur modellen, solriktning enligt DESIGN.md |
| `public/textures/basket/disc.webp`, texturerna i basket.glb | Ritade av `tools/basket/textures.py` |

- Text i trycken är rastrerad med typsnittet Inter (SIL Open Font License 1.1, https://github.com/rsms/inter). Typsnittsfilen distribueras inte.
- "FJÄLLGLIMT" är ett påhittat namn på en generisk disc. Någon varumärkessökning är inte gjord.
- Mått har jämförts med PDGA:s offentliga uppgifter om godkända korgar och discar (https://www.pdga.com/node/257041, https://www.pdga.com/node/20519).

Bygg om: `<python med bpy, pillow, scipy> tools/basket/build.py <arbetsmapp> [--render]`

## Referensfoton
Endast för jämförelse av form och proportioner, inget av dem ingår i spelet: Wikimedia Commons
"Disc golf basket.jpg", "Disc golf in basket.JPG", "Disc golfer and basket.jpg", "Orange Chainstar Pro disc golf basket at John S Taylor Disc Golf Park.JPG".
