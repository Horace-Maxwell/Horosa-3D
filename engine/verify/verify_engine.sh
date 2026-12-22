#!/usr/bin/env bash
# 头显版引擎验收:同一批用例,桌面版运行时(原生)对照打好的引擎包(Pyodide),按「数值等价」合同判定。
# 用法:bash verify_engine.sh <引擎目录> [工作目录]
#   原生一侧跑的是与引擎包同一份主仓源码(build/horosa-src,由 scripts/horosa_src.sh 备好,见其取源规则);
#   原生解释器缺省取主仓检出里的 runtime/mac/python(桌面版内置运行时),可用 HOROSA_QUEST_NATIVE_PY 覆盖。
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
QUEST="$(cd "${HERE}/../.." && pwd)"
REPO="${HOROSA_REPO:-$(cd "${QUEST}/.." && pwd)/Horosa-Public}"
SRC="$(bash "${QUEST}/scripts/horosa_src.sh")"
WEB="${SRC}/Horosa-Web"
ENGINE="$(cd "$1" && pwd)"
WORK="${2:-$(mktemp -d)}"
mkdir -p "${WORK}"
NATIVE_PY="${HOROSA_QUEST_NATIVE_PY:-}"
if [ -z "${NATIVE_PY}" ]; then
  for cand in "${REPO}/runtime/mac/python/bin/python3" "${QUEST}"/../*/runtime/mac/python/bin/python3 "$(git -C "${REPO}" rev-parse --path-format=absolute --git-common-dir 2>/dev/null | sed 's#/.git$##')/runtime/mac/python/bin/python3"; do
    if [ -x "${cand}" ]; then NATIVE_PY="${cand}"; break; fi
  done
fi
[ -x "${NATIVE_PY}" ] || { echo "找不到原生解释器(设 HOROSA_QUEST_NATIVE_PY)"; exit 2; }

python3 "${HERE}/compare_selftest.py"
python3 "${HERE}/cases.py" > "${WORK}/cases.json"
echo "▶ 原生(${NATIVE_PY})"
( cd "${WEB}/astropy" && PYTHONPATH="${QUEST}/engine/py:${WEB}/astropy:${WEB}/flatlib-ctrad2:${HERE}" HOROSA_DESKTOP_MONGO_OPTIONAL=1 \
  "${NATIVE_PY}" "${HERE}/run_cases.py" "${WORK}/cases.json" "${WORK}/native.ndjson" native > /dev/null 2>&1 )
# 头显上两条启动路(内存快照 / 逐个导入)各跑一遍,都要对得上原生
for mode in snapshot plain; do
  echo "▶ Pyodide(${ENGINE}) · ${mode}"
  node "${HERE}/run_wasm.mjs" "${ENGINE}" "${WORK}/cases.json" "${WORK}/pyodide-${mode}.ndjson" "${mode}" &
done
wait
for mode in snapshot plain; do
  [ -s "${WORK}/pyodide-${mode}.ndjson" ] || { echo "${mode} 没跑出结果"; exit 1; }
  echo "▶ 对拍 · ${mode}"
  python3 "${HERE}/compare.py" "${WORK}/cases.json" "${WORK}/native.ndjson" "${WORK}/pyodide-${mode}.ndjson"
done
# 随包的亮星星表(前端直接读的 stars.json):与原生当场导出的逐项对照,个数、名字一致,数字差不超过 1e-9
echo "▶ 星表"
( cd "${WEB}/astropy" && PYTHONPATH="${QUEST}/engine/py:${WEB}/astropy:${WEB}/flatlib-ctrad2" HOROSA_DESKTOP_MONGO_OPTIONAL=1 \
  "${NATIVE_PY}" -c 'import sys, horosa_engine; open(sys.argv[1], "w", encoding="utf-8").write(horosa_engine.export_stars())' "${WORK}/native-stars.json" > /dev/null 2>&1 )
python3 "${HERE}/compare_stars.py" "${WORK}/native-stars.json" "${ENGINE}/stars.json"
