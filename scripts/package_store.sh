#!/usr/bin/env bash
# 上架打包前自检 + 打包命令(只读检查;签名、打包、上传都由用户本人在终端执行,本脚本不碰密钥)。
# 用法:bash package_store.sh <站点地址,https,以 / 结尾>
# 检查:源代码地址已填(AGPL)· 签名指纹已填 · 站点 https 可达 · 清单 / 隐私页 / 网站根下的 assetlinks.json 可取且包名与指纹对得上。
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
QUEST="$(dirname "$HERE")"
CFG="$QUEST/config/quest_release.json"
SITE="${1:?站点地址,例如 https://example.com/3d/}"
fail=0
say(){ printf '%s %s\n' "$1" "$2"; }
# 取配置:字符串原样;列表输出 JSON;缺键 / null 一律空串(缺键不能被当成「已填」)。路径与键名经参数传入,不拼进代码
cfg(){ python3 - "$CFG" "$1" <<'PY'
import json, sys
v = json.load(open(sys.argv[1], encoding='utf-8')).get(sys.argv[2])
print(v if isinstance(v, str) else (json.dumps([x for x in v if isinstance(x, str) and x.strip()]) if isinstance(v, list) else ''))
PY
}

PKG="$(cfg packageName)"
SRC="$(cfg sourceUrl)"
FPS="$(cfg signingSha256)"
case "$SITE" in https://*/) ;; *) say '✗' "站点地址须是 https 且以 / 结尾:$SITE"; exit 2;; esac
ORIGIN="$(python3 -c 'import sys;from urllib.parse import urlsplit;u=urlsplit(sys.argv[1]);print(f"{u.scheme}://{u.netloc}")' "$SITE")"

[ -n "$SRC" ] && say '✓' "源代码地址:$SRC" || { say '✗' '源代码地址(quest_release.json 的 sourceUrl)没填:应用含 AGPL-3.0 代码,发布前必须向用户提供完整源代码'; fail=1; }
[ -n "$FPS" ] && [ "$FPS" != "[]" ] && say '✓' "签名指纹:$FPS" || { say '✗' '签名证书指纹(signingSha256)没填:先建签名密钥,用 keytool 读出 SHA256 填进去再重新构建站点'; fail=1; }

for path in manifest.webmanifest privacy.html sw.js licenses/LICENSE.html; do
  code="$(curl -s -o /dev/null -w '%{http_code}' "${SITE}${path}")"
  [ "$code" = 200 ] && say '✓' "${SITE}${path}" || { say '✗' "${SITE}${path} → HTTP $code"; fail=1; }
done
AL="$(curl -s "${ORIGIN}/.well-known/assetlinks.json" || true)"
if python3 - "$AL" "$PKG" "$FPS" <<'PY'
import json, sys
body, pkg = sys.argv[1], sys.argv[2]
fps = json.loads(sys.argv[3] or '[]')
try:
    stmts = json.loads(body)
except Exception:
    sys.exit(1)
ok = any(s.get('target', {}).get('package_name') == pkg and set(fps) <= set(s.get('target', {}).get('sha256_cert_fingerprints', [])) for s in stmts)
sys.exit(0 if ok and fps else 1)
PY
then say '✓' "${ORIGIN}/.well-known/assetlinks.json 包名与指纹对得上"
else say '✗' "${ORIGIN}/.well-known/assetlinks.json 取不到,或包名 / 指纹对不上(须放在网站根下,不是站点子路径下)"; fail=1
fi

if [ "$fail" != 0 ]; then
  echo; echo '有未过项,先处理再打包。'; exit 1
fi
cat <<CMD

全部通过。以下由你本人在终端执行(签名密码只在你自己的终端里输入):

  npm install --global @meta-quest/bubblewrap-cli
  mkdir -p "${QUEST}/twa" && cd "${QUEST}/twa"      # 本仓里的 twa/(git 不跟踪;签名密钥 android.keystore 在这里,丢了就再也发不了更新)
  bubblewrap init --manifest=${SITE}manifest.webmanifest --metaquest
      # 包名填 ${PKG};模式选 immersive(点图标即站进天球;出来后是平面界面,调整在天球里的面板上)
      # 头显上试装若退出天球后没回到平面界面,改选 2D 重打(仍可一键进天球)
  bubblewrap build
  adb install app-release-signed.apk      # 先在头显上装来试
CMD
