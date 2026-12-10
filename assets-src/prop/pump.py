# Gas pump: chunky orange pump with a glowing price screen, a white band, a black hose looping to a holstered nozzle.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [box((0.8, 0.5, 1.6), (0, 0, 0.8), "orange", bevel=0.06), box((0.84, 0.54, 0.1), (0, 0, 0.05), "ink", bevel=0.0),
         box((0.84, 0.54, 0.1), (0, 0, 1.15), "white", bevel=0.02),
         plate(0.5, 0.25, (0, -0.252, 1.35), "yellow", mat="glow"),
         plate(0.4, 0.2, (0, -0.252, 0.75), "white"), plate(0.3, 0.06, (0, -0.256, 0.75), "red", depth=0.016),
         box((0.1, 0.12, 0.22), (0.44, 0, 0.9), "charcoal", bevel=0.02),
         rod((0.45, 0, 0.8), (0.5, -0.1, 0.3), r=0.025, color="ink"), rod((0.5, -0.1, 0.3), (0.42, 0, 0.05), r=0.025, color="ink")]
node("pump", parts)
result = gate("prop", "pump", 600)
result["lod"] = lod("prop", "pump", 120)
