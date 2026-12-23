"""Blender アセット生成の共通部品（材質・形・陰影の焼き込み）。"""
import math
import os
import random

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
bpy.ops.wm.read_factory_settings(use_empty=True)

# ---------------------------------------------------------------- 材質と色
C = dict(
    white="#fff8ea", cream="#ffe9bd", black="#2b2a38", dark="#4b4a5e", grey="#9aa0ad",
    steel="#cfd6e0", red="#e8402f", crimson="#c81e3a", orange="#ff8a2a", yellow="#ffcb2e",
    gold="#f5b21c", green="#4fae4a", dgreen="#2f8a4b", brown="#8a5a35", dbrown="#5f3c25",
    tan="#d9a566", skin="#ffd3a8", blue="#2f8fe0", navy="#27407a", sky="#8fd6ff",
    glass="#a9e4ff", stone="#b9b4a8", ballast="#a08f7c", roof="#3d5a80", pink="#ff8fb3",
    mountain="#6f9f63", rock="#7d7a86", snow="#ffffff", sand="#f1dca4",
)


def lin(h):
    v = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in v] + [1.0]


def make_mat(name, rough):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Roughness"].default_value = rough
    attr = nt.nodes.new("ShaderNodeVertexColor")
    attr.layer_name = "Color"
    nt.links.new(attr.outputs["Color"], bsdf.inputs["Base Color"])
    return m


MATS = {n: make_mat(n, r) for n, r in
        dict(Vtx=0.75, Team=0.3, Leaf=0.85, Tint=0.5, Pine=0.9, Gloss=0.2, Glow=0.3).items()}
SPECIAL = {"team": ("Team", "#ffffff"), "leaf": ("Leaf", "#ffffff"), "tint": ("Tint", "#ffffff"),
           "team_d": ("Team", "#b9b9b9"), "leaf_d": ("Leaf", "#c4c4c4"),
           # Pine: 冬に白くなる針葉樹 / Gloss: 映り込みのある金属とガラス / Glow: 夜に灯る窓と灯り
           "pine": ("Pine", "#3f9a4c"), "pine_d": ("Pine", "#2b7a45"),
           "gold": ("Gloss", "#ffc02a"), "steel": ("Gloss", "#d3dae6"), "glass": ("Gloss", "#9adcff"),
           "chrome": ("Gloss", "#eef4ff"), "win": ("Glow", "#8fd0f5"), "lamp": ("Glow", "#fff0b0")}

parts = []


def finish(o, color, bevel=0.0, seg=2, smooth=40):
    """変形を確定し、面取り・スムーズ・頂点カラーを付けて部品リストへ。"""
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if bevel:
        m = o.modifiers.new("b", "BEVEL")
        m.width, m.segments, m.limit_method = bevel, (1 if bevel <= 0.02 else seg), "ANGLE"
        bpy.ops.object.modifier_apply(modifier="b")
    me = o.data
    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    if smooth < 180:
        me.set_sharp_from_angle(angle=math.radians(smooth))
    mat, hexc = SPECIAL.get(color, ("Vtx", C.get(color, color)))
    me.materials.clear()
    me.materials.append(MATS[mat])
    ca = me.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
    ca.data.foreach_set("color", lin(hexc) * len(ca.data))
    parts.append(o)
    return o


def box(color, size, loc, rot=(0, 0, 0), bevel=0.03):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.scale = size
    return finish(o, color, min(bevel, min(size) * 0.45))


def cyl(color, r, h, loc, rot=(0, 0, 0), r2=None, n=20, bevel=0.0):
    bpy.ops.mesh.primitive_cone_add(vertices=n, radius1=r, radius2=r if r2 is None else r2,
                                    depth=h, location=loc, rotation=rot)
    return finish(bpy.context.object, color, bevel)


def ball(color, r, loc, scale=(1, 1, 1), n=16, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=n, ring_count=max(6, n // 2), radius=r,
                                         location=loc, rotation=rot)
    o = bpy.context.object
    o.scale = scale
    return finish(o, color, smooth=180)


def blob(color, r, loc, scale=(1, 1, 1), sub=2, jitter=0.0, seed=0, flat=False):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=sub, radius=r, location=loc)
    o = bpy.context.object
    o.scale = scale
    rnd = random.Random(seed)
    for v in o.data.vertices:
        v.co *= 1 + rnd.uniform(-jitter, jitter)
    return finish(o, color, smooth=1 if flat else 180)


