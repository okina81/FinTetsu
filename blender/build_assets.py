"""FinTetsu の 3D アセットを Blender で生成して GLB に書き出す。

  blender --background --factory-startup --python blender/build_assets.py -- [確認用PNG]

  出力: public/models/board.glb   ゲームが読む（ルート直下のメッシュ名 = アセット名）
        blender/fintetsu.blend    手で直したいとき用の編集元

色は頂点カラー（材質 Vtx 1 つ）に焼き、実行時に色を変える部分だけ
Team（会社カラー）/ Leaf（季節の木の葉）/ Tint（マスの色）の材質に分ける。
おかげで 1 アセット 1〜2 ドローで済み、InstancedMesh にもそのまま載る。
座標は Blender 流（Z が上）。+X が列車の前方、-Y が画面の手前。1 マス = 2.5。
"""
import json
import math
import os
import struct
import sys

import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *  # noqa: E402,F403

import people  # noqa: E402,F401  社長と駅長


# ---------------------------------------------------------------- 線路とマス
@asset("track")
def _():
    """X 方向に長さ 2.5（1 マス分）。両端が隣のマスの中心。"""
    box("ballast", (2.5, 0.78, 0.07), (0, 0, 0.035), bevel=0.03)
    for i in range(7):
        box("dbrown", (0.13, 0.62, 0.05), (-1.0714 + i * 0.35714, 0, 0.09), bevel=0)
    for s in (-1, 1):
        box("steel", (2.5, 0.055, 0.06), (0, s * 0.2, 0.14), bevel=0)


@asset("pier")
def _():
    """海の上の線路を支える橋脚。"""
    box("stone", (0.36, 0.9, 0.14), (0, 0, -0.05), bevel=0.03)
    for s in (-1, 1):
        cyl("stone", 0.1, 0.9, (0, s * 0.3, -0.5), n=10)


# ---------------------------------------------------------------- 自然と名所
@asset("snowman")
def _():
    ball("white", 0.36, (0, 0, 0.32))
    ball("white", 0.25, (0, 0, 0.82))
    cyl("orange", 0.05, 0.2, (0, -0.3, 0.82), HY, r2=0.01, n=8)
    for s in (-1, 1):
        ball("black", 0.035, (s * 0.09, -0.23, 0.9), n=8)
    torus("red", 0.21, 0.06, (0, 0, 0.62), n=18)
    cyl("blue", 0.19, 0.22, (0, 0, 1.1), r2=0.14, n=14, bevel=0.02)


@asset("boat")
def _():
    box("white", (0.9, 0.4, 0.2), (0, 0, 0.08), bevel=0.09)
    box("blue", (0.92, 0.42, 0.07), (0, 0, 0.0), bevel=0.03)
    box("cream", (0.3, 0.28, 0.24), (-0.12, 0, 0.28))
    box("red", (0.36, 0.34, 0.05), (-0.12, 0, 0.42))
    cyl("dark", 0.02, 0.4, (0.2, 0, 0.36), n=6)


@asset("cloud")
def _():
    for x, y, z, r in ((0, 0, 0, 0.62), (0.62, 0.05, -0.08, 0.44), (-0.62, 0, -0.1, 0.42), (0.25, -0.15, 0.24, 0.42)):
        ball("white", r, (x, y, z), (1.1, 0.9, 0.72), 14)


@asset("field")
def _():
    """田んぼ・畑。"""
    box("brown", (1.1, 0.8, 0.06), (0, 0, 0.03), bevel=0.02)
    for i in range(5):
        box("leaf" if i % 2 == 0 else "leaf_d", (1.0, 0.1, 0.12), (0, -0.3 + i * 0.15, 0.09), bevel=0.04)


import akajin  # noqa: E402,F401   アカジンの 7 つの姿
import scenery  # noqa: E402,F401  街・名所・生き物・乗り物
import squares  # noqa: E402,F401  マスの台・小物・特別なマスの建物
import heroes  # noqa: E402,F401   主役（列車・駅・店・名所・街並み）
import icons  # noqa: E402,F401    UI のアイコンとカードの絵


# ---------------------------------------------------------------- 書き出し
tri = {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in ASSETS}
print("ASSETS", len(ASSETS), "TRIS", tri)

