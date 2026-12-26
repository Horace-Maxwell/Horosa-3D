#!/usr/bin/env bash
# 把 build/site 发布到 GitHub Pages(源码仓的 gh-pages 分支),并打开 Pages。
# 用法:bash scripts/deploy_pages.sh [owner/repo](缺省 Horace-Maxwell/Horosa-3D)
# 前提:gh 已登录;仓库是公开的(免费账号的非公开仓库不能开 Pages)。站点地址 = https://<owner>.github.io/<repo>/
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
QUEST=$(dirname "$HERE")
REPO=${1:-Horace-Maxwell/Horosa-3D}
SITE="$QUEST/build/site"
[ -f "$SITE/manifest.webmanifest" ] || { echo "没有 build/site,先 bash scripts/build_quest.sh" >&2; exit 2; }
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
rsync -a "$SITE/" "$TMP/"
# 只发「钉住的公开提交 + 已提交的补丁与头显版源码」完整构建出来、之后没动过的那一份;核对的就是抄出来要发的这一份
python3 "$HERE/check_deployable.py" "$TMP" --source "$QUEST/build/site.source" >&2 || exit 2
touch "$TMP/.nojekyll"   # 不经 Jekyll:原样发布全部文件
VER=$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1])).get("version",""))' "$QUEST/config/quest_release.json")
git -C "$TMP" init -q -b gh-pages
git -C "$TMP" add .
git -C "$TMP" -c user.name="$(gh api user -q .name 2>/dev/null || echo Horosa)" \
  -c user.email="$(gh api user -q '"\(.id)+\(.login)@users.noreply.github.com"')" \
  commit -q -m "站点:星阙 3D ${VER}"
git -C "$TMP" push -q -f "https://github.com/${REPO}.git" gh-pages
gh api -X POST "repos/${REPO}/pages" -f 'source[branch]=gh-pages' -f 'source[path]=/' >/dev/null 2>&1 \
  || gh api -X PUT "repos/${REPO}/pages" -f 'source[branch]=gh-pages' -f 'source[path]=/' >/dev/null
OWNER=${REPO%%/*}; NAME=${REPO#*/}
echo "✓ 已发布。几分钟后可访问:https://$(echo "$OWNER" | tr '[:upper:]' '[:lower:]').github.io/${NAME}/"