def torus(color, R, r, loc, rot=(0, 0, 0), n=24):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=n,
                                     minor_segments=8, location=loc, rotation=rot)
    return finish(bpy.context.object, color, smooth=180)


def gable(color, w, d, h, loc, over=0.0):
    """切妻屋根（棟は X 方向）。"""
    w2, d2 = w / 2 + over, d / 2 + over
    v = [(-w2, -d2, 0), (w2, -d2, 0), (w2, d2, 0), (-w2, d2, 0), (-w2, 0, h), (w2, 0, h)]
    f = [(0, 3, 2, 1), (0, 1, 5, 4), (2, 3, 4, 5), (0, 4, 3), (1, 2, 5)]
    me = bpy.data.meshes.new("gable")
    me.from_pydata(v, [], f)
    o = bpy.data.objects.new("gable", me)
    bpy.context.collection.objects.link(o)
    o.location = loc
    return finish(o, color, 0.02, 1)


def hip(color, w, d, h, loc, top=0.35):
    """反りのある城・塔の屋根（四角錐台を 2 段）。"""
    cyl_ = []
    for (r1, r2, z, hh) in ((1.0, 0.72, 0, h * 0.4), (0.72, top, h * 0.4, h * 0.6)):
        bpy.ops.mesh.primitive_cone_add(vertices=4, radius1=r1 * 0.7071, radius2=r2 * 0.7071, depth=hh,
                                        location=(loc[0], loc[1], loc[2] + z + hh / 2),
                                        rotation=(0, 0, math.pi / 4))
        o = bpy.context.object
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
        o.scale = (w, d, 1)
        cyl_.append(finish(o, color, smooth=20))
    return cyl_


def mesh(color, v, f, loc=(0, 0, 0), smooth=30):
    """点と面から直に作る。"""
    me = bpy.data.meshes.new("m")
    me.from_pydata(v, [], f)
    o = bpy.data.objects.new("m", me)
    bpy.context.collection.objects.link(o)
    o.location = loc
    return finish(o, color, smooth=smooth)


def cord(color, pts, r):
    """細い棒（断面は四角。手すり・隅棟・飾りひも）。"""
    v, f = [], []
    for i, p in enumerate(pts):
        p = Vector(p)
        d = (Vector(pts[min(i + 1, len(pts) - 1)]) - Vector(pts[max(i - 1, 0)])).normalized()
        side = d.cross(Vector((0, 0, 1)))
        side = side.normalized() if side.length > 1e-3 else Vector((1, 0, 0))
        up = side.cross(d)
        v += [p + side * r, p + up * r, p - side * r, p - up * r]
        if i:
            a = i * 4
            f += [(a - 4 + k, a - 4 + (k + 1) % 4, a + (k + 1) % 4, a + k) for k in range(4)]
    n = len(v)
    f += [(3, 2, 1, 0), (n - 4, n - 3, n - 2, n - 1)]
    o = mesh(color, v, f, smooth=20)
    o.data.flip_normals() if _inside_out(o.data) else None
    return o


def shade(o, tone):
    """頂点ごとの明るさ。形を細かくせずに、瓦の列や山のひだをくっきり見せる。"""
    me = o.data
    col = me.color_attributes["Color"].data
    for li, loop in enumerate(me.loops):
        k = tone(loop.vertex_index)
        c = col[li].color
        col[li].color = (c[0] * k, c[1] * k, c[2] * k, 1)
    return o


def _inside_out(me):
    """閉じた形の体積が負なら裏返っている。"""
    return sum(me.vertices[p.vertices[0]].co.dot(p.normal) * p.area for p in me.polygons) < 0


