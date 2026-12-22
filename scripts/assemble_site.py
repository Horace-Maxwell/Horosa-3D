# -*- coding: utf-8 -*-
"""把三样东西装成可上架的头显站点:前端产物(umi,UMI_ENV=quest)+ 计算引擎包 + 站点外壳
(安装清单 / 图标 / 离线缓存 / 启动画面)。产物目录即站点根,可直接静态托管或交给打包工具。

用法:python3 assemble_site.py --app <前端产物> --engine <引擎包> --out <站点目录>
"""
import argparse
import hashlib
import html
import json
import os
import re
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
QUEST = os.path.dirname(HERE)
CONFIG = os.path.join(QUEST, 'config', 'quest_release.json')

# 桌面版 public/ 里头显三模块用不到的大件(名人库 / 相法与风水视觉模型 / 塔罗牌面 / 导出 PDF 用字体)
PRUNE_DIRS = ('astrodata', 'xf-vision', 'fs-vision', 'tarot-art', 'fengshui', 'fonts')

# 目录要留、里面这几张源码里没人用的图不留
PRUNE_FILES = ('planetarium/ground-observatory.png', 'planetarium/foreground-ground.jpg')
PANORAMA = 'planetarium/horizon-panorama'
# 换成裁掉天空的那一份(scripts/sky/cut_ground.py 从主仓这张图做出来的);主仓换了图要重做
PANORAMA_SRC = '199540d2572b8ac0'
SKY = os.path.join(QUEST, 'app', 'assets', 'sky')

SPLASH = '''<div id="root"><div class="q-splash" role="status" aria-live="polite">
<svg viewBox="0 0 300 300" aria-hidden="true"><circle cx="150" cy="150" r="120" class="q-t"/><circle cx="150" cy="150" r="7" class="q-s"/></svg>
<div><div class="q-n">星阙 3D</div><div class="q-m">正在载入…</div></div></div>
<style>
html,body{margin:0;height:100%;background:#0f0e0c;color:#efe4d2}
.q-splash{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;gap:64px;
font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Noto Sans SC",sans-serif}
.q-splash svg{width:260px;height:260px}.q-t{fill:none;stroke:rgba(239,228,210,.16);stroke-width:2}.q-s{fill:#e7bd75}
.q-n{font-size:40px;font-weight:600;letter-spacing:.12em}.q-m{margin-top:18px;font-size:22px;color:#a39a8e}
</style></div>'''


def sha_file(path):
    h = hashlib.sha256()
    with open(path, 'rb') as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def slim(root):
    """只为少下载:用不到的图去掉;天文馆的地面全景 PNG(5 MB)换成同尺寸、裁掉天空的 WebP(四百多 KB);
    字体每款只留 woff2(头显浏览器只会取它)。"""
    for f in PRUNE_FILES:
        os.remove(os.path.join(root, f))   # 主仓哪天改了名会在这里停下
    png = os.path.join(root, PANORAMA + '.png')
    if sha_file(png)[:16] != PANORAMA_SRC:
        raise SystemExit('主仓的地面全景图换过了:用 scripts/sky/cut_ground.py 重做 app/assets/sky/ground.webp,再改 PANORAMA_SRC')
    os.remove(png)
    shutil.copytree(SKY, os.path.join(root, 'sky'))
    os.rename(os.path.join(root, 'sky', 'ground.webp'), os.path.join(root, PANORAMA + '.webp'))
    os.remove(os.path.join(root, 'sky', 'CREDITS.md'))      # 写进第三方声明那一页
    hits = 0
    for n in sorted(os.listdir(root)):
        if n.endswith('.js'):
            p = os.path.join(root, n)
            code = open(p, encoding='utf-8').read()
            if PANORAMA + '.png' in code:
                hits += 1
                with open(p, 'w', encoding='utf-8') as fh:
                    fh.write(code.replace(PANORAMA + '.png', PANORAMA + '.webp'))
    if not hits:
        raise SystemExit('没有脚本引用地面全景图了?换成 WebP 的那一步要跟着改')
    fonts = os.path.join(root, 'static')
    names = set(os.listdir(fonts))
    kept = {n.split('.')[0] for n in names if n.endswith('.woff2')}
    for n in names:
        if n.endswith(('.ttf', '.woff')) and n.split('.')[0] in kept:
            os.remove(os.path.join(fonts, n))


