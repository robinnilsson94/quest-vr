# Fysik

Kod i `src/physics/`, tester i `physics.test.ts` och `surfaces.test.ts` (`npx vitest run src/physics`). Allt är egen kod.
Märkning nedan: **källa** = publicerat värde, **anpassat** = valt så att det stämmer med källans data, **uppskattat** = rimlig gissning.

## Källor
1. Kamaruddin, Potts, Crowther, *Aerodynamic performance of flying discs* (2018), <https://core.ac.uk/download/77595122.pdf>.
   Vindtunnel med bl.a. en golfputter. Läst via textutdrag, inte i original: kurvorna finns bara som figurer och har inte lästs av.
2. *Disc golf trajectory modelling combining CFD and rigid body dynamics* (2022), <https://rd.springer.com/article/10.1007/s12283-022-00390-5/fulltext.html>.
   Rullning = moment / (spinn x tröghet); kraft- och momentdefinitioner. Gäller drivers, inga putterdata.
3. shotshaper, <https://github.com/kegiljarhus/shotshaper> (GPL-3). Bara läst som jämförelse för tröghetsmoment och storleksordning efter överstegring.
   Varken kod eller tabeller är kopierade, eftersom licensen inte passar projektet.
4. Frisbeemodell med Hummels typ av koefficienter, <https://www.github.com/dclunde/frisbeeSimulations/blob/master/frisbee_current_header.py>.
   Andrahandskälla: filen anger ingen källa. Hummels avhandling (2003) har inte lästs direkt.

## Koefficienter, stabil putter (referensyta pi d²/4, längd d)
| Storhet | Värde | Status |
|---|---|---|
| CL/CD vid 0° | 1,8 | källa 1 |
| CM-lutning | 0,002 per grad | källa 1 |
| Trimvinkel | 7,5° | källa 1 (7–8°, texten är otydlig om vilken disc) -> CM0 = -0,015 |
| CL0, CL-lutning | 0,15; 0,046 per grad | anpassat till 1,8 och till glidtalets topp runt 2,8 (osäker siffra i källa 1) |
| CD | 0,071 + 0,00076 (a + 4°)² | anpassat till samma två värden |
| Tippdämpning Cmq | -0,52 per rate·d/2V | omräknat från källa 4 |
| Spinnbroms Cnr | -0,00074 per spin·d/2V | omräknat från källa 4 |
| Tröghet | 0,165 m d² axiellt, 0,0835 m d² tvärs | uppskattat; drivers i källa 3 ligger på 0,17 |
| Magnuskraft | försummad | källa 1: spinnberoende krafter var försumbara |
| Luftdensitet | 1,2 kg/m³ | cirka 20 °C vid havsnivå |

Understabil (CM0 -0,028) och överstabil (CM0 +0,004, något mer motstånd) är **uppskattade** varianter, inte uppmätta discar.

Över 12–24° (och under -8 till -20°) går kurvan över i en egen modell av en platt skiva: normalkraft mot 1,15 med en topp nära 38°,
tryckcentrum 0,08 d framför mitten. **Uppskattat.** Discen är axialsymmetrisk, så anfallsvinkeln ligger alltid i -90..90°;
upp och ned fungerar av sig självt.

Kontroll: 20 m/s, 15° upp, 15 varv/s ger 47 m. Källa 1 simulerade 49 m för sin putter (177 g, 21,4 cm).

## Rörelse
Rörelsemängdsmomentet stegas i världsrymd och vinkelhastigheten räknas ur det i mittpunkten, så precession och wobbel kommer av sig själva.
Nosen ned i fart ger högersväng för högerhänt backhand, nosen upp i låg fart ger fade åt vänster.
Delsteg: 1/576 s i fri flykt, högst 1/864 s nära korgen och högst 8 mm rörelse per delsteg (som kortast 1/6000 s).

## Kedjor
18 yttre och 9 inre slingor med 9 noder, 0,27 kg/m (uppskattat för 3,8 mm tråd). PBD: varje länk kan bara dra. Båda ändarna är fasta.
Kedjor och disc byter impuls åt båda håll med verkliga massor. Slingor nära discen stegas i full takt, övriga med 300 Hz, och vilande slingor hoppas över.

Uppskattade värden, inställda efter rimlighet och träffönstret:
- Friktion 0,05 längs spinnet och 0,35 tvärs (länkar hakar i kanten).
- Broms 9/s på discen när kedjor ligger an. Ersätter att länkar hakar i den ihåliga undersidan, som formen saknar.
- Dämpning 18/s i slingor vid discen, 1,6/s i fria.
- Studs: stolpe 0,08, ram 0,3, bur 0,25, band 0,35, vägg 0,4. Marken beror på underlaget, se nedan.

## Fart som krävs
Inga publicerade mätningar av putthastighet per avstånd hittades (sökt 2026-12-29). Värdena är därför **beräknade** med modellen ovan:
lägsta utgångsfart där något av de provade kasten satt. Stabil putter, 1,2 m släpphöjd, 0,4 m framför spelaren, 8 varv/s, 5° hyzer, ingen vind, steg om 0,5 m/s.

