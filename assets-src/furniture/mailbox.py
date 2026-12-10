# Apartment mailboxes, 2 x 0.4 x 1.6: a brass wall unit on a plinth, 5 x 4 little doors with ink slots and knobs.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
parts = [box((2.0, 0.4, 1.5), (0, 0, 0.85), 0xC8A050, bevel=0.02), box((1.96, 0.36, 0.12), (0, 0, 0.06), "ink", bevel=0.0)]
for i in range(5):
    for j in range(4):
        x, z = -0.76 + i * 0.38, 0.38 + j * 0.32
        parts += [plate(0.34, 0.28, (x, -0.202, z), 0xE6C36A), plate(0.2, 0.025, (x, -0.206, z + 0.07), "ink", depth=0.016)]
node("mailbox", parts)
result = gate("furniture", "mailbox", 1000)
