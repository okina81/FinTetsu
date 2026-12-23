#!/bin/sh
# 3D モデル・立ち絵・アイコンをまとめて作り直す。使い方: sh blender/build.sh [blender の場所]
set -e
cd "$(dirname "$0")/.."
B="${1:-blender}"
"$B" --background --factory-startup --python blender/build_assets.py
for i in 0 1 2; do
  "$B" --background blender/fintetsu.blend --python blender/render_portraits.py -- $i/3 &
done
wait
