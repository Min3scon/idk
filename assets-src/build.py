"""Batch runner for model build scripts. Inside Blender (through the MCP):

    g = {"__file__": r"D:/ll-wt/A1/assets-src/build.py"}; exec(open(g["__file__"]).read(), g)
    result = g["run"](["handheld/bat", "handheld/knife"], "handhelds")

Each name is assets-src/<category>/<name>.py; every script rebuilds its model from an empty scene,
exports public/models/<category>/<name>.glb and renders assets-src/previews/<name>.png.
The optional sheet name composes the previews into previews/_sheet_<name>.png (gitignored).
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)


def run(names, sheet_name=None):
    out = []
    for n in names:
        p = os.path.join(HERE, *n.split("/")) + ".py"
        g = {"__file__": p, "__name__": "__main__"}
        exec(compile(open(p, encoding="utf-8").read(), p, "exec"), g)
        out.append(g["result"])
    if sheet_name:
        import lib
        lib.sheet([n.split("/")[-1] for n in names], sheet_name)
    return out
