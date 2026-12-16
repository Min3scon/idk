# Dev-team portraits for the README "Meet the team": every member as a House Money avatar, assembled from the
# exported character GLBs exactly as assets-src/character/lineup.py does it (tinted and body-shaped like
# src/avatar/look-parts.ts), lit with the game's toon ramp, head and shoulders on a rounded tile per team group.
# Writes docs/team/<key>.png (384x384, under 90 KB). Roster: names and jobs live in the README.
#   blender --background --factory-startup --python tools/team-portraits.py [-- key key ...]
import math
import os
import struct
import sys
import tempfile
import zlib

import bpy
import numpy as np
from mathutils import Matrix, Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LINEUP = os.path.join(ROOT, "assets-src", "character", "lineup.py")
g = {"__file__": LINEUP, "__name__": "lineup"}
exec(compile(open(LINEUP, encoding="utf-8").read().replace("\nresult = run()", "\n"), LINEUP, "exec"), g)
kit, lib = g["kit"], g["lib"]
OUT = os.path.join(ROOT, "docs", "team")
SIZE = 384

_imp0 = g["_imp"]


def _imp(rel):  # tag every imported object with its GLB so hats and glasses can be found after assembly
    obs = _imp0(rel)
    for o in obs:
        o["src"] = rel
    return obs


g["_imp"] = _imp

GROUPS = {  # soft tile colour (top, bottom) per team group
    "lead": (0xFFF1CF, 0xFFD58A), "review": (0xEEE6FF, 0xC9B8F2), "eng": (0xE2F8EF, 0xA6E2CC),
    "art": (0xFFE6EE, 0xFFB8CF), "ship": (0xE4F1FF, 0xA9D0FA)}
B = dict(bottom="jeans", cbot=0x4A6A9A, shoes="sneakers")
# body bean/tall/round; eyes dot shiny sleepy angry wide star; mouth smile grin flat open smirk gap;
# held: a handheld GLB in the right hand (no weapons); hatc: hat repainted like the game's police caps.
TEAM = {
    "producer": dict(g="lead", body="bean", eyes="shiny", mouth="smile", hair="afro", chair=0x1D1A22, top="shirt",
                     ctop=0x2FA79B, skin=0x8D5A3B, held="phone"),
    "director": dict(g="lead", body="tall", eyes="dot", mouth="smirk", hair="quiff", chair=0x3B2418, hat="tophat",
                     top="suit", ctop=0xD7263D, skin=0xF1B98A, held="cashbag"),
    "techlead": dict(g="lead", body="bean", eyes="dot", mouth="smile", hair="messy", chair=0x1D1A22, glasses="round",
                     top="shirt", ctop=0x26346B, skin=0xC98A5E),
    "safety": dict(g="review", body="round", eyes="shiny", mouth="smile", hair="quiff", chair=0x3B2418, top="puffer",
                   ctop=0xE0772B, skin=0xFFD8B8),
    "advocate": dict(g="review", body="bean", eyes="shiny", mouth="grin", hair="bob", chair=0xC9762E, hat="beanie",
                     hatc=0x2FA79B, top="tee", ctop=0xFF6B8B, skin=0xF1B98A, held="phone"),
    "vehicles": dict(g="eng", body="round", eyes="wide", mouth="grin", hair="messy", chair=0x6B3B22, hat="cap",
                     hatc=0xD7263D, top="tee", ctop=0xFFD23F, skin=0xE0A47A),
    "ai": dict(g="eng", body="tall", eyes="dot", mouth="smirk", hair="buzz", chair=0x1D1A22, hat="cap", hatc=0x26346B,
               glasses="shades", top="shirt", ctop=0x3B7DD8, skin=0x6E4530),
    "combat": dict(g="eng", body="bean", eyes="angry", mouth="smirk", hair="mohawk", chair=0xFF6FB0, glasses="visor",
                   top="tank", ctop=0x3A3742, skin=0xB07850),
    "world": dict(g="eng", body="bean", eyes="wide", mouth="open", hair="messy", chair=0x1D1A22, hat="cowboy",
                  top="tee", ctop=0x6B3FA0, skin=0xA86E48, held="potion"),
    "network": dict(g="eng", body="tall", eyes="sleepy", mouth="flat", hair="messy", chair=0xF2D27A, hat="beanie",
                    hatc=0xE6B43C, top="hoodie", ctop=0x26346B, skin=0xFFD8B8),
    "art": dict(g="art", body="bean", eyes="star", mouth="smile", hair="bob", chair=0x1D1A22, top="hoodie",
                ctop=0x8FE0C0, skin=0xF3CFA8),
    "perf": dict(g="eng", body="bean", eyes="shiny", mouth="gap", hair="ponytail", chair=0xF2D27A, hat="visor",
                 hatc=0x2FA79B, top="tank", ctop=0xFF6B8B, skin=0xF1B98A),
    "qa": dict(g="ship", body="round", eyes="wide", mouth="smile", hair="afro", chair=0xE8E2D0, glasses="round",
               top="shirt", ctop=0x6B3FA0, skin=0x5E3A26, held="phone"),
    "release": dict(g="ship", body="bean", eyes="star", mouth="grin", hair="quiff", chair=0x1D1A22, hat="party",
                    top="puffer", ctop=0xD7263D, skin=0xB98058),
}
ARM = (-1.25, -0.25)  # right arm raised forward / swung in (radians) when holding something


