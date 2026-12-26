#!/usr/bin/env bash
# 头显版引擎验收:同一批用例,桌面版运行时(原生)对照打好的引擎包(Pyodide),按「数值等价」合同判定。
# 用法:bash verify_engine.sh <引擎目录> [工作目录]
#   原生一侧跑的是与引擎包同一份主仓源码(build/horosa-src,由 scripts/horosa_src.sh 备好,见其取源规则;
#   引擎包是从别的展开树打的,就用 HOROSA_QUEST_WEB=<那棵树的 Horosa-Web> 指给它);
#   原生解释器缺省取主仓检出里的 runtime/mac/python(桌面版内置运行时),可用 HOROSA_QUEST_NATIVE_PY 覆盖。
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
QUEST="$(cd "${HERE}/../.." && pwd)"
REPO="${HOROSA_REPO:-$(cd "${QUEST}/.." && pwd)/Horosa-Public}"
WEB="${HOROSA_QUEST_WEB:-}"
[ -n "${WEB}" ] || WEB="$(bash "${QUEST}/scripts/horosa_src.sh")/Horosa-Web"
WEB="$(cd "${WEB}" && pwd)"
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

native(){ ( cd "${WEB}/astropy" && PYTHONPATH="${QUEST}/engine/py:${WEB}/astropy:${WEB}/flatlib-ctrad2:${HERE}" HOROSA_DESKTOP_MONGO_OPTIONAL=1 PYTHONDONTWRITEBYTECODE=1 "${NATIVE_PY}" "$@" ); }

python3 "${HERE}/compare_selftest.py"
python3 "${HERE}/release_filter_selftest.py"
native "${HERE}/numpy_selftest.py" | tail -n 5
native "${HERE}/cusps_selftest.py" | tail -n 5
native "${HERE}/pool_selftest.py" | tail -n 5
python3 "${HERE}/cases.py" > "${WORK}/cases.json"
echo "▶ 原生(${NATIVE_PY})"
native "${HERE}/run_cases.py" "${WORK}/cases.json" "${WORK}/native.ndjson" native > "${WORK}/native.log" 2>&1 || { tail -n 20 "${WORK}/native.log"; exit 1; }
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
for mode in snapshot plain; do for t in cusps_selftest.py pool_selftest.py; do node "${HERE}/run_wasm.mjs" "${ENGINE}" "${WORK}/cases.json" "${WORK}/unused" "${mode}" "${t}"; done; done
node "${HERE}/slices.mjs" "${ENGINE}"
