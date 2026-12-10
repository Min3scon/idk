# Boulder (outskirts and beach scatter; collider r 1.1 at s = 1): a jittered icosphere with a smaller one fused on, its
# flat bottom sunk 10 cm, mossy where it faces the sky.
import importlib, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

import bmesh, random
rnd = random.Random(11)
header()
def rock(r, loc, sc):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=r)
    for v in bm.verts:
        v.co *= 1 + rnd.uniform(-0.13, 0.13)
        v.co = Vector((v.co.x * sc[0], v.co.y * sc[1], max(v.co.z * sc[2], -0.35 * r)))
    bmesh.ops.translate(bm, vec=Vector(loc), verts=bm.verts)
    return lib._obj(bm, 0x6A6A72)
parts = [rock(1.0, (0, 0, 0.25), (1.15, 1.0, 0.85)), rock(0.5, (0.85, 0.45, 0.1), (1.1, 1.0, 0.8))]
for p in parts:
    paint(p, 0x7C8A3A, lambda c, n: n.z > 0.8)
node("rock", parts, smooth_angle=20)
result = gate("prop", "rock", 260, view=(1.3, -1.1, 0.6))
result["lod"] = lod("prop", "rock", 30)
