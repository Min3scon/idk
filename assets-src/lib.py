"""Shared helpers for Lucky Lobby model build scripts (run inside Blender through the MCP).

Style: "Toybox Neon" (Jack approved): chunky toy shapes, fat bevels, flat toon colours, warm
golden-hour days, purple/teal neon nights, slightly squashed and bouncy.

How a model is made: closed primitives (bevelled boxes, cylinders, lathed profiles, extruded
silhouettes) shaped with real modelling ops (bevel, bisect loop cuts, boolean cut-ins, subdivision,
decimate, remesh) then boolean-UNIONED per node into one clean shell, cleaned (merge by distance,
delete loose, normals outside), checked (non-manifold, islands, tris) and exported.

Conventions (docs/spec/assets.md): metres, Blender Z up, model front faces Blender -Y (glTF +Z).
Colour lives in one byte colour attribute `Col` (corner domain, written linear, exported as
COLOR_0); every mesh carries the three material slots toon, glow, glass.
"""
import math
import os

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MATS = ("toon", "glow", "glass", "tint")  # tint: toon whose vertex colour is a shade the game multiplies by a per-building colour

PAL = {
    "cream": 0xF2E3C2, "paper": 0xFFF6E0, "white": 0xF7F3EA, "ink": 0x23202B, "charcoal": 0x3A3742,
    "grey": 0x8D8C96, "steel": 0xB9C0CC, "chrome": 0xDCE3EC,
    "orange": 0xE0772B, "rust": 0x9C4A22, "brown": 0x6E4328, "wood": 0xB0763E, "darkwood": 0x5A3420,
    "mustard": 0xE6B43C, "yellow": 0xFFD23F, "red": 0xD7263D, "pink": 0xFF6FB0, "salmon": 0xF08A7A,
    "teal": 0x2FA79B, "darkteal": 0x1C6B66, "mint": 0x8FE0C0, "blue": 0x3B7DD8, "navy": 0x26346B,
    "purple": 0x6B3FA0, "lilac": 0xB89BE6, "green": 0x4CAF50, "olive": 0x7C8A3A, "lime": 0xA6E34A,
    "skin": 0xF1B98A, "tape": 0xD9D2B5, "denim": 0x4A6A9A, "tan": 0xC9A27A,
    # glow colours
    "lamp": 0xFFE7A0, "neon_green": 0x7DFF5C, "neon_pink": 0xFF3FBF, "neon_cyan": 0x3FF6FF, "screen": 0x9FE8FF,
    "glass": 0xBFE6F2,
}


def _lin(c):
    """Hex or palette name -> linear RGBA floats."""
    if isinstance(c, str):
        c = PAL[c]
    out = []
    for s in ((c >> 16) & 255, (c >> 8) & 255, c & 255):
        s /= 255.0
        out.append(s / 12.92 if s <= 0.04045 else ((s + 0.055) / 1.055) ** 2.4)
    return out + [1.0]


# ---------------------------------------------------------------- scene

def begin():
    """Empty the scene and every datablock so models never leak into each other."""
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.cameras, bpy.data.lights,
                 bpy.data.curves, bpy.data.images, bpy.data.collections):
        for d in list(coll):
            coll.remove(d)
    _materials()


def _materials():
    """toon/glow/glass. Node trees only matter for previews (game swaps by name); toon is a 3-band ramp."""
    for name in MATS:
        m = bpy.data.materials.new(name)
        m.use_backface_culling = True  # single-sided like the game: see into rooms from outside
        try:
            m.use_nodes = True
        except Exception:
            pass
        nt = m.node_tree
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        col = nt.nodes.new("ShaderNodeVertexColor")
        col.layer_name = "Col"
        em = nt.nodes.new("ShaderNodeEmission")
        if name in ("toon", "tint"):
            dif = nt.nodes.new("ShaderNodeBsdfDiffuse")
            s2r = nt.nodes.new("ShaderNodeShaderToRGB")
            ramp = nt.nodes.new("ShaderNodeValToRGB")
            cr = ramp.color_ramp
            cr.interpolation = "CONSTANT"
            cr.elements[0].position, cr.elements[0].color = 0.0, (0.42, 0.40, 0.52, 1)
            cr.elements[1].position, cr.elements[1].color = 0.12, (0.72, 0.71, 0.78, 1)
            hi = cr.elements.new(0.45)
            hi.color = (1, 1, 1, 1)
            mul = nt.nodes.new("ShaderNodeVectorMath")
            mul.operation = "MULTIPLY"
            nt.links.new(dif.outputs[0], s2r.inputs[0])
            nt.links.new(s2r.outputs[0], ramp.inputs[0])
            nt.links.new(ramp.outputs[0], mul.inputs[0])
            nt.links.new(col.outputs[0], mul.inputs[1])
            if name == "tint":  # previews show tint parts in a sample wall colour
                t = nt.nodes.new("ShaderNodeVectorMath")
                t.operation = "MULTIPLY"
                t.inputs[1].default_value = _lin("salmon")[:3]
                nt.links.new(mul.outputs[0], t.inputs[0])
                mul = t
            nt.links.new(mul.outputs[0], em.inputs[0])
            nt.links.new(em.outputs[0], out.inputs[0])
        elif name == "glow":
            em.inputs[1].default_value = 1.6
            nt.links.new(col.outputs[0], em.inputs[0])
            nt.links.new(em.outputs[0], out.inputs[0])
        else:
            tr = nt.nodes.new("ShaderNodeBsdfTransparent")
            mix = nt.nodes.new("ShaderNodeMixShader")
            mix.inputs[0].default_value = 0.55
            nt.links.new(col.outputs[0], em.inputs[0])
            nt.links.new(em.outputs[0], mix.inputs[1])
            nt.links.new(tr.outputs[0], mix.inputs[2])
            nt.links.new(mix.outputs[0], out.inputs[0])