bpy.ops.object.select_all(action="DESELECT")
for o in ASSETS:
    o.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=os.path.join(ROOT, "public", "models", "board.glb"),
    export_format="GLB", use_selection=True, export_apply=True,
    export_vertex_color="ACTIVE", export_texcoords=False, export_animations=False,
)



def shrink(path):
    """法線を 32bit 小数から 8bit 整数に詰める（KHR_mesh_quantization）。見た目は変わらず 2 割ほど軽い。"""
    raw = open(path, "rb").read()
    n = struct.unpack_from("<I", raw, 12)[0]
    js = json.loads(raw[20:20 + n])
    body = raw[20 + n + 8:]
    small = {p["attributes"]["NORMAL"] for m in js["meshes"] for p in m["primitives"]}
    out, views = bytearray(), []
    for i, a in enumerate(js["accessors"]):
        v = js["bufferViews"][a["bufferView"]]
        at = v.get("byteOffset", 0) + a.get("byteOffset", 0)
        size = {5121: 1, 5123: 2, 5125: 4, 5126: 4}[a["componentType"]] * {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
        data = body[at:at + size * a["count"]]
        view = {"buffer": 0, "byteOffset": len(out)}
        if i in small:
            q = np.zeros((a["count"], 4), np.int8)
            q[:, :3] = np.rint(np.frombuffer(data, np.float32).reshape(-1, 3) * 127)
            data = q.tobytes()
            a.update(componentType=5120, normalized=True)
            view["byteStride"] = 4
        view["byteLength"] = len(data)
        if "target" in v:
            view["target"] = v["target"]
        a["bufferView"] = len(views)
        a.pop("byteOffset", None)
        views.append(view)
        out += data + bytes(-len(data) % 4)
    js["bufferViews"], js["buffers"] = views, [{"byteLength": len(out)}]
    for k in ("extensionsUsed", "extensionsRequired"):
        js[k] = sorted({*js.get(k, []), "KHR_mesh_quantization"})
    head = json.dumps(js, separators=(",", ":")).encode()
    head += b" " * (-len(head) % 4)
    with open(path, "wb") as fp:
        fp.write(struct.pack("<4sII", b"glTF", 2, 28 + len(head) + len(out)))
        fp.write(struct.pack("<I4s", len(head), b"JSON") + head)
        fp.write(struct.pack("<I4s", len(out), b"BIN\0") + out)
    print("GLB", len(raw), "->", os.path.getsize(path))


shrink(os.path.join(ROOT, "public", "models", "board.glb"))

# 編集用 .blend と確認レンダーは、並べて見やすくしてから
cols = 12
for i, o in enumerate(ASSETS + ART):
    o.location = ((i % cols) * 3.6, -(i // cols) * 3.6, 0)
    if o.name == "fuji":
        o.scale = (0.55,) * 3
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "blender", "fintetsu.blend"), compress=True)

args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if args:
    for n, col in (("Team", "#2f8fe0"), ("Leaf", "#ffa9c6"), ("Tint", "#3f8cff")):
        b = next(x for x in MATS[n].node_tree.nodes if x.type == "BSDF_PRINCIPLED")
        for l in list(b.inputs["Base Color"].links):
            MATS[n].node_tree.links.remove(l)
        b.inputs["Base Color"].default_value = lin(col)
    sc = bpy.context.scene
    w = bpy.data.worlds.new("w")
    sc.world = w
    w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = lin("#bfe3f5")
    bg.inputs[1].default_value = 0.7
    bpy.ops.object.light_add(type="SUN", rotation=(0.7, 0.25, 0.5))
    bpy.context.object.data.energy = 3
    rows = math.ceil(len(ASSETS + ART) / cols)
    ctr = Vector(((cols - 1) * 1.8, -(rows - 1) * 1.8, 0.5))
    bpy.ops.object.camera_add(location=ctr + Vector((6, -40, 40)))
    cam = bpy.context.object
    cam.rotation_euler = (ctr - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = cols * 3.8
    sc.camera = cam
    sc.view_settings.view_transform = "Standard"
    sc.render.resolution_x, sc.render.resolution_y = 1900, 1500
    sc.render.filepath = args[0]
    bpy.ops.render.render(write_still=True)
