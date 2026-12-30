# Spelaren och händerna

Kör i ordning (Blender som Python-modul, `bpy`, samt numpy, Pillow och scipy):

    npm pack ara3d-data@1.4.0        # packa upp i en tom mapp utanför repot
    export MH_ASSETS=<mapp>/package/assets  PYLIB=<mapp med scipy>  WORK=<arbetsmapp>
    python handpose.py               # löser puttergreppet, skriver poses.json
    python build_hand.py 2048        # public/models/hand.glb
    python build_player.py           # public/models/player.glb (--quick för snabbtest)

`shape.py` styr kroppsformen, `anim.py` nyckelrutorna (släppet = `RELEASE`), `skintex.py` huddetaljerna.

Gång, upplockning och träffar (`life()` i `anim.py`) läggs sist i den färdiga filen utan att nät eller texturer rörs:

    python add_clips.py              # efter build_player.py, eller när bara de klippen har ändrats

Klippet `walk` går på stället i `WALK_SPEED`; `TAKE` och `STOW` är när handen når discen och när den byter hand.
