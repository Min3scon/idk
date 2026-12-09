# Lineup renders: assemble characters from the exported GLBs (what the game loads), tinted and shaped the way
# src/avatar/look-parts.ts does it, and render previews/lineup_*.png (day/night, front/3-4) + stripped.png.
# Leaves LOOKS[HERO] standing in the scene for Jack.
import importlib
import math
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402

importlib.reload(kit)
lib = kit.lib
MODELS = os.path.join(lib.ROOT, "public", "models")
PV = os.path.join(lib.ROOT, "assets-src", "previews")
SHAPES = {"bean": (0.0, 1.0, 1.0), "tall": (0.0, 1.12, 1.35), "round": (0.2, 0.97, 0.88)}  # belly, torso height, leg length
LOOKS = [
    dict(body="bean", eyes="shiny", mouth="grin", hair="messy", hat="cap", top="hoodie", bottom="jeans", shoes="sneakers", skin=0x5AD1FF, ctop=0xFF6B8B, cbot=0x4A6A9A, chair=0x3B2418),
    dict(body="tall", eyes="dot", mouth="smile", hair="quiff", hat="tophat", top="suit", bottom="suit", shoes="dress", glasses="shades", skin=0xF1B98A, ctop=0x26346B, cbot=0x26346B, chair=0x1D1A22),
    dict(body="round", eyes="wide", mouth="open", hair="afro", top="tee", bottom="shorts", shoes="flipflops", skin=0x8D5A3B, ctop=0xFFD23F, cbot=0x2FA79B, chair=0x1D1A22),
    dict(body="bean", eyes="star", mouth="gap", hair="ponytail", hat="party", top="tank", bottom="skirt", shoes="sneakers", skin=0xFF6B8B, ctop=0x8FE0C0, cbot=0x6B3FA0, chair=0xF2D27A),
    dict(body="tall", eyes="angry", mouth="smirk", hair="mohawk", top="puffer", bottom="trackies", shoes="boots", skin=0x7DFF8A, ctop=0xE0772B, cbot=0x8D8C96, chair=0x4CAF50),
    dict(body="round", eyes="sleepy", mouth="flat", hair="bob", hat="crown", top="shirt", bottom="jeans", shoes="boots", glasses="round", skin=0xFFC83D, ctop=0xF4F4F4, cbot=0x3B7DD8, chair=0xC9762E),
    dict(body="bean", eyes="shiny", mouth="smile", hair="buzz", hat="cowboy", skin=0xC98A5E, chair=0x6B3B22),
    dict(body="bean", eyes="dot", mouth="grin", hair="messy", hat="beanie", top="hoodie", bottom="trackies", shoes="sneakers", glasses="visor", skin=0xB48CFF, ctop=0x6B3FA0, cbot=0x3A3742, chair=0xE8E2D0),
]
HERO = 0


def _imp(rel):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS, rel + ".glb"))
    return [o for o in bpy.data.objects if o not in before]


def _tint(ob, c):
    me = ob.data
    a = me.color_attributes[0]
    a.name = "Col"
    me.color_attributes.active_color = a
    if c is None:
        return
    t = lib._lin(c)
    for d in a.data:
        r, g, b, al = d.color
        if abs(r - g) < 2e-3 and abs(g - b) < 2e-3:
            d.color = (r * t[0], g * t[1], b * t[2], al)


def _shape(ob, node, shape):
    belly, ty, ly = SHAPES[shape]
    lift = 0.17 * (ly - 1)
    px, _, pz = kit.PIV.get(node, kit.PIV["head"])
    for v in ob.data.vertices:
        x, y, z = v.co
        if node == "torso":
            u = z - pz
            k = 1 + belly * max(0.0, 1 - ((u - 0.12) / 0.3) ** 2)
            v.co = (x * k, y * k, pz + u * ty + lift)
        elif node.startswith("leg"):
            u = z - pz
            v.co = (x, y, pz + (u * ly if u > -0.17 else u - 0.17 * (ly - 1)) + lift)
        else:  # arms, head: ride on the torso
            k = 1 + belly * max(0.0, 1 - ((0.35 - 0.12) / 0.3) ** 2) if node.startswith("arm") else 1
            v.co = (px + (x - px) * 1 + px * (k - 1), y, z + (pz - kit.PIV["torso"][2]) * (ty - 1) + lift)


