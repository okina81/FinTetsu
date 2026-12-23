"""FinTetsu の 3D アセットを Blender で生成して GLB に書き出す。

  blender --background --factory-startup --python blender/build_assets.py -- [確認用PNG]

  出力: public/models/board.glb   ゲームが読む（ルート直下のメッシュ名 = アセット名）
        blender/fintetsu.blend    手で直したいとき用の編集元

色は頂点カラー（材質 Vtx 1 つ）に焼き、実行時に色を変える部分だけ
Team（会社カラー）/ Leaf（季節の木の葉）/ Tint（マスの色）の材質に分ける。
おかげで 1 アセット 1〜2 ドローで済み、InstancedMesh にもそのまま載る。
座標は Blender 流（Z が上）。+X が列車の前方、-Y が画面の手前。1 マス = 2.0。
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

# ---------------------------------------------------------------- 列車
def wheels(xs, r=0.13, y=0.23):
    for x in xs:
        for s in (-1, 1):
            cyl("dark", r, 0.07, (x, s * y, r), HY, bevel=0.015)
            cyl("gold", r * 0.45, 0.09, (x, s * y, r), HY, n=12)


@asset("train_loco")
def _():
    wheels((-0.36, -0.06, 0.24), 0.15)
    box("dark", (1.12, 0.42, 0.12), (-0.02, 0, 0.24))
    cyl("team", 0.25, 0.78, (0.14, 0, 0.52), HX, n=24, bevel=0.03)      # ボイラー
    cyl("gold", 0.262, 0.05, (0.36, 0, 0.52), HX, n=24)
    cyl("gold", 0.262, 0.05, (-0.02, 0, 0.52), HX, n=24)
    cyl("black", 0.22, 0.06, (0.55, 0, 0.52), HX, n=24, bevel=0.015)    # 顔
    ball("white", 0.075, (0.575, -0.09, 0.575), (0.5, 1, 1.15))
    ball("white", 0.075, (0.575, 0.09, 0.575), (0.5, 1, 1.15))
    ball("black", 0.038, (0.61, -0.085, 0.58), (0.5, 1, 1.2), 10)
    ball("black", 0.038, (0.61, 0.085, 0.58), (0.5, 1, 1.2), 10)
    ball("red", 0.05, (0.6, 0, 0.47), (0.7, 1, 1), 12)
    cyl("black", 0.075, 0.2, (0.36, 0, 0.84), n=16)                     # 煙突
    cyl("gold", 0.075, 0.09, (0.36, 0, 0.96), r2=0.125, n=16)
    ball("gold", 0.1, (0.08, 0, 0.77), (1, 1, 0.9))
    box("team", (0.42, 0.52, 0.5), (-0.4, 0, 0.55), bevel=0.05)         # 運転室
    for s in (-1, 1):
        box("glass", (0.2, 0.03, 0.18), (-0.4, s * 0.26, 0.66), bevel=0.02)
    box("glass", (0.03, 0.34, 0.14), (-0.185, 0, 0.7), bevel=0.01)
    box("white", (0.56, 0.62, 0.07), (-0.4, 0, 0.84), bevel=0.03)
    box("team_d", (0.4, 0.4, 0.05), (-0.4, 0, 0.89), bevel=0.02)
    box("gold", (0.1, 0.46, 0.1), (0.58, 0, 0.2), bevel=0.03)           # 前バンパー
    for i in range(-2, 3):
        box("red", (0.16, 0.05, 0.13), (0.64, i * 0.09, 0.12), (0, 0.6, 0), 0.01)


@asset("train_car")
def _():
    """社長が乗る客車（オープンデッキ）。"""
    wheels((-0.24, 0.24), 0.13)
    box("dark", (0.86, 0.42, 0.1), (0, 0, 0.22))
    box("team", (0.84, 0.54, 0.2), (0, 0, 0.36), bevel=0.05)
    box("gold", (0.86, 0.56, 0.04), (0, 0, 0.455), bevel=0.015)
    box("crimson", (0.12, 0.4, 0.42), (-0.28, 0, 0.62), bevel=0.05)     # 社長いす
    ball("lamp", 0.035, (0.43, 0.2, 0.36), n=8)
    ball("lamp", 0.035, (0.43, -0.2, 0.36), n=8)


import people  # noqa: E402,F401  社長と駅長


# ---------------------------------------------------------------- 線路とマス
@asset("track")
def _():
    """X 方向に長さ 2.0（1 マス分）。両端が隣のマスの中心。"""
    box("ballast", (2.0, 0.78, 0.07), (0, 0, 0.035), bevel=0.03)
    for i in range(6):
        box("dbrown", (0.13, 0.62, 0.05), (-0.833 + i * 0.3333, 0, 0.09), bevel=0)
    for s in (-1, 1):
        box("steel", (2.0, 0.055, 0.06), (0, s * 0.2, 0.14), bevel=0)


@asset("pier")
def _():
    """海の上の線路を支える橋脚。"""
    box("stone", (0.36, 0.9, 0.14), (0, 0, -0.05), bevel=0.03)
    for s in (-1, 1):
        cyl("stone", 0.1, 0.9, (0, s * 0.3, -0.5), n=10)


@asset("station")
def _():
    # ホーム（止まるマス）
    box("white", (1.5, 1.5, 0.14), (0, 0, 0.13), bevel=0.06)
    box("tint", (1.3, 1.3, 0.1), (0, 0, 0.18), bevel=0.05)
    # 駅舎は左奥に置く。真上（+Y）には縦の線路が通るので空けておく
    first = len(parts)
    box("cream", (1.24, 0.6, 0.52), (0, 0, 0.33), bevel=0.03)
    box("brown", (1.28, 0.64, 0.1), (0, 0, 0.1), bevel=0.02)
    gable("red", 1.24, 0.6, 0.36, (0, 0, 0.58), 0.1)
    box("cream", (0.4, 0.44, 0.42), (0, -0.12, 0.72), bevel=0.02)
    hip("red", 0.56, 0.6, 0.26, (0, -0.12, 0.92), 0.12)
    cyl("white", 0.125, 0.04, (0, -0.35, 0.77), HY, bevel=0.01)
    box("black", (0.018, 0.02, 0.08), (0, -0.375, 0.8), bevel=0)
    box("black", (0.06, 0.02, 0.018), (0.025, -0.375, 0.77), bevel=0)
    box("dbrown", (0.26, 0.04, 0.32), (0, -0.31, 0.3), bevel=0.01)
    for s in (-1, 1):
        box("lamp", (0.24, 0.04, 0.18), (s * 0.4, -0.3, 0.38), bevel=0.01)
    for o in parts[first:]:
        o.location = o.location * 0.8 + Vector((-0.98, 1.05, 0))
        o.scale = (0.8,) * 3


@asset("goal")
def _():
    """目的地のアーチ。"""
    for s in (-1, 1):
        cyl("red", 0.09, 2.1, (s * 1.0, 0.72, 1.05), n=14)
        for k in range(3):
            cyl("white", 0.094, 0.2, (s * 1.0, 0.72, 0.4 + k * 0.55), n=14)
        ball("gold", 0.16, (s * 1.0, 0.72, 2.2))
    box("crimson", (2.2, 0.14, 0.5), (0, 0.72, 1.95), bevel=0.05)
    box("gold", (2.06, 0.16, 0.36), (0, 0.72, 1.95), bevel=0.04)
    for i in range(5):  # 星
        a = math.pi / 2 + i * 2 * math.pi / 5
        box("white", (0.13, 0.2, 0.3), (math.cos(a) * 0.1, 0.72, 1.95 + math.sin(a) * 0.1), (0, math.pi / 2 - a, 0), 0.02)
    ball("white", 0.12, (0, 0.62, 1.95), (1, 0.4, 1))


# ---------------------------------------------------------------- 拠点（Lv1〜5）
def windows(w, zs, y, cols, color="win", s=0.13, h=0.13):
    for z in zs:
        for i in range(cols):
            box(color, (s, 0.03, h), ((i - (cols - 1) / 2) * (w / cols), y, z), bevel=0.01)


@asset("shop_1")
def _():
    box("tan", (0.62, 0.42, 0.26), (0, 0, 0.13))
    box("dbrown", (0.66, 0.46, 0.05), (0, 0, 0.27), bevel=0.01)
    for x in (-0.28, 0.28):
        for y in (-0.18, 0.18):
            cyl("brown", 0.025, 0.4, (x, y, 0.46), n=8)
    for i in range(6):
        box("team" if i % 2 == 0 else "white", (0.125, 0.62, 0.05), (-0.3125 + i * 0.125, 0, 0.7), (0.14, 0, 0), 0.01)
    for i, c in enumerate(("red", "yellow", "green")):
        ball(c, 0.065, (-0.18 + i * 0.18, -0.08, 0.33), n=10)


@asset("shop_2")
def _():
    box("cream", (0.74, 0.56, 0.5), (0, 0, 0.25))
    gable("team", 0.74, 0.56, 0.3, (0, 0, 0.5), 0.07)
    box("dbrown", (0.18, 0.04, 0.3), (0.18, -0.28, 0.17), bevel=0.01)
    box("glass", (0.3, 0.04, 0.2), (-0.16, -0.28, 0.24), bevel=0.01)
    for i in range(4):
        box("team" if i % 2 == 0 else "white", (0.18, 0.2, 0.04), (-0.27 + i * 0.18, -0.36, 0.42), (0.45, 0, 0), 0.01)


@asset("shop_3")
def _():
    box("white", (0.84, 0.62, 0.9), (0, 0, 0.45), bevel=0.04)
    for z in (0.34, 0.64):
        box("team", (0.87, 0.65, 0.06), (0, 0, z), bevel=0.015)
    windows(0.8, (0.49, 0.78), -0.315, 4)
    box("glass", (0.56, 0.04, 0.2), (0, -0.31, 0.15), bevel=0.01)
    box("team", (0.5, 0.1, 0.24), (0, -0.1, 1.04), bevel=0.03)
    cyl("gold", 0.08, 0.05, (0, -0.17, 1.04), HY, n=16)


@asset("shop_4")
def _():
    box("grey", (0.92, 0.74, 0.18), (0, 0, 0.09))
    box("steel", (0.76, 0.6, 1.3), (0, 0, 0.8), bevel=0.04)
    windows(0.72, [0.36 + i * 0.22 for i in range(5)], -0.305, 4, "win", 0.12, 0.14)
    for x in (-0.36, 0.36):
        box("team", (0.09, 0.64, 1.36), (x, 0, 0.83), bevel=0.02)
    box("team", (0.8, 0.64, 0.08), (0, 0, 1.5), bevel=0.02)
    box("grey", (0.26, 0.22, 0.16), (0.12, 0.08, 1.6))


@asset("shop_5")
def _():
    box("grey", (1.06, 0.9, 0.2), (0, 0, 0.1), bevel=0.04)
    box("glass", (0.8, 0.66, 1.2), (0, 0, 0.8), bevel=0.05)
    box("team", (0.62, 0.52, 0.7), (0, 0, 1.7), bevel=0.05)
    windows(0.76, [0.4 + i * 0.24 for i in range(5)], -0.335, 4, "win", 0.14, 0.1)
    windows(0.56, (1.55, 1.8), -0.265, 3, "lamp", 0.11, 0.12)
    for x in (-0.4, 0.4):
        box("gold", (0.07, 0.7, 1.24), (x, 0, 0.8), bevel=0.02)
    cyl("gold", 0.36, 0.16, (0, 0, 2.13), r2=0.2, n=8)
    cyl("steel", 0.03, 0.5, (0, 0, 2.45), n=8)
    ball("red", 0.06, (0, 0, 2.72), n=10)


# ---------------------------------------------------------------- 自然と名所
@asset("tree_pine")
def _():
    cyl("brown", 0.08, 0.3, (0, 0, 0.15), n=8)
    for i, (r, z) in enumerate(((0.42, 0.45), (0.33, 0.74), (0.22, 1.0))):
        cyl("pine_d" if i % 2 == 0 else "pine", r, 0.42, (0, 0, z), r2=0.03, n=9)


@asset("tree_round")
def _():
    cyl("brown", 0.07, 0.4, (0, 0, 0.2), n=8)
    blob("leaf", 0.36, (0, 0, 0.66), (1, 1, 0.9), 2, 0.05, 1)
    blob("leaf_d", 0.24, (0.22, 0.05, 0.52), sub=2, jitter=0.05, seed=2)
    blob("leaf", 0.22, (-0.2, -0.08, 0.54), sub=2, jitter=0.05, seed=3)


@asset("fuji")
def _():
    """富士山：裾の広がりを 4 段の円錐台で作る。"""
    prof = [(1.95, 0), (1.35, 0.5), (0.86, 1.3), (0.5, 2.25), (0.31, 2.85)]
    for i in range(4):
        (r1, z1), (r2, z2) = prof[i], prof[i + 1]
        cyl(("#5f9a5c", "#5f7fae", "#5574a6", "snow")[i], r1, z2 - z1, (0, 0, (z1 + z2) / 2), r2=r2, n=28)
    for i in range(9):  # 冠雪のぎざぎざ
        a = i * 2 * math.pi / 9
        cyl("snow", 0.17, 0.62, (math.cos(a) * 0.55, math.sin(a) * 0.55, 2.02), (math.pi + math.sin(a) * 0.55, -math.cos(a) * 0.55, 0), r2=0.02, n=6)
    cyl("#8fa8cf", 0.23, 0.05, (0, 0, 2.85), n=20)


@asset("castle")
def _():
    cyl("stone", 0.98, 0.5, (0, 0, 0.25), (0, 0, math.pi / 4), r2=0.74, n=4, bevel=0.03)
    z = 0.5
    for w, h in ((0.92, 0.36), (0.7, 0.32), (0.48, 0.3)):
        box("white", (w, w * 0.85, h), (0, 0, z + h / 2), bevel=0.015)
        windows(w * 0.9, (z + h * 0.45,), -w * 0.425 - 0.003, 3, "dark", 0.07, 0.1)
        hip("roof", w * 1.42, w * 1.28, 0.24, (0, 0, z + h), 0.5)
        z += h + 0.17
    gable("roof", 0.5, 0.42, 0.24, (0, 0, z + 0.02), 0.06)
    for s in (-1, 1):  # 鯱
        ball("gold", 0.06, (s * 0.27, 0, z + 0.32), (0.7, 0.7, 1.6), 8)


@asset("torii")
def _():
    for s in (-1, 1):
        cyl("red", 0.09, 1.3, (s * 0.5, 0, 0.65), r2=0.075, n=12)
        cyl("black", 0.11, 0.16, (s * 0.5, 0, 0.08), n=12)
    box("red", (1.3, 0.13, 0.1), (0, 0, 1.0), bevel=0.02)
    box("red", (1.6, 0.17, 0.12), (0, 0, 1.3), bevel=0.02)
    box("black", (1.74, 0.22, 0.07), (0, 0, 1.39), bevel=0.02)
    box("gold", (0.16, 0.06, 0.2), (0, 0, 1.15), bevel=0.01)


@asset("pagoda")
def _():
    box("stone", (1.0, 1.0, 0.14), (0, 0, 0.07))
    for i in range(5):
        w = 0.66 - i * 0.07
        box("crimson", (w, w, 0.24), (0, 0, 0.26 + i * 0.36), bevel=0.01)
        hip("roof", w * 1.7, w * 1.7, 0.16, (0, 0, 0.36 + i * 0.36), 0.4)
    cyl("gold", 0.03, 0.6, (0, 0, 2.2), n=8)
    for k in range(3):
        torus("gold", 0.07, 0.018, (0, 0, 2.15 + k * 0.1), n=12)


@asset("tower")
def _():
    """赤白の電波塔（実在の塔の模写ではない簡略形）。"""
    for sx in (-1, 1):
        for sy in (-1, 1):
            o = cyl("red", 0.07, 1.7, (sx * 0.26, sy * 0.26, 0.8), (sy * 0.2, -sx * 0.2, 0), n=6)
    for z, r in ((0.35, 0.44), (0.8, 0.31), (1.2, 0.2)):
        cyl("white", r * 1.25, 0.06, (0, 0, z), (0, 0, math.pi / 4), n=4)
    box("white", (0.46, 0.46, 0.2), (0, 0, 1.6), bevel=0.04)
    box("glass", (0.48, 0.48, 0.08), (0, 0, 1.61), bevel=0.02)
    cyl("red", 0.13, 0.7, (0, 0, 2.05), r2=0.07, n=8)
    cyl("white", 0.1, 0.1, (0, 0, 2.3), n=8)
    cyl("red", 0.035, 0.5, (0, 0, 2.6), n=6)


@asset("lighthouse")
def _():
    blob("rock", 0.6, (0, 0, 0), (1, 1, 0.4), 2, 0.1, 9, True)
    cyl("white", 0.26, 1.1, (0, 0, 0.75), r2=0.18, n=18)
    cyl("red", 0.235, 0.2, (0, 0, 0.75), r2=0.222, n=18)
    cyl("red", 0.26, 0.06, (0, 0, 1.32), n=18)
    cyl("lamp", 0.13, 0.2, (0, 0, 1.45), n=14)
    cyl("red", 0.2, 0.2, (0, 0, 1.64), r2=0.02, n=14)


@asset("onsen")
def _():
    for i in range(9):
        a = i * 2 * math.pi / 9
        blob("stone" if i % 2 else "rock", 0.2, (math.cos(a) * 0.58, math.sin(a) * 0.48, 0.08), sub=2, jitter=0.1, seed=i)
    cyl("sky", 0.55, 0.1, (0, 0, 0.09), n=20)
    for i, x in enumerate((-0.22, 0.02, 0.26)):
        for k in range(4):
            ball("white", 0.075 - k * 0.012, (x + math.sin(k * 1.7) * 0.07, 0.05, 0.28 + k * 0.14), n=8)


@asset("ferris")
def _():
    for s in (-1, 1):
        cyl("steel", 0.045, 1.3, (0.3, s * 0.2, 0.58), (0, -0.48, 0), n=8)
        cyl("steel", 0.045, 1.3, (-0.3, s * 0.2, 0.58), (0, 0.48, 0), n=8)
    box("cream", (0.7, 0.5, 0.12), (0, 0, 0.06))
    box("red", (0.3, 0.34, 0.2), (0.5, -0.3, 0.1))


@asset("ferris_wheel", ground=False)
def _():
    """中心が原点。実行時に回す。"""
    for s in (-1, 1):
        torus("chrome", 0.85, 0.035, (0, s * 0.12, 0), HY, 28)
    cyl("gold", 0.1, 0.36, (0, 0, 0), HY, n=12)
    for i in range(8):
        a = i * math.pi / 4
        box("white", (0.85, 0.03, 0.03), (math.cos(a) * 0.42, 0, math.sin(a) * 0.42), (0, -a, 0), 0)
        ball(("red", "yellow", "blue", "green")[i % 4], 0.13, (math.cos(a) * 0.85, 0, math.sin(a) * 0.85), (1, 0.9, 1.1), 10)
        ball("lamp", 0.035, (math.cos(a + 0.39) * 0.85, -0.14, math.sin(a + 0.39) * 0.85), n=6)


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


# ---------------------------------------------------------------- アカジン
@asset("akajin")
def _():
    """赤字の精：赤インクのしずく形。帳簿をかかえ、マイナス印の額当て。"""
    ball("red", 0.42, (0, 0, 0.52), (1, 0.92, 0.95), 24)
    cyl("red", 0.33, 0.5, (0.02, 0, 0.98), (0, 0.16, 0), r2=0.03, n=24)
    for i in range(5):  # 裾のインクだまり
        a = i * 2 * math.pi / 5
        ball("crimson", 0.15, (math.cos(a) * 0.28, math.sin(a) * 0.26, 0.13), (1, 1, 0.8), 12)
    for s in (-1, 1):
        ball("white", 0.135, (s * 0.15, -0.31, 0.64), (0.85, 0.6, 1.1), 14)
        ball("black", 0.058, (s * 0.13, -0.395, 0.63), (0.9, 0.5, 1.1), 10)
        box("black", (0.17, 0.05, 0.04), (s * 0.16, -0.375, 0.81), (0, s * 0.4, 0), 0.01)
        ball("crimson", 0.1, (s * 0.42, -0.12, 0.46), (1.2, 0.9, 0.8), 12)
        ball("pink", 0.05, (s * 0.27, -0.33, 0.49), (1, 0.4, 0.7), 8)
    ball("black", 0.13, (0, -0.33, 0.44), (1.3, 0.5, 0.7), 14)
    ball("pink", 0.08, (0.03, -0.41, 0.385), (0.9, 0.45, 1), 10)
    box("white", (0.3, 0.05, 0.13), (0.01, -0.315, 0.96), (-0.32, 0, 0), 0.02)
    box("black", (0.17, 0.05, 0.035), (0.01, -0.335, 0.96), (-0.32, 0, 0), 0.005)
    box("navy", (0.3, 0.09, 0.36), (0.47, -0.2, 0.38), (0.1, 0.15, 0.3), 0.02)
    box("white", (0.26, 0.095, 0.32), (0.475, -0.2, 0.38), (0.1, 0.15, 0.3), 0.01)


@asset("akajin_big")
def _():
    """大アカジン：角と王冠つき。"""
    ball("crimson", 0.72, (0, 0, 0.82), (1.08, 0.95, 0.95), 28)
    for i in range(7):
        a = i * 2 * math.pi / 7
        ball("#8f1230", 0.22, (math.cos(a) * 0.52, math.sin(a) * 0.46, 0.18), (1, 1, 0.8), 12)
    for s in (-1, 1):
        cyl("black", 0.15, 0.5, (s * 0.52, 0, 1.52), (0, s * 0.5, 0), r2=0.02, n=12)
        ball("yellow", 0.19, (s * 0.26, -0.56, 1.0), (1, 0.55, 0.8), 14)
        ball("black", 0.07, (s * 0.24, -0.665, 1.0), (0.7, 0.4, 1.2), 10)
        box("black", (0.36, 0.08, 0.08), (s * 0.27, -0.62, 1.19), (0, -s * 0.45, 0), 0.02)
        ball("crimson", 0.21, (s * 0.8, -0.2, 0.72), (1.1, 1, 0.9), 12)
        cyl("white", 0.05, 0.16, (s * 0.2, -0.66, 0.66), (math.pi, 0, 0), r2=0.005, n=8)
    ball("black", 0.28, (0, -0.52, 0.66), (1.3, 0.5, 0.6), 16)
    cyl("gold", 0.3, 0.2, (0, 0, 1.56), r2=0.34, n=16)
    for i in range(6):
        a = i * math.pi / 3
        cyl("gold", 0.09, 0.2, (math.cos(a) * 0.3, math.sin(a) * 0.3, 1.74), r2=0.01, n=8)


import scenery  # noqa: E402,F401  街・名所・生き物・乗り物
import squares  # noqa: E402,F401  マスの台・小物・特別なマスの建物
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
