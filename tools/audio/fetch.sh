#!/bin/sh
# Hämtar CC0-inspelningarna som synth.py blandar in. Användning: sh fetch.sh <katalog>
set -e
OUT=${1:-/tmp/audio-src}; mkdir -p "$OUT"
get() { [ -s "$OUT/$1" ] || curl -sSf --retry 3 -o "$OUT/$1" "https://raw.githubusercontent.com/$2"; }
Z10=zuujis-cc0/opengameart-sound-effect-10/538d3bddc49aa1df623de928267b7c7bcdfad7a6; Z11=zuujis-cc0/opengameart-sound-effect-11/a9b33a0416afc42cff1f4fbbe86b80396819818d
L=lavenderdotpet/CC0-Public-Domain-Sounds/f2b6264f9ab89fabc266914c3654685d68c5a39b; S=Robj1925/free-sfx-library/813cc8a0956de622a273504a2d173e1462894e3b/sounds/stargate-sample-pack/karoryfer/percussion
for i in 1 2 3; do get chain_0$i.ogg "$Z10/80-cc0-rpg-sfx/80-CC0-RPG-SFX_0/chain_0$i.ogg"; done
get small_chain.wav "$Z10/58-random-sound-effects/Sound%20Effects/Small_Chain_Rattle_01.wav"
for i in "" 2 3 4 5; do get jingle$i.wav "$Z11/68-workshop-sounds/workshop/workshop/workshop%20-%20jingle$i.wav"; done
for i in 2 5 6 8; do get winch$i.wav "$Z11/chain-winch-sounds/winch/winch%20-%20Marker%20%23$i.wav"; done
get chain_drop.wav "$S/chain_drop.wav"; get rods.wav "$S/big_metal_rods.wav"; get pitchfork.wav "$S/pitchfork_socket.wav"
R=$L/BB_Retail%20Therapy%20Sample%20Pack
for i in 1 3; do get thunk$i.wav "$R/Metal%20Thunk%20$i.wav"; done
for i in 1 2 5 6; do get plastic$i.wav "$R/Plastic%20Thump%20$i.wav"; done
K=$L/kenney_impactsounds/Audio
for i in 0 1 2 3 4; do
  get grass$i.ogg "$K/footstep_grass_00$i.ogg"; get plate_l$i.ogg "$K/impactPlate_light_00$i.ogg"
  get plate_m$i.ogg "$K/impactPlate_medium_00$i.ogg"; get soft$i.ogg "$K/impactSoft_medium_00$i.ogg"
done
# Riktig discgolfkorg: Freesound 512684, CC0. Förhandslyssningen räcker och kräver ingen inloggning.
[ -s "$OUT/basket.ogg" ] || curl -sSf --retry 3 -o "$OUT/basket.ogg" https://cdn.freesound.org/previews/512/512684_9514571-hq.ogg
# Underlag, fåglar och ljudmiljöer (courses.py) och Kims röst (kim.py). Alla sidor anger CC0; se docs/licenses/audio.md.
mkdir -p "$OUT/fs"
for f in 543385_9067890 675895_2524442 505963_4024739 383457_7146007 455672_612689 730026_15664924 565728_1971023 342940_1772601 \
  725328_14889307 725331_14889307 811988_1481531 849566_7834424 352436_2247456 864872_4846901 730568_8140563 \
  73497_1088850 75195_1088850 538015_11982267 588557_1038806; do
  id=${f%_*}
  [ -s "$OUT/fs/$id.ogg" ] || curl -sSf --retry 3 -A quest-vr-asset-fetch/1.0 -o "$OUT/fs/$id.ogg" "https://cdn.freesound.org/previews/$((id / 1000))/$f-hq.ogg"
done