# ---------------------------------------------------------------- primitives (all closed solids)

def _matrix(loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    r = Euler([math.radians(a) for a in rot]).to_matrix().to_4x4()
    return Matrix.Translation(Vector(loc)) @ r @ Matrix.Diagonal(Vector(scale)).to_4x4()


def _obj(bm, color, mat="toon", name="part"):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    for m in MATS:
        me.materials.append(bpy.data.materials[m])
    me.polygons.foreach_set("material_index", [MATS.index(mat)] * len(me.polygons))
    ob["mat"] = mat
    paint(ob, color)
    return ob


def paint(ob, color, where=None):
    """Colour a part. where(centre, normal) -> bool limits it to some faces (world space): painted
    panels, stripes and rust live in the surface itself instead of as separate geometry."""
    me = ob.data
    a = me.color_attributes.get("Col") or me.color_attributes.new("Col", "BYTE_COLOR", "CORNER")
    me.color_attributes.active_color = a
    c = _lin(color)
    if where is None:
        a.data.foreach_set("color", c * len(me.loops))
        return ob
    mw = ob.matrix_world
    nm = mw.to_3x3().inverted().transposed()
    for p in me.polygons:
        if where(mw @ p.center, (nm @ p.normal).normalized()):
            for li in p.loop_indices:
                a.data[li].color = c
    return ob


def slice(ob, axis, values):
    """Loop cuts: bisect the part with planes perpendicular to axis (0/1/2) at world values."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    no = Vector([1 if i == axis else 0 for i in range(3)])
    for v in values:
        co = Vector([v if i == axis else 0 for i in range(3)]) - ob.location
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-5, plane_co=co, plane_no=no)
    bm.to_mesh(ob.data)
    bm.free()
    return ob


def _bevel(bm, width, seg, edges=None):
    if width <= 0 or seg <= 0:
        return
    edges = bm.edges[:] if edges is None else edges
    bmesh.ops.bevel(bm, geom=list({v for e in edges for v in e.verts}) + list(edges), offset=width,
                    offset_type="OFFSET", segments=seg, profile=0.5, affect="EDGES", clamp_overlap=True)


def box(size, loc=(0, 0, 0), color="cream", mat="toon", bevel=0.02, seg=1, rot=(0, 0, 0)):
    """Bevelled box. size = full extents (x, y, z)."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    _bevel(bm, min(bevel, min(size) * 0.45), seg)
    bmesh.ops.transform(bm, matrix=_matrix(loc, rot), verts=bm.verts)
    return _obj(bm, color, mat)


def plate(w, h, loc, color, rot=(90, 0, 0), mat="toon", depth=0.012):
    """Solid slab w x h whose top face sits at loc (normal = local Z, facing -Y by default) and which
    reaches `depth` back into the surface: once node() unions it, it is an embossed panel (sticker,
    key, screen) that is part of the shell, never a loose plane."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector((w, h, depth)), verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector((0, 0, -depth / 2)), verts=bm.verts)
    bmesh.ops.transform(bm, matrix=_matrix(loc, rot), verts=bm.verts)
    return _obj(bm, color, mat)


def cyl(r, depth, loc=(0, 0, 0), color="grey", mat="toon", seg=8, bevel=0.0, bseg=1, rot=(0, 0, 0), r2=None):
    """Cylinder/cone along local Z, rounded rims when bevel > 0."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r,
                          radius2=r if r2 is None else r2, depth=depth)
    if bevel > 0:
        rim = [e for e in bm.edges if any(abs(f.normal.z) > 0.9 for f in e.link_faces)]
        _bevel(bm, min(bevel, depth * 0.45), bseg, rim)
    bmesh.ops.transform(bm, matrix=_matrix(loc, rot), verts=bm.verts)
    return _obj(bm, color, mat)