def assemble(look, dx):
    hat = look.get("hat")
    parts = [("character/body", look["skin"]), ("character/eyes", None), ("character/mouths", None)]
    if look.get("hair"):
        parts.append(("hair/" + look["hair"], look["chair"]))
    if hat:
        parts.append(("hat/" + hat, None))
    if look.get("glasses"):
        parts.append(("clothing/glasses_" + look["glasses"], None))
    parts.append(("clothing/top_" + look["top"], look["ctop"]) if look.get("top") else ("clothing/under_vest", None))
    parts.append(("clothing/bottom_" + look["bottom"], look["cbot"]) if look.get("bottom") else ("clothing/under_boxers", None))
    if look.get("shoes"):
        parts.append(("clothing/shoes_" + look["shoes"], None))
    keep = []
    for rel, tint in parts:
        for o in _imp(rel):
            name = o.name.split(".")[0]
            drop = (o.type != "MESH" or (rel.startswith("character/eyes") and name != "eyes_" + look["eyes"])
                    or (rel.startswith("character/mouths") and name != "mouth_" + look["mouth"])
                    or (name == "head_top" and hat and hat != "visor"))
            if drop:
                bpy.data.objects.remove(o)
                continue
            o.data = o.data.copy()
            o.data.transform(o.matrix_basis)
            o.matrix_basis.identity()
            _tint(o, tint)
            o.data.materials.clear()
            o.data.materials.append(bpy.data.materials["toon"])
            node = "head" if name.startswith(("eyes", "mouth", "head")) else name
            _shape(o, node, look["body"])
            o.data.transform(__import__("mathutils").Matrix.Translation((dx, 0, 0)))
            o.data.shade_smooth()
            keep.append(o)
    return keep


def light(night):
    sc = bpy.context.scene
    sc.world = sc.world or bpy.data.worlds.new("world")
    sc.world.color = (0.05, 0.03, 0.1) if night else (0.55, 0.42, 0.3)
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sc.collection.objects.link(sun)
    sun.data.energy = 0.8 if night else 3.2
    sun.data.color = (0.55, 0.6, 1.0) if night else (1.0, 0.86, 0.66)
    sun.rotation_euler = (math.radians(50), math.radians(12), math.radians(35 if not night else -40))
    out = [sun]
    if night:
        for loc, col in (((-4, -3, 3), (0.25, 1.0, 1.0)), ((4, -3, 3), (1.0, 0.25, 0.75))):
            p = bpy.data.objects.new("lamp", bpy.data.lights.new("lamp", "POINT"))
            sc.collection.objects.link(p)
            p.location, p.data.color, p.data.energy = loc, col, 900
            out.append(p)
    return out


def shot(path, loc, target, lens=50, w=1400, h=520):
    sc = bpy.context.scene
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    cam.data.lens = lens
    cam.location = loc
    cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    sc.camera = cam
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = w, h, 100
    sc.render.film_transparent = False
    sc.view_settings.view_transform = "Standard"
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam)


def run():
    lib.begin()
    step = 1.15
    n = len(LOOKS)
    objs = [assemble(lk, (i - (n - 1) / 2) * step) for i, lk in enumerate(LOOKS)]
    tris = [sum(len(p.vertices) - 2 for o in c for p in o.data.polygons) for c in objs]
    for night in (False,):  # night is judged in game (dev/avatar.html): the toon ramp ignores the world colour here
        lights = light(night)
        tag = "night" if night else "day"
        shot(os.path.join(PV, f"lineup_front_{tag}.png"), (0, -17.5, 1.5), (0, 0, 0.8), lens=50)
        shot(os.path.join(PV, f"lineup_34_{tag}.png"), (8.5, -12.5, 2.8), (0.4, 0, 0.7), lens=50)
        if not night:
            sx = (6 - (n - 1) / 2) * step
            shot(os.path.join(PV, "stripped.png"), (sx + 1.3, -3.0, 1.3), (sx, 0, 0.8), lens=50, w=600, h=600)
            hx = (HERO - (n - 1) / 2) * step
            shot(os.path.join(PV, "hero.png"), (hx + 1.2, -3.1, 1.4), (hx, 0, 0.8), lens=50, w=600, h=600)
        for o in lights:
            bpy.data.objects.remove(o)
    for i, c in enumerate(objs):  # leave the hero, centred
        for o in c:
            if i != HERO:
                bpy.data.objects.remove(o)
            else:
                o.data.transform(__import__("mathutils").Matrix.Translation((-(HERO - (n - 1) / 2) * step, 0, 0)))
    light(False)
    return {"tris": tris}


result = run()
