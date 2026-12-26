#!/bin/bash
# 星阙 3D 一键构建:备源码(主仓钉住的提交 + 头显版叠层)→ 前端(umi,UMI_ENV=quest)→ 计算引擎包 → 组装站点。
# 产物在 build/site。主仓源码取哪份见 scripts/horosa_src.sh(缺省 = 仓库根 HOROSA_REF 钉住的提交)。
# 只在本机构建,不签名、不上传(上架步骤见 docs/QUEST_PLAYBOOK.md §4,只能由账号持有人完成)。
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
QUEST=$(dirname "$HERE")
BUILD="$QUEST/build"
# 上一份站点的来历记录先作废:这次哪一步停下,都不会留着一张对不上的
rm -f "$BUILD/site.source"
echo "[0/3] 源码"
SRC=$(bash "$HERE/horosa_src.sh")
UI="$SRC/Horosa-Web/astrostudyui"
PY=${HOROSA_QUEST_BUILD_PY:-python3}
# 打包以后注释就没了,查不出来:先查源码树里没有不随发布走的记号,再查英文界面表跟得上主仓的文案
"$PY" "$QUEST/engine/release_filter.py" --check "$SRC/Horosa-Web"
node "$HERE/make_ui_en.mjs" --check "$UI"
for t in "$QUEST/engine/verify/release_filter_selftest.py" "$HERE"/test_*.py; do
  "$PY" "$t" >/dev/null 2>&1 || { echo "自检没过:$t" >&2; "$PY" "$t" >&2 || exit 1; }
done

echo "[1/3] 前端"
(
  cd "$UI"
  export NODE_OPTIONS=--openssl-legacy-provider UMI_ENV=quest BUILD_FOR_FILE=1 HOROSA_QUEST_APP_OUT="$BUILD/app"
  node scripts/patch-dom-align-zoom.js
  npx umi build
)
echo "[2/3] 计算引擎"
# HOROSA_QUEST_REUSE_ENGINE=1:已有的包正是从这一份源码做的就沿用,不是照常重做(build_engine.py 自己认)
REUSE=; [ "${HOROSA_QUEST_REUSE_ENGINE:-0}" != 1 ] || REUSE=--reuse
"$PY" "$QUEST/engine/build_engine.py" "$BUILD/engine" --web "$SRC/Horosa-Web" $REUSE
echo "[3/3] 组装站点"
"$PY" "$HERE/assemble_site.py" --app "$BUILD/app" --engine "$BUILD/engine" --out "$BUILD/site" --src "$SRC"
# 这份站点是从哪份源码来的、能不能发布:记在 build/site.source,发站脚本照着核对
"$PY" "$HERE/check_deployable.py" --stamp "$BUILD/site" --src "$SRC"