def ball(r, loc=(0, 0, 0), color="red", mat="toon", seg=8, rings=5, scale=(1, 1, 1), rot=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=r)
    bmesh.ops.transform(bm, matrix=_matrix(loc, rot, scale), verts=bm.verts)
    return _obj(bm, color, mat)


def lathe(profile, loc=(0, 0, 0), color="grey", mat="toon", seg=8, rot=(0, 0, 0), scale=(1, 1, 1), loop=False):
    """Revolve [(radius, z), ...] (bottom to top) around local Z. r == 0 ends close to a point,
    r > 0 ends get a flat cap; loop=True joins the last ring back to the first (closed profile: bands)."""
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        if r <= 1e-6:
            rings.append([bm.verts.new((0, 0, z))])
        else:
            rings.append([bm.verts.new((r * math.cos(2 * math.pi * i / seg), r * math.sin(2 * math.pi * i / seg), z))
                          for i in range(seg)])
    for a, b in zip(rings, rings[1:] + (rings[:1] if loop else [])):
        for i in range(seg):
            j = (i + 1) % seg
            if len(a) == 1:
                bm.faces.new((a[0], b[i], b[j]))
            elif len(b) == 1:
                bm.faces.new((a[i], a[j], b[0]))
            else:
                bm.faces.new((a[i], a[j], b[j], b[i]))
    if not loop and len(rings[0]) > 1:
        bm.faces.new(list(reversed(rings[0])))
    if not loop and len(rings[-1]) > 1:
        bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.transform(bm, matrix=_matrix(loc, rot, scale), verts=bm.verts)
    return _obj(bm, color, mat)


