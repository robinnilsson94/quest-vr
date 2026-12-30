# Ljud: källor och licenser

`sfx.ogg` och `ambience.ogg` i `public/audio/` byggs av `tools/audio/synth.py`. Det mesta är egen syntes
(modalsyntes av länkar, ringar, rör och plåt, stokastiska kollisioner, vind). Övriga filer byggs av `tools/audio/courses.py`
nästan helt ur inspelningar, se andra tabellen. Inspelningarna nedan
klipps, tonhöjdsändras och blandas in. Alla är CC0 1.0. Inget krav på namngivning, men upphovspersonerna listas här.

| Används i | Filer | Upphov | Licens och originalkälla | Hämtat från |
|---|---|---|---|---|
| Kedjeträffar (medel och hård), rasselkorn | basket.ogg, "Frisbee Hitting Chain Basket" | WavJunction.com | CC0, https://freesound.org/people/WavJunction.com/sounds/512684/ | cdn.freesound.org (förhandslyssning, 192 kbit/s) |
| Kedjestänk | chain_01-03.ogg | rubberduck, "80 CC0 RPG SFX" | CC0, https://opengameart.org/content/80-cc0-rpg-sfx | github.com/zuujis-cc0/opengameart-sound-effect-10 |
| Kedjekorn | Small_Chain_Rattle_01.wav | TokyoGeisha, "58 Random Sound Effects" | CC0, https://opengameart.org/content/58-random-sound-effects | samma |
| Länkkorn | workshop - jingle 1-5.wav | bart, "68 Workshop Sounds" | CC0, https://opengameart.org/content/68-workshop-sounds | github.com/zuujis-cc0/opengameart-sound-effect-11 |
| Kedjekropp | winch - Marker #2, 5, 6, 8.wav | bart, "Chain winch sounds" | CC0, https://opengameart.org/content/chain-winch-sounds | samma |
| Kedjestänk, kant, stolpe | chain_drop, big_metal_rods, pitchfork_socket.wav | Karoryfer Samples (via stargate-sample-pack) | CC0, https://github.com/stargatedaw/stargate-sample-pack | github.com/Robj1925/free-sfx-library |
| Bur, handtag | Metal Thunk 1, 3; Plastic Thump 5, 6.wav | Benjamin Burnes, "Retail Therapy Sample Pack" | CC0 enligt paketets _README.txt, abstractionmusic.com | github.com/lavenderdotpet/CC0-Public-Domain-Sounds |
| Bur, band, gräs, handfångst | impactPlate_light/medium, impactSoft_medium, footstep_grass 000-004.ogg | Kenney, "Impact Sounds" 1.0 | CC0 enligt License.txt, https://kenney.nl/assets/impact-sounds | samma |

## Freesound: underlag, fåglar och ljudmiljöer
Licensen är läst på varje ljuds egen sida (Creative Commons 0) 2026-12-29. Använd fil är förhandslyssningen (hq.ogg) från cdn.freesound.org.

| Används i | Titel | Upphov | Sida (CC0 1.0) |
|---|---|---|---|
| surfaces.ogg, snö | FOOT_STEPS_SNOW_HEAVY.wav | alexo400 | https://freesound.org/people/alexo400/sounds/543385/ |
| surfaces.ogg, snö | S29-30 Body falls in hard snow.wav | craigsmith | https://freesound.org/people/craigsmith/sounds/675895/ |
| surfaces.ogg, berg | small single plastic impacts.wav | jedg | https://freesound.org/people/jedg/sounds/505963/ |
| surfaces.ogg, berg | Dropping Plastic Lid | deleted_user_7146007 | https://freesound.org/people/deleted_user_7146007/sounds/383457/ |
| surfaces.ogg, berg | chair plastic drag across stone or concrete floor.flac | kyles | https://freesound.org/people/kyles/sounds/455672/ |
| surfaces.ogg, golv | PLASImpt-Plastic Bowl Drops (vasilha de plástico caindo)_BSL_CalorDoCao | bufoaudio | https://freesound.org/people/bufoaudio/sounds/730026/ |
| surfaces.ogg, golv | Plate Plastic Ceramic Dropped On Floor Pack.wav | ralph.whitehead | https://freesound.org/people/ralph.whitehead/sounds/565728/ |
| surfaces.ogg, golv | Plastic Scraping On Wood Floor | Ev-Dawg | https://freesound.org/people/Ev-Dawg/sounds/342940/ |
| forest-events.ogg, bofink | Common Chaffinch (Fringilla coelebs) song | Sacha.Julien | https://freesound.org/people/Sacha.Julien/sounds/725328/ |
| forest-events.ogg, rödhake | Robin song, good Quality, Forest south of France | Sacha.Julien | https://freesound.org/people/Sacha.Julien/sounds/725331/ |
| forest-events.ogg, koltrast | Blackbird (isolated) | richwise | https://freesound.org/people/richwise/sounds/811988/ |
| forest-events.ogg, talgoxe | Great Tit (Parus major) Birdsong | GirlWithSoundRecorder | https://freesound.org/people/GirlWithSoundRecorder/sounds/849566/ |
| winter.ogg | Forest, Winter, Light Wind | Kinoton | https://freesound.org/people/Kinoton/sounds/352436/ |
| winter-events.ogg, kattuggla | Tawny Owl in Molkom, Sweden - Cleaned | sound368 | https://freesound.org/people/sound368/sounds/864872/ |
| sea.ogg | AMBSea_Small Waves At Seaside At Nuuk Going Into The Cliffs_RL_Sony PCM-D 100 | lagerstedt1993 | https://freesound.org/people/lagerstedt1993/sounds/730568/ |
| sea-events.ogg, måsar | Gull.wav | nigelcoop | https://freesound.org/people/nigelcoop/sounds/73497/ |
| sea-events.ogg, måsar | Seagull trill and whine.wav | nigelcoop | https://freesound.org/people/nigelcoop/sounds/75195/ |
| sea-events.ogg, måsar | Herring Gull 2.wav | Canardo55 | https://freesound.org/people/Canardo55/sounds/538015/ |
| kim.ogg, Kims "aj" | Short Male Pain Sounds (kinda silly) | unfa | https://freesound.org/people/unfa/sounds/588557/ |

`kim.ogg` byggs av `tools/audio/kim.py`. Rösten är inspelad, men ropen är på [a]; ansatsröret är utbytt så att de slutar i [j].

## Övrigt
OpenGameArt och kenney.nl går inte att nå från byggmiljön. För den första tabellen är licensen läst i speglarnas README och
LICENSE samt i de paket-README som följer med, inte på originalsidorna. Exakta commits står i `tools/audio/fetch.sh`.

Granskat men inte använt: Oculus Audio Pack (CC BY 4.0, kräver namngivning) och en inspelning av en discgolfkorg på
audio.com (licens saknas på sidan).

## Bygga om

```
sh tools/audio/fetch.sh /tmp/audio-src
python tools/audio/synth.py /tmp/audio-src     # numpy, scipy, pillow, ffmpeg med libopus
python tools/audio/courses.py /tmp/audio-src   # laddas per bana: underlag, fåglar, vinter, hav
python tools/audio/kim.py /tmp/audio-src       # Kims "aj"
python tools/audio/analyse.py                  # mätvärden per ljud
node tools/audio/demo.mjs /tmp/audio-demo      # exempelkast genom spelets egen kod, kräver Chrome
```
