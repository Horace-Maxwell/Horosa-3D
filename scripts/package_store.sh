#!/usr/bin/env bash
# 上架打包前自检 + 打包命令(只读检查;签名、打包、上传都由用户本人在终端执行,本脚本不碰密钥)。
# 用法:bash package_store.sh <站点地址,https,以 / 结尾>
# 检查:版本号与打包工程(twa/twa-manifest.json)一致 · 源代码地址已填(AGPL)· 签名指纹已填 · 站点 https 可达 · 清单 / 隐私页 / 网站根下的 assetlinks.json 可取且包名与指纹对得上。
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

# 版本号只在 config/quest_release.json 一处定(「关于」页写的就是它);商店包的 appVersionName 要跟它一样,用户报的版本才对得上
VER="$(cfg version)"
TWA="$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1], encoding="utf-8")).get("appVersionName") or "")' "$QUEST/twa/twa-manifest.json" 2>/dev/null || true)"
if [ ! -f "$QUEST/twa/twa-manifest.json" ]; then say '·' "还没有打包工程 twa/:建的时候版本名填 $VER"
elif [ -n "$VER" ] && [ "$VER" = "$TWA" ]; then say '✓' "版本号:$VER"
else say '✗' "版本号对不上:应用里写的是 ${VER:-空},打包工程 twa/twa-manifest.json 是 ${TWA:-空}。发新包先把 appVersionName 改成 ${VER:-空}、appVersionCode 加一"; fail=1; fi

# 打包工程的安卓清单照 Meta 现行要求(VRC.Quest.Packaging.1);twa/ 不进仓,重生成会丢掉手改的这几处
MF="$QUEST/twa/app/src/main/AndroidManifest.xml"
if [ -f "$MF" ]; then
  if python3 - "$MF" "$QUEST/twa/app/build.gradle" <<'PY'
import re, sys
import xml.etree.ElementTree as ET
A = '{http://schemas.android.com/apk/res/android}'
root, gradle, bad = ET.parse(sys.argv[1]).getroot(), open(sys.argv[2], encoding='utf-8').read(), []
sdk = {k: int((re.search(k + r'\s+(\d+)', gradle) or [0, 0])[1]) for k in ('minSdkVersion', 'targetSdkVersion')}
if not 29 <= sdk['minSdkVersion'] <= 34: bad.append(f"minSdkVersion {sdk['minSdkVersion']}(要 29–34,建议 32)")
if sdk['targetSdkVersion'] != 34: bad.append(f"targetSdkVersion {sdk['targetSdkVersion']}(要 34)")
if root.get(A + 'installLocation') != 'auto': bad.append('installLocation 不是 auto')
if not any(f.get(A + 'name') == 'android.hardware.vr.headtracking' and f.get(A + 'required') == 'true' for f in root.iter('uses-feature')): bad.append('headtracking 的 required 不是 true')
main = [a for a in root.iter('activity') if any(c.get(A + 'name') == 'android.intent.category.LAUNCHER' for c in a.iter('category'))]
if not main or main[0].get(A + 'excludeFromRecents') != 'true': bad.append('启动用的那个 activity 没有 excludeFromRecents="true"')
# 只支持 Quest 3 / 3S(账号持有人定的);这两条要写在 <application> 下面
meta = {m.get(A + 'name'): m.get(A + 'value') for m in (root.find('application') if root.find('application') is not None else root).findall('meta-data')}
if set((meta.get('com.oculus.supportedDevices') or '').split('|')) != {'quest3', 'quest3s'}: bad.append(f"com.oculus.supportedDevices 是 {meta.get('com.oculus.supportedDevices')}(要 quest3|quest3s)")
if meta.get('com.meta.store.defaultDeviceTargets') != 'quest3+': bad.append(f"com.meta.store.defaultDeviceTargets 是 {meta.get('com.meta.store.defaultDeviceTargets')}(要 quest3+)")
if bad: print('✗ 安卓清单:' + ';'.join(bad)); sys.exit(1)
PY
  then say '✓' '安卓清单:照 Meta 现行要求,只支持 Quest 3 / 3S'; else fail=1; fi
else say '·' "没有 $MF:安卓清单这一项没查"
fi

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
CMD
if [ -f "$MF" ]; then cat <<CMD

  cd "${QUEST}/twa"      # 签名密钥 android.keystore 在这里,丢了就再也发不了更新
  bubblewrap build       # 工程已经在了:别再跑 bubblewrap init / update,它们会把安卓清单照模板重写,手改的机型、安装位置、版本要求全丢。问要不要重新生成工程(regenerate)就答 No
  "$(ls -d "$HOME"/.bubblewrap/android_sdk/build-tools/*/aapt2 "$HOME"/Library/Android/sdk/build-tools/*/aapt2 2>/dev/null | tail -1)" dump xmltree --file AndroidManifest.xml app-release-signed.apk | grep -A1 -E 'supportedDevices|defaultDeviceTargets'
      # 打好的包里要看得到 quest3|quest3s 与 quest3+
  adb install app-release-signed.apk      # 先在头显上装来试
CMD
else cat <<CMD

  npm install --global @meta-quest/bubblewrap-cli
  mkdir -p "${QUEST}/twa" && cd "${QUEST}/twa"      # 本仓里的 twa/(git 不跟踪;签名密钥 android.keystore 建在这里,丢了就再也发不了更新)
  bubblewrap init --manifest=${SITE}manifest.webmanifest --metaquest
      # 包名填 ${PKG};模式选 immersive(点图标即站进天球;出来后是平面界面,调整在天球里的面板上)
      # 头显上试装若退出天球后没回到平面界面,改选 2D 重打(仍可一键进天球)

  先别打包:新建的工程清单是模板的样子,照 docs/QUEST_PLAYBOOK.md「上架」第 4 步改好,再跑一遍本脚本,全绿后照那时打印的命令打包。
CMD
fi
