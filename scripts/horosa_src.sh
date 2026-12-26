#!/bin/bash
# 备好「桌面版源码 + 头显版前端叠层」的构建树,打印它的路径(stdout 只有这一行)。
#
# 头显版自己不带任何计算 / 渲染代码:前端组件、计算引擎(astropy / flatlib)一律取自星阙主仓的某个提交,
# 头显版只叠上自己的入口(app/quest → src/quest、app/.umirc.quest.js)。主仓里因此零头显专属文件。
#
# 取哪份主仓源码(按优先级):
#   HOROSA_WORKTREE=<目录>   直接拿一份主仓文件(含未提交改动)同步过来 —— 主仓还没发布时跟着做用。
#                            别直接指主仓检出(别人正在改),先抄一份快照(带 .taken 记号),指那一份
#   HOROSA_REF=<提交>         主仓里的某个提交
#   仓库根的 HOROSA_REF 文件    缺省:钉住的提交(发版只用这个,保证可复现)
# 主仓 = 星阙的公开仓(发出去的头显版必须能从公开源码完整构建)。位置:HOROSA_REPO,缺省为本仓同级的 Horosa-Public;
# 都没有就把公开仓克隆到 build/horosa-repo。
# 头显版需要的主仓接口改动不进星阙仓:放在本仓 app/host/horosa-hooks.patch,展开源码后打上去(见文末)。
# node_modules 借主仓检出里的(那里 npm install 过);也可用 HOROSA_NODE_MODULES 指向一份同版本依赖。
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
QUEST=$(dirname "$HERE")
HOROSA_URL=https://github.com/Horace-Maxwell/Horosa-Web-App-comprehensively-improved-MacOS.git
REPO=${HOROSA_REPO:-$(cd "$QUEST/.." && pwd)/Horosa-Public}
if [ -z "${HOROSA_REPO:-}" ] && [ ! -e "$REPO/.git" ]; then
  REPO="$QUEST/build/horosa-repo"
  [ -e "$REPO/.git" ] || { echo "  克隆星阙公开仓到 $REPO" >&2; git clone -q --filter=blob:none "$HOROSA_URL" "$REPO" >&2; }
fi
SRC=${HOROSA_SRC_DIR:-$QUEST/build/horosa-src}
HOST_PATCH="$QUEST/app/host/horosa-hooks.patch"
UI_REL=Horosa-Web/astrostudyui
# 前端 / 计算引擎之外:Java 服务层源码(头显版移植了它的口径,读源码测试逐键对照)与许可 / 第三方声明(关于页引用、站点随附全文)
PARTS=(Horosa-Web/astrostudyui Horosa-Web/astropy Horosa-Web/flatlib-ctrad2 Horosa-Web/astrostudysrv THIRD_PARTY_NOTICES.md LICENSE)

[ -d "$REPO/.git" ] || [ -f "$REPO/.git" ] || { echo "找不到星阙主仓:$REPO(设 HOROSA_REPO)" >&2; exit 2; }
NODE_MODULES=${HOROSA_NODE_MODULES:-$REPO/$UI_REL/node_modules}
[ -d "$NODE_MODULES" ] || { echo "找不到 node_modules:$NODE_MODULES(在主仓检出的 $UI_REL 下 npm install,或设 HOROSA_NODE_MODULES)" >&2; exit 2; }

