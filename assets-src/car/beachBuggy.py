# Build car/beachBuggy (see kit.py).
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit; importlib.reload(kit)
result = kit.run("beachBuggy")
