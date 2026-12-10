# Close-up head check (ticket A1b): every hat with a hairstyle, eyes and glasses, assembled from the exported
# GLBs the way the game does it (lineup.assemble), eyes also shown at the game's wide-eyed "panic" scale (x/y 1.25).
# Renders previews/heads_front.png and heads_34.png (gitignored) to look at hats vs eyes/hair/glasses.
import math
import os

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
g = {"__file__": os.path.join(HERE, "lineup.py"), "__name__": "lineup"}
exec(compile(open(g["__file__"], encoding="utf-8").read().replace("\nresult = run()", "\n"), g["__file__"], "exec"), g)
kit, lib = g["kit"], g["lib"]
B = dict(top="tee", bottom="jeans", shoes="sneakers", ctop=0xFF6B8B, cbot=0x4A6A9A, chair=0x3B2418, mouth="grin")
HEADS = [dict(body="bean", hat="cap", hair="messy", eyes="shiny", skin=0x5AD1FF),
         dict(body="round", hat="beanie", hair="afro", eyes="wide", skin=0x8D5A3B),
         dict(body="bean", hat="party", hair="ponytail", eyes="star", skin=0xFF6B8B),
         dict(body="tall", hat="tophat", hair="quiff", eyes="dot", glasses="shades", skin=0xF1B98A),
         dict(body="round", hat="cowboy", hair="bob", eyes="sleepy", glasses="round", skin=0xFFC83D),
         dict(body="tall", hat="visor", hair="mohawk", eyes="angry", skin=0x7DFF8A),
         dict(body="bean", hat="crown", hair="buzz", eyes="wide", glasses="visor", skin=0xB48CFF),
         dict(body="bean", hair="mohawk", eyes="shiny", skin=0xC98A5E)]


def run():
    lib.begin()
    step = 1.15
    n = len(HEADS)
    for i, h in enumerate(HEADS):
        objs = g["assemble"]({**B, **h}, (i - (n - 1) / 2) * step)
        if i % 2:  # every other one with panic eyes: scale the eye node about its own centre like avatar.ts does
            for o in objs:
                if o.name.startswith("eyes_"):
                    cx = (i - (n - 1) / 2) * step
                    for v in o.data.vertices:
                        v.co.x = cx + (v.co.x - cx) * 1.25
                        v.co.z = kit.EYE_Z + (v.co.z - kit.EYE_Z) * 1.25
    lights = g["light"](False)
    w = (n - 1) * step + 1.4
    g["shot"](os.path.join(g["PV"], "heads_front.png"), (0, -9.0, 1.25), (0, 0, 1.15), lens=50 * 9.0 / (w * 1.1) * 0.7, w=1800, h=420)
    g["shot"](os.path.join(g["PV"], "heads_34.png"), (5.0, -7.5, 1.9), (0, 0, 1.1), lens=50 * 9.0 / (w * 1.1) * 0.7, w=1800, h=520)
    for o in lights:
        bpy.data.objects.remove(o)
    return {"heads": n}


result = run()
