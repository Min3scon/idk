# The street preacher's soapbox (townlife-peds.ts: he stands on it at y 0.42, so the top boards end flat at z 0.42):
# a slatted wooden crate, 0.92 x 0.72, with corner posts, gapped side and end slats, three top boards and a SOAP
# stencil on the front.
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lib; importlib.reload(lib)
import furn; importlib.reload(furn)
from lib import *
from furn import *

header()
W1, W2 = 0x9A6A3A, 0x7A5030
parts = [*[box((0.92, 0.22, 0.03), (0, y, 0.405), W1, bevel=0.006) for y in (-0.245, 0, 0.245)],
         *[box((0.07, 0.07, 0.4), (sx * 0.42, sy * 0.32, 0.2), W2, bevel=0.008) for sx in (-1, 1) for sy in (-1, 1)],
         *[box((0.84, 0.03, 0.11), (0, sy * 0.345, z), W1, bevel=0.006) for sy in (-1, 1) for z in (0.09, 0.27)],
         *[box((0.03, 0.62, 0.11), (sx * 0.445, 0, z), W1, bevel=0.006) for sx in (-1, 1) for z in (0.09, 0.27)],
         *[box((0.06, 0.7, 0.05), (sx * 0.42, 0, 0.37), W2, bevel=0.006) for sx in (-1, 1)],  # end rails carry the top boards
         text("SOAP", 0.075, (0, -0.358, 0.27), "ink", depth=0.008)]
mend(node("soapbox", parts), dissolve=1.0)
result = gate("prop", "soapbox", 1300, view=(1.1, -1.3, 0.7))
