#!/usr/bin/env bash
# 商店素材一键生成(无头,不开可见窗口):截图 → 封面 / 头图 / 图标,全部落在 build/store/。
# 前提:站点已构建(build_quest.sh)并由 serve_site.py 在本机起着。
# 用法:bash store_assets.sh <playwright-core 目录> <chrome-headless-shell 路径> [站点地址,默认 http://127.0.0.1:8813/]
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
QUEST="$(dirname "$HERE")"
PW="${1:?playwright-core 目录}"
EXE="${2:?chrome-headless-shell 路径}"
URL="${3:-http://127.0.0.1:8813/}"
OUT="$QUEST/build/store"
mkdir -p "$OUT/shots"
node "$HERE/store_shots.mjs" "$PW" "$EXE" "$URL" "$OUT/shots"
node "$HERE/store_scene_shots.mjs" "$PW" "$EXE" "$URL" "$OUT/scene"
python3 "$HERE/make_store_art.py" "$OUT/shots" "$OUT"
python3 "$HERE/make_store_art.py" "$OUT/shots" "$OUT" en
ls -1 "$OUT" "$OUT/en" "$OUT/screenshots"