def _verts(obs):
    return np.array([tuple(v.co) for o in obs for v in o.data.vertices])


def _move(obs, m):
    for o in obs:
        o.data.transform(m)


def _paint(o, c):
    """Recolour like look-parts.ts paint: white details stay, near-black go half tint, the rest take the tint."""
    t = lib._lin(c)
    for d in o.data.color_attributes["Col"].data:
        r, gg, b, a = d.color
        lum = 0.3 * r + 0.59 * gg + 0.11 * b
        k = 0 if lum > 0.6 else 0.5 if lum < 0.05 else 1
        if k:
            d.color = (t[0] * k, t[1] * k, t[2] * k, a)


def build(look):
    lib.begin()
    obs = g["assemble"]({**B, **look}, 0.0)
    src = lambda p: [o for o in obs if o.get("src", "").startswith(p)]  # noqa: E731
    if look.get("hatc"):
        for o in src("hat/"):
            _paint(o, look["hatc"])
    gl = src("clothing/glasses")
    if gl:  # glasses sit on whichever eyes the look has (look-parts.ts lift)
        ez, gz = (_verts(x)[:, 2] for x in ([o for o in obs if o.name.startswith("eyes_")], gl))
        _move(gl, Matrix.Translation((0, 0, (ez.min() + ez.max() - gz.min() - gz.max()) / 2)))
        for o in gl:  # tuck the temple arms into the head: their tips poke out past the cheeks in a 3/4 view
            for v in o.data.vertices:
                v.co.x *= 1 - 0.1 * kit.sstep(0.2, 0.46, abs(v.co.x))
    belly, ty, ly = g["SHAPES"][look["body"]]
    if look.get("held"):
        k = 1 + belly * max(0.0, 1 - ((0.35 - 0.12) / 0.3) ** 2)
        piv = Vector((kit.PIV["arm_r"][0] * k, 0, 0.25 + 0.35 * ty + 0.17 * (ly - 1)))
        rot = Matrix.Rotation(ARM[0], 4, "X") @ Matrix.Rotation(-ARM[1], 4, "Y")
        pose = Matrix.Translation(piv) @ rot @ Matrix.Translation(-piv)
        _move([o for o in obs if o.name.split(".")[0] == "arm_r"], pose)
        hand = pose @ (piv + Vector((0, 0, -0.32)))
        held = _imp0("handheld/" + look["held"])
        grip = next((o.matrix_world.translation.copy() for o in held if o.name.startswith("grip")), Vector())
        for o in list(held):
            if o.type != "MESH":
                bpy.data.objects.remove(o)
                held.remove(o)
                continue
            o.data = o.data.copy()
            o.data.transform(Matrix.Translation(hand + Vector((0, -0.06, 0.02))) @ Matrix.Rotation(math.radians(24), 4, "Z")
                             @ Matrix.Translation(-grip) @ o.matrix_world)
            o.matrix_basis.identity()
            g["_tint"](o, None)
            o.data.materials.clear()
            o.data.materials.append(bpy.data.materials["toon"])
            o.data.shade_smooth()
        obs += held
    for o in obs:  # the imported custom normals shade faceted here; the GLB's shared vertices give the smooth game look
        for a in ("custom_normal", "sharp_edge"):
            if a in o.data.attributes:
                o.data.attributes.remove(o.data.attributes[a])
    head_z = 0.25 + 0.38 * ty + 0.17 * (ly - 1)  # the head pivot after body shaping
    return obs, head_z


