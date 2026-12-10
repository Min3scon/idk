# Temporary site fence panel, 2.3 m along X x 1.9 m: steel frame and wire mesh standing in two concrete feet, with a
# yellow KEEP OUT plate wired on (-Y). town.ts / shared town.ts place runs of these along the kerb at road works.
import importlib, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [box((0.6, 0.24, 0.15), (sx * 1.13, 0, 0.075), 0xB9B2A6, bevel=0.02) for sx in (-1, 1)]
frame = [rod((sx * 1.12, 0, 0.04), (sx * 1.12, 0, 1.92), r=0.025, color="steel", seg=6) for sx in (-1, 1)]
frame += [rod((-1.12, 0, z), (1.12, 0, z), r=0.022, color="steel", seg=6, over=0.02) for z in (0.14, 1.9)]
wires = [rod((x, 0, 0.14), (x, 0, 1.9), r=0.008, color="steel", seg=4) for x in [-0.92 + 0.23 * k for k in range(9)]]
wires += [rod((-1.12, 0, z), (1.12, 0, z), r=0.008, color="steel", seg=4) for z in (0.44, 0.74, 1.04, 1.34, 1.64)]
sign = [plate(0.62, 0.3, (0, -0.012, 1.15), "yellow", depth=0.02), plate(0.5, 0.06, (0, -0.014, 1.2), "ink"), plate(0.36, 0.05, (0, -0.014, 1.09), "ink")]
mend(node("fence", parts + frame + sign, extra=wires), dissolve=1.0)
result = gate("prop", "fence", 600, view=(0.9, -1.5, 0.5))
# far LOD by hand (decimating the wire mesh fills it in): feet, frame and the plate, no wires
begin()
lodp = [box((0.6, 0.24, 0.15), (sx * 1.13, 0, 0.075), 0xB9B2A6, bevel=0.0) for sx in (-1, 1)]
lodp += [box((0.05, 0.05, 1.88), (sx * 1.12, 0, 0.98), "steel", bevel=0.0) for sx in (-1, 1)]
lodp += [box((2.24, 0.04, 0.04), (0, 0, z), "steel", bevel=0.0) for z in (0.14, 1.04, 1.9)]
lodp += [box((0.62, 0.03, 0.3), (0, 0, 1.15), "yellow", bevel=0.0)]
node("fence_lod", lodp[:1], extra=lodp[1:])
export("prop", "fence_lod")
preview("fence_lod")
result["lod"] = check()["tris"]
