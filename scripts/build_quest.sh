#!/bin/bash
# 星阙 3D 一键构建:备源码(主仓钉住的提交 + 头显版叠层)→ 前端(umi,UMI_ENV=quest)→ 计算引擎包 → 组装站点。
# 产物在 build/site。主仓源码取哪份见 scripts/horosa_src.sh(缺省 = 仓库根 HOROSA_REF 钉住的提交)。
# 只在本机构建,不签名、不上传(上架步骤见 docs/QUEST_PLAYBOOK.md §4,只能由账号持有人完成)。
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
QUEST=$(dirname "$HERE")
BUILD="$QUEST/build"
echo "[0/3] 源码"
SRC=$(bash "$HERE/horosa_src.sh")
UI="$SRC/Horosa-Web/astrostudyui"
PY=${HOROSA_QUEST_BUILD_PY:-python3}

echo "[1/3] 前端"
(
  cd "$UI"
  export NODE_OPTIONS=--openssl-legacy-provider UMI_ENV=quest BUILD_FOR_FILE=1 HOROSA_QUEST_APP_OUT="$BUILD/app"
  node scripts/patch-dom-align-zoom.js
  npx umi build
)
echo "[2/3] 计算引擎"
if [ "${HOROSA_QUEST_REUSE_ENGINE:-0}" = "1" ] && [ -f "$BUILD/engine/manifest.json" ]; then
  echo "  沿用已有引擎包(HOROSA_QUEST_REUSE_ENGINE=1;改过排盘源码时不要用)"
else
  "$PY" "$QUEST/engine/build_engine.py" "$BUILD/engine" --web "$SRC/Horosa-Web"
fi
echo "[3/3] 组装站点"
"$PY" "$HERE/assemble_site.py" --app "$BUILD/app" --engine "$BUILD/engine" --out "$BUILD/site" --src "$SRC"
