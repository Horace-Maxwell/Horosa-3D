#!/usr/bin/env bash
# 把应用包与网站互认文件 assetlinks.json 发布到「网站根」下的 /.well-known/。
# 站点挂在 https://<owner>.github.io/<repo>/ 这种子路径时,根 = 用户主页仓 <owner>/<owner>.github.io。
# 用法:bash scripts/publish_assetlinks.sh [owner/owner.github.io](缺省 Horace-Maxwell/Horace-Maxwell.github.io)
# 内容取自 config/quest_release.json 的 packageName / signingSha256;主页仓若走 Jekyll,补上 include .well-known(否则点目录不发布)。
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
QUEST=$(dirname "$HERE")
REPO=${1:-Horace-Maxwell/Horace-Maxwell.github.io}
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
git clone -q --depth 1 "https://github.com/${REPO}.git" "$TMP/site"
mkdir -p "$TMP/site/.well-known"
python3 - "$QUEST/config/quest_release.json" "$TMP/site/.well-known/assetlinks.json" <<'PY'
import json, sys
cfg = json.load(open(sys.argv[1], encoding='utf-8'))
fps = [x.strip() for x in cfg.get('signingSha256', []) if x.strip()]
if not fps:
    sys.exit('signingSha256 没填')
path = sys.argv[2]
try:
    links = json.load(open(path, encoding='utf-8'))
except Exception:
    links = []
links = [s for s in links if s.get('target', {}).get('package_name') != cfg['packageName']]
links.append({'relation': ['delegate_permission/common.handle_all_urls'],
              'target': {'namespace': 'android_app', 'package_name': cfg['packageName'], 'sha256_cert_fingerprints': fps}})
json.dump(links, open(path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
PY
if [ ! -f "$TMP/site/.nojekyll" ]; then
  CFG="$TMP/site/_config.yml"
  if ! grep -qs '\.well-known' "$CFG"; then
    if grep -qs '^include:' "$CFG"; then
      sed -i '' 's/^include:.*/&\n  - .well-known/' "$CFG"
    else
      printf '%s\n' 'include:' '  - .well-known' >> "$CFG"
    fi
  fi
fi
cd "$TMP/site"
git add .well-known/assetlinks.json
[ -f _config.yml ] && git add _config.yml
if git diff --cached --quiet; then echo "✓ 已是最新,无需发布"; exit 0; fi
git -c user.name="$(gh api user -q .name 2>/dev/null || echo Horosa)" \
  -c user.email="$(gh api user -q '"\(.id)+\(.login)@users.noreply.github.com"')" \
  commit -q -m "星阙 3D 应用包与网站互认(.well-known/assetlinks.json)"
git push -q origin HEAD
OWNER=${REPO%%/*}
echo "✓ 已发布。几分钟后:https://$(echo "$OWNER" | tr '[:upper:]' '[:lower:]').github.io/.well-known/assetlinks.json"
