# Ljud: källor och licenser

`public/audio/sfx.ogg` och `public/audio/ambience.ogg` byggs av `tools/audio/synth.py`. Det mesta är egen syntes
(modalsyntes av länkar, ringar, rör och plåt, stokastiska kollisioner, vind och fågelläten). Inspelningarna nedan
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

OpenGameArt, kenney.nl och freesound.org går inte att nå från byggmiljön. Licensen är läst i speglarnas README och
LICENSE samt i de paket-README som följer med, inte på originalsidorna. Exakta commits står i `tools/audio/fetch.sh`.

Granskat men inte använt: Oculus Audio Pack (CC BY 4.0, kräver namngivning) och en inspelning av en discgolfkorg på
audio.com (licens saknas på sidan).

## Bygga om

```
sh tools/audio/fetch.sh /tmp/audio-src
python tools/audio/synth.py /tmp/audio-src     # numpy, scipy, pillow, ffmpeg med libopus
python tools/audio/analyse.py                  # mätvärden per ljud
node tools/audio/demo.mjs /tmp/audio-demo      # exempelkast genom spelets egen kod, kräver Chrome
```
