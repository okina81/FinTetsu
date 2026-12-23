"""会話・タイトル用の立ち絵を board と同じモデルから描き出す。

    blender --background blender/fintetsu.blend --python blender/render_portraits.py [-- 分担番号/分担数 [描く画像の名前,…]]

出力: public/img/*.webp（背景透明）
"""

import math
import os
import sys

import bpy
from mathutils import Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "img")
os.makedirs(OUT, exist_ok=True)

scene = bpy.context.scene
for engine in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"):
    try:
        scene.render.engine = engine
        break
    except TypeError:
        pass
scene.render.film_transparent = True
scene.render.image_settings.file_format = "WEBP"
scene.render.image_settings.quality = 88
scene.render.image_settings.color_mode = "RGBA"
scene.view_settings.view_transform = "Standard"

for o in list(scene.objects):
    if o.type in {"LIGHT", "CAMERA"}:
        bpy.data.objects.remove(o)

cam = bpy.data.objects.new("PortraitCam", bpy.data.cameras.new("PortraitCam"))
scene.collection.objects.link(cam)
scene.camera = cam
cam.data.type = "ORTHO"

for name, energy, rot in (
    ("Key", 3.2, (math.radians(50), 0, math.radians(-35))),
    ("Fill", 1.3, (math.radians(60), 0, math.radians(50))),
):
    li = bpy.data.objects.new(name, bpy.data.lights.new(name, "SUN"))
    li.data.energy = energy
    li.rotation_euler = rot
    scene.collection.objects.link(li)
if scene.world is None:
    scene.world = bpy.data.worlds.new("W")
scene.world.use_nodes = True
bg = next((n for n in scene.world.node_tree.nodes if n.type == "BACKGROUND"), None)
if bg:
    bg.inputs[0].default_value = (0.75, 0.85, 1, 1)
    bg.inputs[1].default_value = 0.75


def family(root):
    out = [root]
    for c in root.children:
        out += family(c)
    return out


# 何枚かに 1 枚だけ描く（複数プロセスで手分けするとき用）
part, total = map(int, (sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else "0/1").split("/"))
# 一部だけ描き直すとき用（例: ic_link,ic_booster）
only = set(sys.argv[-1].split(",")) if "--" in sys.argv and len(sys.argv) > sys.argv.index("--") + 2 else None
count = 0


def shoot(names, path, yaw, size, frame=None):
    # frame = (中心の高さ, 写す幅) を渡すと、ポーズが変わっても頭の位置がそろう
    global count
    count += 1
    if only and path.split(".")[0] not in only:
        return
    if count % total != part:
        return
    show = set()
    for n in names:
        show.update(o.name for o in family(bpy.data.objects[n]))
    for o in scene.objects:
        if o.type == "MESH":
            o.hide_render = o.name not in show
    bpy.context.view_layer.update()
    pts = [
        o.matrix_world @ Vector(c)
        for o in scene.objects
        if o.name in show and o.type == "MESH"
        for c in o.bound_box
    ]
    at = bpy.data.objects[names[0]].matrix_world.translation
    mid = at + Vector((0, 0, frame[0])) if frame else sum(pts, Vector()) / len(pts)
    pitch = math.radians(12)
    d = Vector((math.sin(yaw) * math.cos(pitch), -math.cos(yaw) * math.cos(pitch), math.sin(pitch)))
    cam.location = mid + d * 20
    cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
    bpy.context.view_layer.update()
    inv = cam.matrix_world.inverted()
    loc = [inv @ p for p in pts]
    w = max(p.x for p in loc) - min(p.x for p in loc)
    h = max(p.y for p in loc) - min(p.y for p in loc)
    cam.data.ortho_scale = frame[1] if frame else max(w, h) * 1.06
    scene.render.resolution_x = scene.render.resolution_y = size
    scene.render.filepath = os.path.join(OUT, path)
    bpy.ops.render.render(write_still=True)


TEAM = ["#2f86f6", "#f0476a", "#2fb457", "#f79a1e"]


def lin(h):
    v = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in v]


def tint(slot, hexc):
    """実行時に掛ける色を、頂点カラーとの乗算で再現する。"""
    nt = bpy.data.materials[slot].node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    mul = nt.nodes.get("TintMul")
    if not mul:
        src = bsdf.inputs["Base Color"].links[0].from_socket
        mul = nt.nodes.new("ShaderNodeVectorMath")
        mul.name, mul.operation = "TintMul", "MULTIPLY"
        nt.links.new(src, mul.inputs[0])
        nt.links.new(mul.outputs[0], bsdf.inputs["Base Color"])
    mul.inputs[1].default_value = lin(hexc)


for slot, metal in (("Gloss", 0.35), ("Glow", 0.0)):
    b = next(n for n in bpy.data.materials[slot].node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Metallic"].default_value = metal
if hasattr(scene.eevee, "use_raytracing"):
    scene.eevee.use_raytracing = True

tint("Team", TEAM[0])
for f in ("normal", "big", "revo", "chain", "bubble", "tobashi", "black"):
    shoot([f"por_{f}"], f"ak_{f}.webp", math.radians(14), 384)
shoot(["train_loco"], "train.webp", math.radians(38), 512)
for i, c in enumerate(TEAM):
    tint("Team", c)
    for mood in ("normal", "happy", "sad", "angry", "shock", "smug"):
        shoot([f"face_{i}_{mood}"], f"boss{i}_{mood}.webp", math.radians(74), 448, (0.97, 1.4))
    for pose in ("win", "lose"):
        shoot([f"full_{i}_{pose}"], f"boss{i}_{pose}.webp", math.radians(74), 640, (0.8, 1.74))
for mood in ("normal", "happy", "sad"):
    shoot([f"face_navi_{mood}"], f"navi_{mood}.webp", math.radians(72), 320)
for o in [o.name for o in scene.objects if o.name.startswith("ic_")]:
    big = o[3:] in {"express", "bullet", "linear", "exact", "charter", "strike", "factoring", "reschedule", "grant",
                    "talisman", "insurance", "booster", "chance", "happening", "regional", "swap", "slow", "steal", "claim",
                    "cutter", "rumor", "takeover", "invite", "gather", "cancel", "guard", "mirror",
                    "airport", "spa", "shop", "lottery"}
    shoot([o], f"{o}.webp", math.radians(-22 if o not in {"ic_exact", "ic_spring", "ic_summer", "ic_autumn", "ic_winter"} else 0), 256 if big else 112)