if [ -n "${HOROSA_WORKTREE:-}" ]; then
  WT=$(cd "$HOROSA_WORKTREE" && pwd)
  # 同一份快照、同一份补丁就沿用展开的树(直接在里头改、改完 make_host_patch.sh 的那一段不会被盖掉)
  KEY="worktree:$WT taken:$(shasum -a 256 "$WT/.taken" 2>/dev/null | cut -c1-16) strip:$(shasum -a 256 "$QUEST/engine/release_filter.py" | cut -c1-16) host:$(shasum -a 256 "$HOST_PATCH" 2>/dev/null | cut -c1-16)"
  if [ -f "$WT/.taken" ] && [ "$(cat "$SRC/.horosa-ref" 2>/dev/null)" = "$KEY" ]; then
    echo "  源码沿用快照 $WT(已展开)" >&2
  else
    mkdir -p "$SRC"
    for p in "${PARTS[@]}"; do
      if [ -f "$WT/$p" ]; then cp "$WT/$p" "$SRC/$p"; continue; fi
      mkdir -p "$SRC/$p"
      # 只排除构建缓存 / 产物(注意别写成 .umi* —— 会连 .umirc.js 一起排掉)
      rsync -a --delete --exclude node_modules --exclude '/src/.umi' --exclude '/src/.umi-*' --exclude '/dist' --exclude '/dist-*' \
        --exclude __pycache__ --exclude target --exclude /src/quest --exclude /.umirc.quest.js "$WT/$p/" "$SRC/$p/"
    done
    # 主仓检出里标着「不随发布走」的源码不许进头显版(公开提交里本来就没有):就地剔掉。先写个占位记号(剔的时候要认),剔完才算展开好
    echo "未完成" > "$SRC/.horosa-ref"
    python3 "$QUEST/engine/release_filter.py" --strip "$SRC" >&2
    echo "$KEY" > "$SRC/.horosa-ref"
    echo "  源码取自 $WT(含未提交改动)" >&2
  fi
else
  REF=${HOROSA_REF:-$(tr -d '[:space:]' < "$QUEST/HOROSA_REF")}
  SHA=$(git -C "$REPO" rev-parse --verify -q "$REF^{commit}") || { git -C "$REPO" fetch -q origin >&2 || true; SHA=$(git -C "$REPO" rev-parse --verify "$REF^{commit}"); } || { echo "主仓里没有提交 $REF" >&2; exit 2; }
  # 取哪些目录、补丁内容也算进缓存键:改了 PARTS 或补丁要重新展开(补丁打在展开的树上,不重展开就叠两遍)
  KEY="$SHA ${PARTS[*]} host:$(shasum -a 256 "$HOST_PATCH" 2>/dev/null | cut -c1-16)"
  if [ "$(cat "$SRC/.horosa-ref" 2>/dev/null)" != "$KEY" ]; then
    rm -rf "$SRC"
    mkdir -p "$SRC"
    git -C "$REPO" archive "$SHA" "${PARTS[@]}" | tar -x -C "$SRC"
    echo "$KEY" > "$SRC/.horosa-ref"
    echo "  源码取自主仓提交 ${SHA:0:9}" >&2
  else
    echo "  源码沿用主仓提交 ${SHA:0:9}(已展开)" >&2
  fi
fi

# 打头显版对主仓的补丁。build/ 在本仓工作区里:挡住 git 往上找仓库,补丁路径按展开的源码树根算
if [ -f "$HOST_PATCH" ]; then
  host_apply(){ (cd "$SRC" && GIT_CEILING_DIRECTORIES="$QUEST/build" git apply "$@" "$HOST_PATCH"); }
  if host_apply --check 2>/dev/null; then
    host_apply
    echo "  已打头显版补丁 app/host/horosa-hooks.patch" >&2
  elif host_apply --reverse --check 2>/dev/null; then
    echo "  头显版补丁已在源码里(沿用展开的树,或主仓检出本就带着这些改动)" >&2
  else
    echo "头显版补丁打不上:主仓这几处改过了,在新底稿上重做 app/host/horosa-hooks.patch" >&2
    host_apply --check >&2 || true
    exit 2
  fi
fi

ln -sfn "$NODE_MODULES" "$SRC/$UI_REL/node_modules"
# 叠层:头显版入口与构建配置(每次都重新同步,删掉的文件也跟着删)
mkdir -p "$SRC/$UI_REL/src/quest"
rsync -a --delete "$QUEST/app/quest/" "$SRC/$UI_REL/src/quest/"
cp "$QUEST/app/.umirc.quest.js" "$SRC/$UI_REL/.umirc.quest.js"
# 发行配置单一出处在本仓 config/,前端(关于页)从叠层里的副本读
cp "$QUEST/config/quest_release.json" "$SRC/$UI_REL/src/quest/quest_release.json"
echo "$SRC"