| Avstånd | 3 m | 5 m | 8 m | 10 m | 12 m | 15 m | 18 m | 20 m |
|---|---|---|---|---|---|---|---|---|
| m/s | 5 | 6,5 | 8,5 | 10 | 11 | 12,5 | 13,5 | 14 |

Spelet ger discen handens uppmätta fart utan förstärkning. Mätningen läser 93–102 % av toppfarten i syntetiska svingar på 7–18 m/s.

## Träffönster (stabil putter, 100 kast per punkt, varierad hyzer, höjd och spinn)
Sidled i cm från mitten, högerhänt backhand, andel i korgen i procent. Normal höjd är 1,00–1,18 m:

| | -24 | -20 | -16 | -12 | -8 | -4 | 0 | 4 | 8 | 12 | 16 | 20 | 24 | 28 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 6 m | 0 | 0 | 25 | 97 | 100 | 100 | 100 | 100 | 100 | 100 | 100 | 100 | 92 | 9 |
| 10 m | 0 | 0 | 21 | 99 | 98 | 100 | 100 | 99 | 100 | 100 | 98 | 100 | 81 | 4 |
| 6 m, 12 m/s | 0 | 0 | 36 | 93 | 82 | 96 | 100 | 97 | 97 | 99 | 100 | 97 | 41 | 0 |
| 6 m, 16 m/s | 0 | 0 | 45 | 88 | 82 | 92 | 98 | 88 | 100 | 93 | 100 | 78 | 5 | 0 |
| 6 m, 20 m/s | 0 | 0 | 45 | 91 | 76 | 84 | 90 | 81 | 96 | 86 | 99 | 61 | 0 | 0 |
| 6 m, lågt (0,86–0,96 m) | 0 | 3 | 81 | 100 | 100 | 100 | 100 | 100 | 100 | 100 | 100 | 99 | 1 | 0 |
| 6 m, högt (1,20–1,28 m) | 0 | 0 | 0 | 25 | 39 | 81 | 76 | 81 | 88 | 96 | 95 | 79 | 77 | 1 |

Putt i normal fart mitt i kedjorna sitter. Utspott kommer främst vid hög fart, högt mot bandet eller nära kanten.
Lägre friktion och större broms än i första versionen gjorde vänsterkanten mjukare (6 m, -16 cm: 25 % mot 0–3 % förut)
utan att öka energifelet. En broms som avtar med farten provades också men gav energisprång på 0,6 J och togs bort.

Förskjutningen åt höger kommer av spinnet mot kedjorna: främre kanten rör sig åt höger och kedjorna trycker discen åt vänster,
så träffar till vänster om stolpen spottas ut lättare. Utan spinn är fönstret symmetriskt. Riktningen
följer av modellen; varken den eller storleken är jämförd med mätdata.

## Underlag (`PuttSimulation.surface`)
Alla värden är **uppskattade**, valda för rimlig rörelse, inte uppmätta.

| | Studs | Friktion | Motstånd m/s² + 1/s | Spinnbroms 1/s | Sjunker | Glid efter 9 m/s |
|---|---|---|---|---|---|---|
| gräs | 0,30 | 0,45 | 1,1 + 0,5 | 1,2 | - | 3,3–4,4 m |
| snö | 0 | 0,50 | 2,5 + 3 | 5 | 14 mm | 0,4–0,5 m |
| berg | 0,55 | 0,30 | 0,8 + 0,15 | 0,35 | - | 5,7–7,2 m |
| golv | 0,42 | 0,34 | 0,9 + 0,25 | 0,7 | - | 4,7–5,8 m |

Glid är från första markkontakt till stopp, stabil putter från 1,2 m höjd med 0–80 graders hyzer. Snön är ett segt lager ovanpå
fast botten: vertikalt bromsas discen fem gånger hårdare än framåt, och den vilar med ovansidan några mm över ytan.
Från 4 s efter första träffen ökar motståndet mjukt så att en rullande disc stannar före tidsgränsen.

## Väggar (`PuttSimulation.walls`)
Lista med `{ normal, constant }` i korgens rymd, samma form som `THREE.Plane`; normalen (längd 1) pekar in i rummet. Tom som standard.
Planen är oändliga och ensidiga, så discen kan inte tunnla. Väggar som discen redan är bakom vid `release()` ignoreras i det kastet.
Träff ger händelsen `wall` och avgör inte kastet.

## Regler i simuleringen
- `result` blir `made` när discen är nere i buren utan energi att ta sig ur, eller vilar i kedjorna. Första markkontakt ger `missed`. Ovanpå korgen räknas inte.
- `status` blir `settled` först när discen ligger still, senast 7 s efter första träffen.

## Kända svagheter
- Discen är en solid rundad skiva, inte ihålig undertill. Ringen kring stolpen är fast och slingor krockar inte med varandra.
- Marken är plan: berg saknar ojämnheter och gräs och snö är bara friktion och broms. Väggar har inga kanter eller öppningar.
- Vänsterkanten på träffönstret är fortfarande brant: från 97 % till 25 % på 4 cm i normal fart.
- Lägesrättning vid överlapp kan tillfälligt ge upp till ungefär 0,1 J.
