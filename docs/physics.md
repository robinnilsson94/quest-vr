# Fysik

Kod i `src/physics/`, tester i `src/physics/physics.test.ts` (`npx vitest run src/physics`). Allt är egen kod.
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

Uppskattade värden, inställda efter känsla och träffönstret:
- Friktion 0,07 längs spinnet och 0,35 tvärs (länkar hakar i kanten).
- Broms 5/s på discen när kedjor ligger an. Ersätter att länkar hakar i den ihåliga undersidan, som formen saknar.
- Dämpning 18/s i slingor vid discen, 1,6/s i fria.
- Studs: stolpe 0,08, ram 0,3, bur 0,25, band 0,35, mark 0,3.

## Träffönster (stabil putter, 50 kast per punkt, varierad hyzer, höjd och spinn)
Sidled i cm från mitten, högerhänt backhand, andel i korgen i procent:

| | -16 | -12 | -8 | -4 | 0 | 4 | 8 | 12 | 16 | 20 | 24 | 28 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 6 m | 0 | 84 | 98 | 100 | 98 | 100 | 100 | 100 | 100 | 100 | 80 | 6 |
| 10 m | 0 | 74 | 84 | 98 | 86 | 100 | 100 | 100 | 100 | 100 | 60 | 2 |
| 6 m, 14 m/s | 4 | 78 | 68 | 94 | 92 | 98 | 100 | 98 | 100 | 86 | 4 | 0 |

Förskjutningen åt höger kommer av spinnet mot kedjorna. Utan spinn är fönstret symmetriskt. Riktningen
följer av modellen; varken den eller storleken är jämförd med mätdata.

## Regler i simuleringen
- `result` blir `made` när discen är nere i buren utan energi att ta sig ur, eller vilar i kedjorna. Första markkontakt ger `missed`. Ovanpå korgen räknas inte.
- `status` blir `settled` först när discen ligger still, senast 7 s efter första träffen.

## Kända svagheter
- Discen är en solid rundad skiva, inte ihålig undertill. Ringen kring stolpen är fast och slingor krockar inte med varandra.
- Marken är plan och gräset är bara friktion och broms.
- Vänsterkanten på träffönstret är skarp jämfört med verkligheten.
- Lägesrättning vid överlapp kan tillfälligt ge upp till ungefär 0,1 J.