def rewrite_index(path, cfg):
    html = open(path, encoding='utf-8').read()
    start = html.index('<div id="root">')
    end_marker = '<!-- boot-splash:end -->'
    end = html.index(end_marker) + len(end_marker)
    # 桌面版启动骨架(含「连接本地排盘服务」的文案与脚本)整段换成头显版的
    tail = html[end:]
    # 骨架之后紧跟的 </div> 是 #root 的收尾,一并换掉
    tail = re.sub(r'^\s*</div>', '', tail, count=1)
    html = html[:start] + SPLASH + tail
    head_add = (
        f'<link rel="manifest" href="manifest.webmanifest">\n'
        f'<meta name="theme-color" content="{cfg["themeColor"]}">\n'
        f'<link rel="icon" type="image/png" sizes="192x192" href="icons/icon-192.png">\n'
    )
    html = re.sub(r'<link rel="icon"[^>]*>\n?', '', html, count=1)
    html = re.sub(r'<meta name="(description|keywords)"[^>]*>\n?', '', html)
    html = html.replace('</head>', f'<meta name="description" content="{cfg["descriptionZh"]}">\n{head_add}</head>', 1)
    # 头显启动脚本内联在 <head> 最前:不等样式与应用脚本,一打开就进头显画加载画面(见 site/xr-boot.js)
    boot = open(os.path.join(QUEST, 'site', 'xr-boot.js'), encoding='utf-8').read()
    if '</script' in boot.lower():
        raise SystemExit('site/xr-boot.js 里不能出现 </script')
    html, n = re.subn(r'<head>', lambda m: '<head>\n<meta charset="utf-8">\n<script>\n' + boot + '</script>', html, count=1)
    if n != 1:
        raise SystemExit('index.html 里找不到 <head>,启动脚本没放进去')
    html = re.sub(r'<title>[^<]*</title>', f'<title>{cfg["appName"]}</title>', html, count=1)
    open(path, 'w', encoding='utf-8').write(html)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--app', required=True)
    ap.add_argument('--engine', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--src', required=True, help='主仓源码树(scripts/horosa_src.sh 备好的,含 LICENSE / THIRD_PARTY_NOTICES.md)')
    a = ap.parse_args()
    cfg = json.load(open(CONFIG, encoding='utf-8'))

    if os.path.exists(a.out):
        shutil.rmtree(a.out)
    shutil.copytree(a.app, a.out)
    for d in PRUNE_DIRS:
        shutil.rmtree(os.path.join(a.out, d), ignore_errors=True)
    slim(a.out)
    shutil.copytree(a.engine, os.path.join(a.out, 'engine'))
    subprocess.run([sys.executable, os.path.join(HERE, 'make_icons.py'), os.path.join(a.out, 'icons')],
                   check=True, stdout=subprocess.DEVNULL)

    rewrite_index(os.path.join(a.out, 'index.html'), cfg)

    # 许可全文(AGPL 第 5 条的法律声明;「关于与许可」面板链到这里)与隐私政策页(商店后台要一个可访问的隐私政策地址)
    repo = a.src   # 许可与第三方声明取自构建所用的那份主仓源码(与引擎、前端同一提交)
    # 做成声明了 UTF-8 的网页(第三方声明含中文;纯文本文件在不带字符集的托管上会乱码)
    os.makedirs(os.path.join(a.out, 'licenses'), exist_ok=True)
    for src, dst, title in (('LICENSE', 'LICENSE.html', 'GNU Affero General Public License v3'),
                            ('THIRD_PARTY_NOTICES.md', 'THIRD_PARTY_NOTICES.html', 'Third-party notices')):
        text = open(os.path.join(repo, src), encoding='utf-8').read()
        if src != 'LICENSE':      # 头显版自己加的天文影像,署名排在最前
            text = open(os.path.join(SKY, 'CREDITS.md'), encoding='utf-8').read() + '\n\n' + text
        with open(os.path.join(a.out, 'licenses', dst), 'w', encoding='utf-8') as fh:
            fh.write('<!doctype html>\n<html><head><meta charset="utf-8">'
                     '<meta name="viewport" content="width=device-width, initial-scale=1">'
                     f'<title>{html.escape(title)}</title>'
                     '<style>body{margin:0;background:#0f0e0c;color:#efe4d2}'
                     'pre{max-width:56em;margin:0 auto;padding:40px 24px 80px;white-space:pre-wrap;'
                     'font:16px/1.65 ui-monospace,Menlo,monospace}</style></head>'
                     f'<body><pre>{html.escape(text)}</pre></body></html>\n')
    shutil.copyfile(os.path.join(QUEST, 'site', 'privacy.html'), os.path.join(a.out, 'privacy.html'))

    manifest = {
        'name': cfg['appName'],
        'short_name': cfg['appName'],
        'description': cfg['descriptionZh'],
        'lang': 'zh-CN',
        'id': './',
        'start_url': './',
        'scope': './',
        'display': 'standalone',
        'orientation': 'landscape',
        'background_color': cfg['themeColor'],
        'theme_color': cfg['themeColor'],
        'icons': [
            {'src': 'icons/icon-192.png', 'sizes': '192x192', 'type': 'image/png', 'purpose': 'any'},
            {'src': 'icons/icon-512.png', 'sizes': '512x512', 'type': 'image/png', 'purpose': 'any'},
            {'src': 'icons/maskable-512.png', 'sizes': '512x512', 'type': 'image/png', 'purpose': 'maskable'},
        ],
        # 早年头显浏览器「安装网页应用」读的扩展键;现行官方打包(Bubblewrap)以它自己项目里的包名为准、文档不再列此键。
        # 留着无害,且与打包用的包名同值(首次上传后不可再改)
        'ovr_package_name': cfg['packageName'],
    }
    with open(os.path.join(a.out, 'manifest.webmanifest'), 'w', encoding='utf-8') as fh:
        json.dump(manifest, fh, ensure_ascii=False, indent=1)

    # 应用包与网站互认(Digital Asset Links):填了签名证书指纹才写;沉浸式应用验证不过 = 打不开,2D 应用会露出浏览器条。
    # 这份文件必须出现在网站「根」下的 /.well-known/,站点若挂在子路径,要由用户另放到根(见 QUEST_PLAYBOOK §4)
    fps = [x.strip() for x in cfg.get('signingSha256', []) if x.strip()]
    if fps:
        os.makedirs(os.path.join(a.out, '.well-known'), exist_ok=True)
        links = [{
            'relation': ['delegate_permission/common.handle_all_urls'],
            'target': {'namespace': 'android_app', 'package_name': cfg['packageName'], 'sha256_cert_fingerprints': fps},
        }]
        with open(os.path.join(a.out, '.well-known', 'assetlinks.json'), 'w', encoding='utf-8') as fh:
            json.dump(links, fh, ensure_ascii=False, indent=1)

    # 预缓存清单 + 版本摘要(按路径排序,结果可复现)
    files = []
    digest = hashlib.sha256()
    for root, _, names in os.walk(a.out):
        for n in names:
            full = os.path.join(root, n)
            rel = os.path.relpath(full, a.out).replace(os.sep, '/')
            if rel in ('sw.js', 'store-1024.png') or rel.endswith('.map') or rel.endswith('/store-1024.png') or rel.startswith('.well-known/'):
                continue
            files.append(rel)
    files.sort()
    total = 0
    sums = {}
    for rel in files:
        full = os.path.join(a.out, rel)
        total += os.path.getsize(full)
        sums[rel] = sha_file(full)
        digest.update(rel.encode('utf-8') + b'\0' + sums[rel].encode('ascii') + b'\n')
    version = digest.hexdigest()[:16]
    precache = [['./', sums['index.html'][:16]]] + [[f'./{rel}', sums[rel][:16]] for rel in files]
    sw = open(os.path.join(QUEST, 'site', 'sw.template.js'), encoding='utf-8').read()
    sw = sw.replace('__VERSION__', version).replace('__PRECACHE__', json.dumps(precache, ensure_ascii=False))
    with open(os.path.join(a.out, 'sw.js'), 'w', encoding='utf-8') as fh:
        fh.write(sw)
    # 上架主图不进站点
    store = os.path.join(a.out, 'icons', 'store-1024.png')
    if os.path.exists(store):
        os.makedirs(os.path.join(QUEST, 'build', 'store'), exist_ok=True)
        shutil.move(store, os.path.join(QUEST, 'build', 'store', 'icon-1024.png'))
    print(json.dumps({'out': a.out, 'version': version, 'files': len(files), 'bytes': total}, ensure_ascii=False))


if __name__ == '__main__':
    main()
