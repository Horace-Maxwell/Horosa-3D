#!/usr/bin/env bash
# 商店素材一键生成(无头,不开可见窗口):模拟头显进真的沉浸画面拍照 → 截图、封面、头图、图标,全部落在 build/store/。
# 前提:站点已构建(build_quest.sh)并由 serve_site.py 在本机起着。
# 用法:bash store_assets.sh <playwright-core 目录> <chrome-headless-shell 路径> <iwer 目录> [站点地址,默认 http://127.0.0.1:8813/]
# 上传用的在 build/store/upload/<语言>/:五张截图(2560×1440、24 位、不带界面;另有湖边日落、站在浑天仪里两张在 build/store/vr/<语言>/ 备选);封面在 build/store/ 与 build/store/en/
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
QUEST="$(dirname "$HERE")"
PW="${1:?playwright-core 目录}"
EXE="${2:?chrome-headless-shell 路径}"
IWER="${3:?iwer 目录}"
URL="${4:-http://127.0.0.1:8813/}"
OUT="$QUEST/build/store"
shoot(){   # 语言 模块 子目录。先清掉上回拍的:这回少拍了哪一张要当场看出来,不能拿旧的顶上
	rm -f "$OUT/vr/$1/$3"/*.png
	XR_SIM_LANG="$1" XR_SIM_SIZE=2560x1440 PROBE_MODULE="$2" PROBE_JS="$HERE/store_vr.probe.js" node "$HERE/xr_sim.mjs" "$PW" "$EXE" "$IWER" "$URL" "$OUT/vr/$1/$3" probe
}
for lang in zh en; do
	if [ "$lang" = zh ]; then sky=天文馆; chart='3D 星盘'; else sky=Planetarium; chart='3D chart'; fi
	shoot "$lang" "$sky" sky
	shoot "$lang" "$chart" chart
	python3 "$HERE/make_store_art.py" "$OUT/vr" "$OUT" "$lang"
	python3 - "$HERE" "$OUT/vr/$lang" "$OUT/upload/$lang" <<'PY'
import sys
from pathlib import Path
from PIL import Image
sys.path.insert(0, sys.argv[1])
from check_listing import SHOTS, SIZE     # 哪五张、叫什么,那边定:交之前查的也是它
src, out = Path(sys.argv[2]), Path(sys.argv[3])
out.mkdir(parents=True, exist_ok=True)
for old in out.glob('*.png'):     # 后台正好要五张:上回的名字不同,留着就多了
    old.unlink()
for name, rel in SHOTS:
    im = Image.open(src / rel).convert('RGB')
    assert im.size == SIZE, (rel, im.size)
    im.save(out / f'{name}.png')
PY
done
ls -1 "$OUT" "$OUT/en"
python3 "$HERE/check_listing.py"