def shoot(path, head_z):
    sc = bpy.context.scene
    for o in g["light"](False):  # no self-shadow: EEVEE shadow terminators facet the low-poly heads
        o.data.use_shadow = False
    sc.world.color = (0, 0, 0)  # EEVEE's occluded world light blotches low-poly faces; flat fill instead, like the game's ambient
    fill = bpy.data.objects.new("fill", bpy.data.lights.new("fill", "SUN"))
    sc.collection.objects.link(fill)
    fill.data.energy, fill.data.use_shadow, fill.data.color = 1.2, False, (0.85, 0.9, 1.0)
    fill.rotation_euler = (math.radians(80), 0, math.radians(-30))
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 1.75
    look_at = Vector((0, 0, head_z + 0.45))
    yaw, pitch, dist = math.radians(24), math.radians(7), 8.0
    cam.location = look_at + dist * Vector((math.sin(yaw) * math.cos(pitch), -math.cos(yaw) * math.cos(pitch), math.sin(pitch)))
    cam.rotation_euler = (look_at - cam.location).to_track_quat("-Z", "Y").to_euler()
    sc.camera = cam
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x = sc.render.resolution_y = SIZE
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = True
    sc.view_settings.view_transform = "Standard"
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA"
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


def _srgb(c):
    return np.array([(c >> 16) & 255, (c >> 8) & 255, c & 255], float) / 255


def tile(fg, group):
    """Character (straight-alpha RGBA, top row first) over a rounded gradient tile; corners stay transparent."""
    top, bot = (_srgb(c) for c in GROUPS[group])
    n = SIZE
    y, x = np.mgrid[0:n, 0:n] + 0.5
    t = (y / n)[..., None]
    bg = top * (1 - t) + bot * t
    glow = np.exp(-(((x - n * 0.5) / (n * 0.42)) ** 2 + ((y - n * 0.36) / (n * 0.42)) ** 2))[..., None]
    bg = bg + (1 - bg) * 0.45 * glow  # soft light behind the head
    r = n * 0.16
    dx, dy = np.maximum(np.abs(x - n / 2) - (n / 2 - r), 0), np.maximum(np.abs(y - n / 2) - (n / 2 - r), 0)
    mask = np.clip(r - np.hypot(dx, dy) + 0.5, 0, 1)
    a = fg[..., 3:4]
    rgb = fg[..., :3] * a + bg * (1 - a)
    return np.concatenate([rgb, mask[..., None]], -1)


def write_png(path, img):
    """RGBA uint8 PNG with per-row filter choice (libpng's min-sum heuristic), zlib level 9."""
    a = np.round(np.clip(img, 0, 1) * 255).astype(np.uint8)
    h, w, _ = a.shape
    cur = a.reshape(h, -1).astype(np.int16)
    up = np.vstack([np.zeros((1, w * 4), np.int16), cur[:-1]])
    left = np.hstack([np.zeros((h, 4), np.int16), cur[:, :-4]])
    ul = np.hstack([np.zeros((h, 4), np.int16), up[:, :-4]])
    p = left + up - ul
    pa, pb, pc = np.abs(p - left), np.abs(p - up), np.abs(p - ul)
    paeth = np.where((pa <= pb) & (pa <= pc), left, np.where(pb <= pc, up, ul))
    cands = [cur, cur - left, cur - up, cur - (left + up) // 2, cur - paeth]
    cands = [(c & 255).astype(np.uint8) for c in cands]
    score = np.stack([np.abs(c.astype(np.int8).astype(np.int16)).sum(1) for c in cands])
    best = score.argmin(0)
    raw = b"".join(bytes([f]) + cands[f][i].tobytes() for i, f in enumerate(best))

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
                + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def run(keys):
    os.makedirs(OUT, exist_ok=True)
    tmp = os.path.join(tempfile.gettempdir(), "team-portrait.png")
    out = {}
    for key in keys:
        look = TEAM[key]
        obs, head_z = build(look)
        shoot(tmp, head_z)
        im = bpy.data.images.load(tmp)
        fg = np.array(im.pixels[:], dtype=float).reshape(SIZE, SIZE, 4)[::-1]  # Blender rows are bottom-up
        bpy.data.images.remove(im)
        path = os.path.join(OUT, key + ".png")
        img = tile(fg, look["g"])
        write_png(path, img)
        chk = bpy.data.images.load(path)  # self-check: the hand-rolled PNG decodes to what was meant, under the README budget
        back = np.array(chk.pixels[:]).reshape(SIZE, SIZE, 4)[::-1]
        bpy.data.images.remove(chk)
        err = np.abs(back - np.round(np.clip(img, 0, 1) * 255) / 255)[img[..., 3] == 1].max()
        assert err < 0.003 and os.path.getsize(path) < 90 * 1024, (key, err, os.path.getsize(path))
        out[key] = (round(os.path.getsize(path) / 1024, 1), round(float(_verts(obs)[:, 2].max()), 3))
        print("portrait", key, out[key], flush=True)
    return out


argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
assert all(k in TEAM for k in argv), argv
print(run(argv or list(TEAM)))