def kawara(color, w, d, h, loc, over=0.06, n=7, amp=0.026, ridge=None, wall=None, t=0.035, tone=1.0):
    """瓦や板金のうねりがある切妻屋根（棟は X 方向）。wall は妻壁の色。"""
    W, D, m = w / 2 + over, d / 2 + over, n * 2
    v, f = [], []
    for s in (-1, 1):
        a = len(v)
        for i in range(m + 1):
            x, k = -W + 2 * W * i / m, amp if i % 2 else 0.0
            v += [(x, s * D, -t), (x, s * D, k), (x, 0, h + k)]
        for i in range(m):
            p, q = a + i * 3, a + i * 3 + 3
            for x, y in ((0, 1), (1, 2)):
                f.append((p + x, q + x, q + y, p + y) if s < 0 else (q + x, p + x, p + y, q + y))
    e = (m + 1) * 3
    f.append((0, e, 2 * e - 3, e - 3))
    f += [(1, 2, e + 1, e, 0), (e - 3, 2 * e - 3, 2 * e - 2, e - 1, e - 2)]
    shade(mesh(color, v, f, loc), lambda i: 1 + (0.22 if i % e // 3 % 2 else -0.26) * tone)
    box(ridge or color, (2 * W + 0.03, 0.055, 0.055), (loc[0], loc[1], loc[2] + h + amp), bevel=0.012)
    if wall:
        for s in (-1, 1):
            y = d / 2 * 0.8
            q = [(s * (W + 0.004), -y, 0.0), (s * (W + 0.004), y, 0.0), (s * (W + 0.004), 0, h * 0.8)]
            mesh(wall, q, [(0, 1, 2) if s > 0 else (1, 0, 2)], loc)


def sori(color, w, d, tw, td, h, loc, lift=0.07, t=0.035, n=8, m=4, amp=0.0, hips=None, curve=1.35, r=0.018):
    """軒が反り、四隅がはね上がる屋根。上の面は tw x td（次の階がのる）。"""
    def at(side, u, k, ridge=0.0):
        a, b = (w + (tw - w) * k) / 2, (d + (td - d) * k) / 2
        z = h * k ** curve + lift * abs(u) ** 3 * (1 - k) ** 2 + ridge
        x, y = ((u * a, -b), (a, u * b), (-u * a, b), (-a, -u * b))[side]
        return x, y, z
    v, f = [], []
    for side in range(4):
        o = len(v)
        for j in range(m + 1):
            v += [at(side, 2 * i / n - 1, j / m, amp if i % 2 else 0) for i in range(n + 1)]
        for j in range(m):
            for i in range(n):
                p = o + j * (n + 1) + i
                f.append((p, p + 1, p + n + 2, p + n + 1))
        lo = len(v)
        for i in range(n + 1):  # 軒の厚みと軒うら
            x, y, z = at(side, 2 * i / n - 1, 0)
            v += [(x, y, z - t), (x * 0.6, y * 0.6, -t * 0.4)]
        for i in range(n):
            p = lo + i * 2
            f += [(p, p + 2, o + i + 1, o + i), (p + 1, p + 3, p + 2, p)]
    side_n = (n + 1) * (m + 1)
    whole = side_n + (n + 1) * 2

    def tone(i):
        i %= whole
        if i >= side_n:
            return 0.8
        return (1.22 if i % (n + 1) % 2 else 0.76) * (0.9 + 0.16 * (1 - i // (n + 1) / m))
    shade(mesh(color, v, f, loc), tone)
    if hips:
        for side in range(4):
            cord(hips, [Vector(at(side, 1, j / m)) + Vector(loc) + Vector((0, 0, r * 0.6)) for j in range(m + 1)], r)


def fence(color, a, b, h=0.12, n=6, r=0.009):
    """手すり。a から b まで。"""
    a, b = Vector(a), Vector(b)
    up = Vector((0, 0, h))
    cord(color, [a + up, b + up], r * 1.3)
    for i in range(n + 1):
        p = a.lerp(b, i / n)
        box(color, (r * 1.7, r * 1.7, h), p + up / 2, bevel=0)


def sash(x, y, z, w, h, color="win", frame="white", t=0.02, bars=1, sill=True):
    """枠と桟のある窓（面は手前 -Y）。"""
    box(frame, (w + 0.035, t, h + 0.035), (x, y, z), bevel=0)
    box(color, (w, t * 1.5, h), (x, y, z), bevel=0)
    for i in range(bars):
        box(frame, (0.012, t * 2, h), (x + (i + 1) / (bars + 1) * w - w / 2, y, z), bevel=0)
    if sill:
        box(frame, (w + 0.06, t * 3, 0.015), (x, y, z - h / 2 - 0.02), bevel=0)


def awning(c1, c2, w, x, y, z, n=8, d=0.2, drop=0.09):
    """しまの日よけ（波形の前だれつき）。"""
    s = w / n
    for i in range(n):
        c = c1 if i % 2 == 0 else c2
        px = x - w / 2 + s * (i + 0.5)
        a = s / 2
        v = [(-a, 0, 0), (a, 0, 0), (a, -d, -drop), (-a, -d, -drop), (a, -d, -drop - 0.035), (0, -d, -drop - 0.06), (-a, -d, -drop - 0.035)]
        mesh(c, v, [(0, 3, 2, 1), (3, 6, 5, 4, 2)], (px, y, z))


def tube(color, pts, r, n=8):
    """折れ線に沿った管（口・まゆ・取っ手など）。"""
    cu = bpy.data.curves.new("tube", "CURVE")
    cu.dimensions, cu.bevel_depth, cu.bevel_resolution, cu.use_fill_caps = "3D", r, 2, True
    sp = cu.splines.new("POLY")
    sp.points.add(len(pts) - 1)
    for q, v in zip(sp.points, pts):
        q.co = (*v, 1)
    o = bpy.data.objects.new("tube", cu)
    bpy.context.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.ops.object.convert(target="MESH")
    return finish(bpy.context.object, color, smooth=180)


def prism(color, outline, depth, loc, rot=(0, 0, 0), bevel=0.02):
    """XY 平面の輪郭を +Z に押し出す（星・矢印・札）。"""
    n = len(outline)
    if sum(outline[i - 1][0] * outline[i][1] - outline[i][0] * outline[i - 1][1] for i in range(n)) < 0:
        outline = outline[::-1]  # 面が裏返らないよう反時計回りにそろえる
    v = [(x, y, 0) for x, y in outline] + [(x, y, depth) for x, y in outline]
    f = [tuple(range(n))[::-1], tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    me = bpy.data.meshes.new("prism")
    me.from_pydata(v, [], f)
    o = bpy.data.objects.new("prism", me)
    bpy.context.collection.objects.link(o)
    o.location, o.rotation_euler = loc, rot
    return finish(o, color, bevel)


def star(R, r, n=5):
    return [((R if i % 2 == 0 else r) * math.sin(i * math.pi / n), (R if i % 2 == 0 else r) * math.cos(i * math.pi / n))
            for i in range(n * 2)]


def move(first, off=(0, 0, 0), scale=1.0):
    """parts[first:] をまとめて動かす。"""
    for o in parts[first:]:
        o.location = o.location * scale + Vector(off)
        o.scale = (scale,) * 3


_rnd = random.Random(7)
_DIRS = []
for _i in range(28):  # 半球の余弦分布
    _u, _a = _rnd.random(), _rnd.random() * 2 * math.pi
    _DIRS.append(Vector((math.sqrt(_u) * math.cos(_a), math.sqrt(_u) * math.sin(_a), math.sqrt(1 - _u))))


def bake_ao(o, strength=0.62, dist=0.9, ground=True):
    """頂点カラーに環境遮蔽を焼き込む。実行時の負荷なしで接地感と奥行きが出る。"""
    me = o.data
    bvh = BVHTree.FromPolygons([v.co[:] for v in me.vertices], [p.vertices[:] for p in me.polygons])
    col = me.color_attributes["Color"].data
    normals, cache = me.corner_normals, {}
    for li, loop in enumerate(me.loops):
        n = normals[li].vector
        key = (loop.vertex_index, round(n.x, 1), round(n.y, 1), round(n.z, 1))
        k = cache.get(key)
        if k is None:
            q = n.to_track_quat("Z", "Y")
            org = me.vertices[loop.vertex_index].co + n * 0.012
            hit = 0.0
            for d in _DIRS:
                w = q @ d
                h = bvh.ray_cast(org, w, dist)[3]
                if ground and w.z < -0.05 and org.z > 0:
                    g = org.z / -w.z
                    h = g if h is None else min(h, g)
                if h is not None and h < dist:
                    hit += 1 - h / dist
            k = cache[key] = 1 - strength * min(1, hit / len(_DIRS) * 1.25)
        c = col[li].color
        # 影は少し青紫に寄せると濁らない
        col[li].color = (c[0] * k, c[1] * k, c[2] * (k * 0.9 + 0.1), 1)


ASSETS = []  # ゲームが読む
ART = []     # 画像に描き出すだけ


def asset(name, art=False, ground=True, ao=0.62):
    def deco(fn):
        parts.clear()
        fn()
        bpy.ops.object.select_all(action="DESELECT")
        for o in parts:
            o.select_set(True)
        bpy.context.view_layer.objects.active = parts[0]
        bpy.ops.object.join()
        o = bpy.context.object
        bpy.context.scene.cursor.location = (0, 0, 0)
        bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
        o.name = o.data.name = name
        o.data.color_attributes.active_color_index = 0
        bake_ao(o, ao, ground=ground)
        (ART if art else ASSETS).append(o)
        return fn
    return deco


HX = (0, math.pi / 2, 0)   # 円柱を X 向きに
HY = (math.pi / 2, 0, 0)   # 円柱を Y 向きに
