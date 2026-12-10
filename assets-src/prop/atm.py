# Street ATM: charcoal cash machine with a glowing cyan screen, a green CASH header, keypad, card slot and a tray.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [box((0.8, 0.6, 1.6), (0, 0, 0.8), "charcoal", bevel=0.05), box((0.84, 0.64, 0.08), (0, 0, 0.04), "ink", bevel=0.0),
         box((0.8, 0.12, 0.3), (0, -0.28, 1.72), "charcoal", bevel=0.03),
         plate(0.66, 0.18, (0, -0.342, 1.72), "neon_green", mat="glow"),
         plate(0.5, 0.36, (0, -0.302, 1.25), "neon_cyan", mat="glow"),
         box((0.36, 0.16, 0.05), (0, -0.36, 0.98), "grey", bevel=0.0, rot=(25, 0, 0)),
         plate(0.24, 0.025, (0.18, -0.306, 1.0), "ink", depth=0.016),
         plate(0.4, 0.05, (0, -0.306, 0.7), "ink", depth=0.016)]
node("atm", parts)
result = gate("prop", "atm", 600)
result["lod"] = lod("prop", "atm", 100)