def prism(points, thick, loc=(0, 0, 0), color="charcoal", mat="toon", bevel=0.01, rot=(0, 0, 0)):
    """Extrude a side silhouette. points = [(fwd, up), ...] (fwd is Blender -Y), thickness along X."""
    bm = bmesh.new()
    a = [bm.verts.new((-thick / 2, -f, u)) for f, u in points]
    b = [bm.verts.new((thick / 2, -f, u)) for f, u in points]
    bm.faces.new(a)
    bm.faces.new(list(reversed(b)))
    n = len(points)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((a[i], b[i], b[j], a[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    _bevel(bm, bevel, 1)
    bmesh.ops.transform(bm, matrix=_matrix(loc, rot), verts=bm.verts)
    return _obj(bm, color, mat)


def rod(p0, p1, r=0.01, color="steel", seg=6, mat="toon", over=0.0):
    """Cylinder from p0 to p1 (world points), lengthened by `over` at both ends so it sinks into what it joins."""
    a, b = Vector(p0), Vector(p1)
    d = b - a
    ob = cyl(r, d.length + 2 * over, (0, 0, 0), color, mat, seg=seg)
    ob.data.transform(Matrix.Translation((a + b) / 2) @ d.to_track_quat("Z", "Y").to_matrix().to_4x4())
    return ob


def conform(ob, target, proud=0.004, d=(0, 1, 0)):
    """Lay a decal extruded along d (front face towards -d) onto target's surface: each vertex keeps its depth
    behind the decal's front face and the front face ends `proud` in front of the surface, so a sticker on a
    curved bag curves with it and never floats. Both objects unparented, before node()."""
    d = Vector(d).normalized()
    front = min(v.co.dot(d) for v in ob.data.vertices)
    for v in ob.data.vertices:
        ok, loc, _, _ = target.ray_cast(v.co - d * 5, d)
        if ok:
            v.co += d * (loc.dot(d) - proud - front)
    ob.data.update()
    return ob


def text(s, size, loc, color, rot=(90, 0, 0), depth=0.01, mat="toon"):
    """Low-res extruded (closed) text, default reads from -Y. Sink it into a surface to emboss it."""
    cu = bpy.data.curves.new("txt", "FONT")
    cu.body, cu.size, cu.extrude, cu.resolution_u = s, size, max(depth, 0.002) / 2, 1
    cu.align_x, cu.align_y = "CENTER", "CENTER"
    tmp = bpy.data.objects.new("txt", cu)
    bpy.context.scene.collection.objects.link(tmp)
    tmp.matrix_world = _matrix(loc, rot)
    bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(tmp.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    mw = tmp.matrix_world.copy()
    bpy.data.objects.remove(tmp)
    bm = bmesh.new()
    bm.from_mesh(me)
    bpy.data.meshes.remove(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.transform(bm, matrix=mw, verts=bm.verts)
    return _obj(bm, color, mat)


# ---------------------------------------------------------------- modelling ops

def mod(ob, kind, **props):
    """Add a modifier (SUBSURF, DECIMATE, REMESH, SOLIDIFY, BOOLEAN, SHRINKWRAP, ...) and apply it."""
    m = ob.modifiers.new("m", kind)
    for k, v in props.items():
        setattr(m, k, v)
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    old = ob.data
    ob.modifiers.clear()
    ob.data = me
    bpy.data.meshes.remove(old)
    return ob


def cut(targets, cutter):
    """Boolean-subtract cutter from each target (exact); the new faces take the cutter's colour/material."""
    for t in targets:
        mod(t, "BOOLEAN", object=cutter, operation="DIFFERENCE", solver="EXACT")
    bpy.data.objects.remove(cutter)
    return targets


def soft(ob, levels=1, ratio=None):
    """Subdivision surface (applied) for organic shapes, then optional collapse-decimate to budget."""
    mod(ob, "SUBSURF", levels=levels, render_levels=levels)
    if ratio:
        mod(ob, "DECIMATE", decimate_type="COLLAPSE", ratio=ratio)
    return ob


def clean(ob, recalc=True):
    """Cleanup pass: merge by distance, delete loose verts/edges, normals outside. Stores the
    non-manifold edge count and the number of separate islands on the object for the report."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.delete(bm, geom=[e for e in bm.edges if not e.link_faces], context="EDGES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    if recalc:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.faces.ensure_lookup_table()
    ob["nonmanifold"] = sum(1 for e in bm.edges if not e.is_manifold)
    seen, islands = set(), 0
    for f in bm.faces:
        if f.index in seen:
            continue
        islands += 1
        stack = [f]
        seen.add(f.index)
        while stack:
            for e in stack.pop().edges:
                for g in e.link_faces:
                    if g.index not in seen:
                        seen.add(g.index)
                        stack.append(g)
    ob["islands"] = islands
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.validate(clean_customdata=False)
    return ob


def node(name, parts, pivot=None, smooth_angle=50, extra=()):
    """Boolean-union the solid parts into one clean shell (no hidden faces inside), join glass parts
    unmerged (so whatever sits inside the glass survives) plus `extra` parts (e.g. an inward-facing room
    shell, which booleans would treat as inside-out), clean, smooth-by-angle + weighted normals.
    The origin goes to pivot (hinges, grips), else the world origin."""
    parts = [p for p in parts if p is not None]
    solid = [p for p in parts if p.get("mat") != "glass"]
    glass = [p for p in parts if p.get("mat") == "glass"] + list(extra)
    base = solid[0]
    if len(solid) > 1:
        coll = bpy.data.collections.new("ops")
        bpy.context.scene.collection.children.link(coll)
        for p in solid[1:]:
            coll.objects.link(p)
        mod(base, "BOOLEAN", operation="UNION", solver="EXACT", operand_type="COLLECTION", collection=coll,
            use_hole_tolerant=True)
        for p in solid[1:]:
            bpy.data.objects.remove(p)
        bpy.data.collections.remove(coll)
    clean(base)
    if glass:
        objs = [base] + glass
        with bpy.context.temp_override(active_object=base, object=base, selected_objects=objs,
                                       selected_editable_objects=objs):
            bpy.ops.object.join()
    base.name = base.data.name = name
    clean(base, recalc=False)  # keep the extras' own winding (inward room shells)
    me = base.data
    me.shade_smooth()
    me.set_sharp_from_angle(angle=math.radians(smooth_angle))
    mod(base, "WEIGHTED_NORMAL", keep_sharp=True)
    if pivot is not None:
        me = base.data
        me.transform(Matrix.Translation(-Vector(pivot)))
        base.location = pivot
    base.data.name = name
    return base


def mend(ob, dissolve=0.0):
    """Make a union result watertight (same as character/kit.py): dissolve slivers, weld near-doubles, fill open
    seams, drop fins where 3+ faces share an edge and re-fill. dissolve = degrees: also merge the flat splits
    booleans leave (colour and material borders kept) to win back triangles."""
    def fill(bm):
        new = bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)["faces"]
        if new:
            bmesh.ops.triangulate(bm, faces=new)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    if dissolve:
        col = bm.loops.layers.color.get("Col")
        for e in bm.edges:
            if len(e.link_faces) == 2:
                a, b = e.link_faces
                e.seam = a.material_index != b.material_index or bool(col and tuple(a.loops[0][col]) != tuple(b.loops[0][col]))
        bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(dissolve), use_dissolve_boundaries=False, verts=bm.verts,
                                 edges=bm.edges, delimit={"SEAM", "MATERIAL"})
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges[:], dist=2e-4)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-4)
    fill(bm)
    for _ in range(4):
        fins = {f for e in bm.edges if len(e.link_faces) > 2 for f in e.link_faces}
        if not fins:
            break
        bmesh.ops.delete(bm, geom=list(fins), context="FACES")
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
        fill(bm)
    bm.to_mesh(ob.data)
    bm.free()
    clean(ob, recalc=False)
    if dissolve:  # faces changed: smooth again like node()
        ob.data.shade_smooth()
        ob.data.set_sharp_from_angle(angle=math.radians(50))
        mod(ob, "WEIGHTED_NORMAL", keep_sharp=True)
    return ob


def empty(name, loc=(0, 0, 0), parent=None):
    e = bpy.data.objects.new(name, None)
    e.empty_display_size = 0.05
    bpy.context.scene.collection.objects.link(e)
    e.location = loc
    if parent is not None:
        e.parent = parent
        e.location = Vector(loc) - parent.location
    return e


# ---------------------------------------------------------------- check, export, previews

def check(need=()):
    """Gate run before export: tris, non-manifold edges, islands per node, named nodes, bbox."""
    bpy.context.view_layer.update()  # fresh matrix_world after pivot moves
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    pts = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
    names = {o.name for o in bpy.data.objects}
    return {
        "tris": sum(len(p.vertices) - 2 for o in meshes for p in o.data.polygons),
        "nonmanifold": {o.name: o.get("nonmanifold", -1) for o in meshes},
        "islands": {o.name: o.get("islands", -1) for o in meshes},
        "missing": [n for n in need if n not in names],
        "strays": sorted(n for n in names if n.startswith(("part", "txt", "cam", "sun"))),
        "bbox": [[round(min(p[i] for p in pts), 2) for i in range(3)], [round(max(p[i] for p in pts), 2) for i in range(3)]],
    }


def export(cat, name):
    path = os.path.join(ROOT, "public", "models", cat, name + ".glb")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=False, export_yup=True, export_apply=True,
        export_texcoords=False, export_normals=True, export_tangents=False, export_materials="EXPORT",
        export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_attributes=False,
        export_extras=False, export_cameras=False, export_lights=False, export_animations=False,
        export_skins=False, export_morph=False, export_image_format="NONE")
    quantize(path)
    return path


def quantize(path):
    """Shrink a GLB in place (KHR_mesh_quantization, read natively by three's GLTFLoader): POSITION ->
    SHORT millimetres (mesh nodes get scale 0.001), NORMAL -> normalized BYTE, COLOR_0 -> normalized
    UNSIGNED_BYTE. Roughly halves vertex data. Mesh nodes must not have children (ours never do)."""
    import json
    import struct
    data = open(path, "rb").read()
    jl = struct.unpack_from("<I", data, 12)[0]
    j = json.loads(data[20:20 + jl])
    binb = data[20 + jl + 8:20 + jl + 8 + struct.unpack_from("<I", data, 20 + jl)[0]]
    kind = {}
    for m in j["meshes"]:
        for p in m["primitives"]:
            kind[p["attributes"].get("NORMAL", -1)] = "n"
            kind[p["attributes"].get("COLOR_0", -1)] = "c"
            kind[p["attributes"].get("POSITION", -1)] = "p"
    dt = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
    ncomp = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
    out, views = bytearray(), []
    for i, acc in enumerate(j["accessors"]):
        bv = j["bufferViews"][acc["bufferView"]]
        n = ncomp[acc["type"]]
        arr = np.frombuffer(binb, dt[acc["componentType"]], acc["count"] * n,
                            bv.get("byteOffset", 0) + acc.get("byteOffset", 0)).reshape(acc["count"], n)
        view = {"buffer": 0}
        if "target" in bv:
            view["target"] = bv["target"]
        if kind.get(i) == "n":
            arr = np.concatenate([np.round(arr * 127), np.zeros((len(arr), 1))], 1).astype(np.int8)
            acc.update(componentType=5120, normalized=True)
            view["byteStride"] = 4
        elif kind.get(i) == "p":
            q = np.round(arr * 1000)
            assert np.abs(q).max() < 32767, "model larger than +-32 m"
            arr = np.concatenate([q, np.zeros((len(q), 1))], 1).astype(np.int16)
            acc.update(componentType=5122, min=q.min(0).tolist(), max=q.max(0).tolist())
            view["byteStride"] = 8
        elif kind.get(i) == "c":
            src = 65535.0 if acc["componentType"] == 5123 else 1.0
            arr = np.round(arr / src * 255).astype(np.uint8)
            acc.update(componentType=5121, normalized=True)
        acc["bufferView"], acc["byteOffset"] = len(views), 0
        out += bytes(1) * (-len(out) % 4)
        view.update(byteOffset=len(out), byteLength=arr.nbytes)
        out += arr.tobytes()
        views.append(view)
    out += bytes(1) * (-len(out) % 4)
    j["bufferViews"], j["buffers"] = views, [{"byteLength": len(out)}]
    for nd in j["nodes"]:
        if "mesh" in nd:
            assert "children" not in nd
            nd["scale"] = [v * 0.001 for v in nd.get("scale", [1, 1, 1])]
    for k in ("extensionsUsed", "extensionsRequired"):
        j[k] = sorted(set(j.get(k, [])) | {"KHR_mesh_quantization"})
    js = json.dumps(j, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    glb = struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(out))
    glb += struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(out), 0x004E4942) + bytes(out)
    open(path, "wb").write(glb)


def _render(out, view, zoom):
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    pts = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
    lo = Vector([min(p[i] for p in pts) for i in range(3)])
    hi = Vector([max(p[i] for p in pts) for i in range(3)])
    c, r = (lo + hi) / 2, (hi - lo).length / 2
    d = Vector(view).normalized()
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    bpy.context.scene.collection.objects.link(cam)
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 2.05 * r / zoom
    cam.data.clip_end = 1000
    cam.location = c + d * (r * 4 + 1)
    cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
    sc = bpy.context.scene
    sc.camera = cam
    sc.render.filepath = out
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam)


def preview(name, view=(0.9, -1.4, 0.8), zoom=1.0):
    """Main 256x256 preview (assets-src/previews/<name>.png) + two more angles in previews/_views/."""
    sc = bpy.context.scene
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sc.collection.objects.link(sun)
    sun.data.energy = 3.0
    sun.rotation_euler = (math.radians(40), math.radians(10), math.radians(30))
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x = sc.render.resolution_y = 256
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = False
    sc.render.image_settings.file_format = "PNG"
    sc.view_settings.view_transform = "Standard"
    if sc.world is None:
        sc.world = bpy.data.worlds.new("world")
    sc.world.color = (0.16, 0.13, 0.22)
    try:
        sc.world.use_nodes = False
    except Exception:
        pass
    try:
        sc.eevee.taa_render_samples = 16
    except Exception:
        pass
    pv = os.path.join(ROOT, "assets-src", "previews")
    os.makedirs(os.path.join(pv, "_views"), exist_ok=True)
    x, y, z = view
    _render(os.path.join(pv, name + ".png"), view, zoom)
    _render(os.path.join(pv, "_views", name + "_2.png"), (-x, -y, z), zoom)
    _render(os.path.join(pv, "_views", name + "_3.png"), (-y * 0.3 + 0.01, x * 0.3, 1.0), zoom)
    bpy.data.objects.remove(sun)


def finish(cat, name, view=(0.9, -1.4, 0.8), zoom=1.0, need=("grip",)):
    """Check gate, export, previews; returns the stats as the build script's `result`."""
    rep = check(need)
    path = export(cat, name)
    preview(name, view, zoom)
    rep.update(name=f"{cat}/{name}", kb=round(os.path.getsize(path) / 1024, 1))
    return rep


# ---------------------------------------------------------------- production gate (ticket A1b)
# gate() replaces finish(): budget, connectivity (no floating parts), interpenetration between separate nodes,
# manifold sanity, named nodes; it refuses to export a model that fails, then renders a 4-angle close-up sheet.

def _islands(o):
    """World-space islands of a mesh node: [(BVHTree, points)]."""
    from mathutils.bvhtree import BVHTree
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.transform(o.matrix_world)
    bm.faces.ensure_lookup_table()
    seen, out = set(), []
    for f0 in bm.faces:
        if f0.index in seen:
            continue
        comp, stack = [], [f0]
        seen.add(f0.index)
        while stack:
            g = stack.pop()
            comp.append(g)
            for e in g.edges:
                for h in e.link_faces:
                    if h.index not in seen:
                        seen.add(h.index)
                        stack.append(h)
        vs = list({v for g in comp for v in g.verts})
        ix = {v: i for i, v in enumerate(vs)}
        pts = [v.co.copy() for v in vs]
        out.append((BVHTree.FromPolygons(pts, [[ix[v] for v in g.verts] for g in comp]),
                    pts + [g.calc_center_median() for g in comp]))  # face centres: big flat faces have few verts
    bm.free()
    return out


def _touch(a, b, tol):
    """Islands a, b intersect or come within tol (sampled vertices both ways)."""
    if a[0].overlap(b[0]):
        return True
    for x, y in ((a, b), (b, a)):
        if any(x[0].find_nearest(v, tol)[0] is not None for v in y[1][::max(1, len(y[1]) // 80)]):
            return True
    return False


def floating(attach=None, tol=0.012):
    """Connectivity gate. Inside every mesh node each island must reach the node's biggest island through islands
    that intersect or touch (within tol): no floating bars, bulbs or strings. attach = {node: (targets...)} also
    requires that node to touch one of the targets (a door on the body, a prop on the floor shell)."""
    nodes = {o.name: _islands(o) for o in bpy.data.objects if o.type == "MESH"}
    attach = attach or {}
    bad = []
    for name, isl in nodes.items():
        root = max(range(len(isl)), key=lambda i: len(isl[i][1]))
        tg = [b for t in attach.get(name, ()) if t in nodes for b in nodes[t]]
        reach = {root} | {j for j in range(len(isl)) if any(_touch(isl[j], b, tol) for b in tg)}  # lamps set in the body
        todo = list(reach)
        while todo:
            i = todo.pop()
            for j in range(len(isl)):
                if j not in reach and _touch(isl[i], isl[j], tol):
                    reach.add(j)
                    todo.append(j)
        for j, (_, pts) in enumerate(isl):
            if j not in reach:
                lo = [round(min(p[k] for p in pts), 2) for k in range(3)]
                hi = [round(max(p[k] for p in pts), 2) for k in range(3)]
                bad.append("%s island %s..%s" % (name, lo, hi))
    for name, targets in attach.items():
        if name in nodes and not any(_touch(a, b, tol) for t in targets if t in nodes for a in nodes[name] for b in nodes[t]):
            bad.append("%s touches none of %s" % (name, list(targets)))
    return bad


def overlaps(ok=(), skip=()):
    """Interpenetration gate: separate mesh nodes must not intersect each other (props through props or walls).
    ok = pairs (a, b) allowed to overlap (a lid sitting in its pot); skip = nodes left out (glass sheets)."""
    from mathutils.bvhtree import BVHTree
    allowed = {frozenset(p) for p in ok}
    trees = {}
    for o in bpy.data.objects:
        if o.type == "MESH" and o.name not in skip:
            me = o.data
            mw = o.matrix_world
            trees[o.name] = BVHTree.FromPolygons([mw @ v.co for v in me.vertices], [p.vertices[:] for p in me.polygons])
    names = sorted(trees)
    bad = []
    for i, a in enumerate(names):
        for b in names[i + 1:]:
            if frozenset((a, b)) not in allowed:
                n = len(trees[a].overlap(trees[b]))
                if n:
                    bad.append("%s x %s (%d tri pairs)" % (a, b, n))
    return bad


def keep_clear(lo, hi, skip=()):
    """Walkway gate: mesh nodes with a vertex inside the box lo..hi or a face crossing it (world space)."""
    from mathutils.bvhtree import BVHTree
    lo, hi = Vector(lo), Vector(hi)
    probe = box(tuple(hi - lo), tuple((lo + hi) / 2), bevel=0.0)
    pt = BVHTree.FromPolygons([v.co.copy() for v in probe.data.vertices], [p.vertices[:] for p in probe.data.polygons])
    bpy.data.objects.remove(probe)
    bad = []
    for o in bpy.data.objects:
        if o.type != "MESH" or o.name in skip:
            continue
        vs = [o.matrix_world @ v.co for v in o.data.vertices]
        inside = any(all(lo[k] < v[k] < hi[k] for k in range(3)) for v in vs)
        if inside or BVHTree.FromPolygons(vs, [p.vertices[:] for p in o.data.polygons]).overlap(pt):
            bad.append(o.name)
    return bad


def closeups(name, views=((1.0, -1.1, 0.45), (-1.0, 1.2, 0.5), (1.0, 0.05, 0.12), (0.25, -1.0, 0.2)), zoom=1.15,
             cams=None, size=360):
    """Four close views in a 2x2 sheet -> previews/_views/<name>_cu.png. cams = [(loc, target, lens)] perspective
    shots instead (inside rooms)."""
    pv = os.path.join(ROOT, "assets-src", "previews", "_views")
    os.makedirs(pv, exist_ok=True)
    sc = bpy.context.scene
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sc.collection.objects.link(sun)
    sun.data.energy = 3.0
    sun.rotation_euler = (math.radians(40), math.radians(10), math.radians(30))
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x = sc.render.resolution_y = size
    sc.render.resolution_percentage = 100
    sc.view_settings.view_transform = "Standard"
    if sc.world is None:
        sc.world = bpy.data.worlds.new("world")
    sc.world.color = (0.16, 0.13, 0.22)
    tiles = []
    for k in range(4):
        f = os.path.join(pv, "cu_%d.png" % k)
        if cams:
            loc, target, lens = cams[k]
            cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
            sc.collection.objects.link(cam)
            cam.data.lens, cam.data.clip_start = lens, 0.02
            cam.location = loc
            cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
            sc.camera = cam
            sc.render.filepath = f
            bpy.ops.render.render(write_still=True)
            bpy.data.objects.remove(cam)
        else:
            _render(f, views[k], zoom)
        img = bpy.data.images.load(f, check_existing=False)
        tiles.append(np.array(img.pixels[:], dtype=np.float32).reshape(size, size, 4))
        bpy.data.images.remove(img)
    bpy.data.objects.remove(sun)
    sc.render.resolution_x = sc.render.resolution_y = 256
    grid = np.concatenate([np.concatenate(tiles[2:], 1), np.concatenate(tiles[:2], 1)], 0)
    im = bpy.data.images.new("cu", 2 * size, 2 * size, alpha=True)
    im.pixels = grid.ravel()
    out = os.path.join(pv, name + "_cu.png")
    im.filepath_raw = out
    im.file_format = "PNG"
    im.save()
    bpy.data.images.remove(im)
    return out


def gate(cat, name, max_tris, need=(), attach=None, ok=(), skip=(), open_ok=(), view=(0.9, -1.4, 0.8), zoom=1.0,
         cu=None, clear=(), strict=True):
    """Production gate + export: triangle budget, named nodes, no strays, no floating islands, no interpenetrating
    nodes, closed (manifold) shells except open_ok nodes, nothing inside the clear boxes [(lo, hi)] (walkways).
    Raises (no export) when strict and anything fails. cu = closeups() kwargs (default: four orthographic angles)."""
    rep = check(need)
    fails = []
    if rep["tris"] > max_tris:
        fails.append("tris %d > %d" % (rep["tris"], max_tris))
    fails += ["missing node " + n for n in rep["missing"]] + ["stray " + n for n in rep["strays"]]
    fails += ["floating: " + s for s in floating(attach)]
    fails += ["overlap: " + s for s in overlaps(ok, skip)]
    fails += ["open shell: %s (%d edges)" % (n, c) for n, c in rep["nonmanifold"].items() if c and n not in open_ok]
    fails += ["in the walkway %s..%s: %s" % (lo, hi, n) for lo, hi in clear for n in keep_clear(lo, hi)]
    rep["fails"] = fails
    if fails and strict:
        raise AssertionError("%s/%s failed the gate:\n  " % (cat, name) + "\n  ".join(fails))
    path = export(cat, name)
    preview(name, view, zoom)
    rep["closeups"] = closeups(name, **(cu or {}))
    rep.update(name=f"{cat}/{name}", kb=round(os.path.getsize(path) / 1024, 1))
    return rep


def sheet(names, out_name, per_row=2, step=2):
    """Contact sheet of all three angles per model, downscaled by step: previews/_sheet_<out_name>.png."""
    pv = os.path.join(ROOT, "assets-src", "previews")
    cell = 256 // step
    cols, rows = per_row * 3, (len(names) + per_row - 1) // per_row
    canvas = np.zeros((rows * cell, cols * cell, 4), dtype=np.float32)
    canvas[..., 3] = 1
    for i, n in enumerate(names):
        for k, f in enumerate((n + ".png", "_views/" + n + "_2.png", "_views/" + n + "_3.png")):
            img = bpy.data.images.load(os.path.join(pv, f), check_existing=False)
            px = np.array(img.pixels[:], dtype=np.float32).reshape(img.size[1], img.size[0], 4)[::step, ::step]
            bpy.data.images.remove(img)
            r, c = rows - 1 - i // per_row, (i % per_row) * 3 + k  # pixel rows start at the bottom
            canvas[r * cell:(r + 1) * cell, c * cell:(c + 1) * cell] = px[:cell, :cell]
    out = os.path.join(pv, "_sheet_" + out_name + ".png")
    im = bpy.data.images.new("sheet", cols * cell, rows * cell, alpha=True)
    im.pixels = canvas.ravel()
    im.filepath_raw = out
    im.file_format = "PNG"
    im.save()
    bpy.data.images.remove(im)
    return out


# ---------------------------------------------------------------- street-prop helpers (ticket A6)

def stripes(ob, n, color, mat="toon"):
    """Every other of n wedges around Z (a lathe's segments) gets colour + material: umbrella panels."""
    k = MATS.index(mat)
    odd = lambda c: int((math.atan2(c.y - ob.location.y, c.x - ob.location.x) % (2 * math.pi)) / (2 * math.pi / n) + 1e-4) % 2 == 1
    for p in ob.data.polygons:
        if odd(p.center):
            p.material_index = k
    return paint(ob, color, lambda c, nrm: odd(c))


def lod(cat, name, target):
    """Far LOD: every mesh node joined into one copy, collapse-decimated towards `target` triangles with materials and
    vertex colours kept -> public/models/<cat>/<name>_lod.glb (+ previews). Removes the full model from the scene
    (run it after gate()). Returns (tris, kb)."""
    src = [o for o in bpy.data.objects if o.type == "MESH"]
    cps = []
    for o in src:
        c = o.copy()
        c.data = o.data.copy()
        c.modifiers.clear()
        bpy.context.scene.collection.objects.link(c)
        cps.append(c)
    with bpy.context.temp_override(active_object=cps[0], object=cps[0], selected_objects=cps, selected_editable_objects=cps):
        bpy.ops.object.join()
    ob = cps[0]
    for o in src:
        bpy.data.objects.remove(o)
    tris = lambda: sum(len(p.vertices) - 2 for p in ob.data.polygons)
    for _ in range(4):
        if tris() <= target * 1.1:
            break
        mod(ob, "DECIMATE", decimate_type="COLLAPSE", ratio=max(0.02, target / tris()), use_collapse_triangulate=True)
    clean(ob, recalc=True)
    me = ob.data
    me.shade_smooth()
    me.set_sharp_from_angle(angle=math.radians(40))
    ob.name = me.name = name + "_lod"
    path = export(cat, name + "_lod")
    preview(name + "_lod")
    return tris(), round(os.path.getsize(path) / 1024, 1)
