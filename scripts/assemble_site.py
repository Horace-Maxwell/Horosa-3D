# -*- coding: utf-8 -*-
"""把三样东西装成可上架的头显站点:前端产物(umi,UMI_ENV=quest)+ 计算引擎包 + 站点外壳
(安装清单 / 图标 / 离线缓存 / 启动画面)。产物目录即站点根,可直接静态托管或交给打包工具。

星空素材二十几兆,不全随首次打开下载:画第一片天空要用的随应用一起装(precache),
更暗的星、照片、星座图画这些用到就取、其余打开以后在后台补齐(later),见 site/sw.template.js。

先在旁边的 <站点目录>.new 里装,全都对了才换过去:哪一步停下,原来的站点一个字节不动,也不会留下半个站点。

用法:python3 assemble_site.py --app <前端产物> --engine <引擎包> --src <主仓源码树> --out <站点目录>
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
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
QUEST = os.path.dirname(HERE)
CONFIG = os.path.join(QUEST, 'config', 'quest_release.json')

sys.path[:0] = [HERE, os.path.join(QUEST, 'engine')]
import build_engine  # noqa: E402
import notices  # noqa: E402
import release_filter  # noqa: E402

# 桌面版 public/ 里头显三模块用不到的大件(名人库 / 相法与风水视觉模型 / 塔罗牌面 / 导出 PDF 用字体)
PRUNE_DIRS = ('astrodata', 'xf-vision', 'fs-vision', 'tarot-art', 'fengshui', 'fonts')
# 前端产物里该有的目录;主仓多出别的就停下来看一眼,免得几十兆不声不响地上了站
APP_DIRS = ('planetarium', 'static')

# 天文馆的素材(components/planetarium/sky/catalog.js 的 SKY_BASE)
PLANETARIUM = 'planetarium/sky/'
# 第一片天空要用的:星名与星座、最亮两档恒星、星云星系目录、银河、日月行星的小图(连小图里的月亮也只有几十 KB)
SKY_FIRST = ('stars.json', 'figures.json', 'stars-1.bin', 'stars-2.bin', 'dso.json', 'photos.json', 'milkyway.webp',
             'bodies/sun.webp', 'bodies/moon.webp')
SKY_FIRST_DIR = 'bodies/'
# 用到才取的,后台按这个次序补齐:月面地名、第三档恒星、日月细图、星座图画、照片、最暗一档恒星
LATER_ORDER = ('features.json', 'stars-3.bin', 'bodies/fine/', 'figures/', 'photos/', 'stars-4.bin')

# 头显版自己带的图(太阳系模型里的地球);目录里不许有没用上的 —— 署名那一页按这个目录写
SKY = os.path.join(QUEST, 'app', 'assets', 'sky')
OWN_SKY = ('earth.webp',)
# 山脊轮廓与水纹噪声:照固定种子算出来的,装配时算好(scripts/make_sky_shapes.mjs),头显打开时不用现算
SHAPES = 'sky/shapes.bin'

# 桌面版样式里声明了、头显三页哪儿也没用上的字体(文件名开头 → 字体名):声明与文件都去掉
UNUSED_FONTS = {'morinus-webfont': 'Morinus'}

# 地名大库(主仓源码树里的);头显读的是照它写的 cities.txt
CITIES = 'src/data/citiesFull.json'
CITIES_LINE = 50        # 一行几座城:一行解一次,几十微秒
CITIES_MIN = 40000

# 托管方会压着传的(GitHub Pages);其余照原样传
PACKED = ('.js', '.mjs', '.css', '.html', '.json', '.webmanifest', '.svg', '.wasm', '.txt')

SPLASH = '''<div id="root"><div class="q-splash" role="status" aria-live="polite">
<svg viewBox="0 0 300 300" aria-hidden="true"><circle cx="150" cy="150" r="120" class="q-t"/><circle cx="150" cy="150" r="7" class="q-s"/></svg>
<div><div class="q-n">Horosa 3D</div><div class="q-m">Loading…</div></div></div>
<script>try{if((localStorage.getItem('horosa.quest.lang.v1')||(/^zh/i.test(navigator.language)?'zh':'en'))==='zh'){document.querySelector('.q-n').textContent='星阙 3D';document.querySelector('.q-m').textContent='正在载入…';}}catch(e){}</script>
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


def read(path):
    with open(path, encoding='utf-8') as fh:
        return fh.read()


def write(path, text):
    with open(path, 'w', encoding='utf-8') as fh:
        fh.write(text)


def is_later(rel):
    """用到才取的那一类?(相对站点根的路径)"""
    if not rel.startswith(PLANETARIUM):
        return False
    name = rel[len(PLANETARIUM):]
    return not (name in SKY_FIRST or (name.startswith(SKY_FIRST_DIR) and '/' not in name[len(SKY_FIRST_DIR):]))


def later_rank(rel):
    name = rel[len(PLANETARIUM):]
    return next((i for i, p in enumerate(LATER_ORDER) if name.startswith(p)), len(LATER_ORDER)), rel


def cities(root, src, modules):
    """地名大库:一行一小把城,前端边下边解(见 app/quest/cityLibrary.js)。不当脚本打包,第三方声明照样要认得它。"""
    rows = json.loads(read(os.path.join(src, 'Horosa-Web/astrostudyui', CITIES)))
    if len(rows) < CITIES_MIN:
        raise SystemExit(f'{CITIES} 只有 {len(rows)} 座城:不像是那份大库')
    lines = (json.dumps(rows[i:i + CITIES_LINE], ensure_ascii=False, separators=(',', ':')) for i in range(0, len(rows), CITIES_LINE))
    write(os.path.join(root, 'cities.txt'), '\n'.join(lines) + '\n')
    if CITIES not in modules:
        modules.append(CITIES)


def slim(root, src):
    """只为少下载:用不到的大件去掉;字体每款只留 woff2(头显浏览器只会取它)。
    该在的素材不在、脚本里要的图没带上、多出没见过的目录,都当场停。"""
    for d in PRUNE_DIRS:
        shutil.rmtree(os.path.join(root, d), ignore_errors=True)
    for d in sorted(os.listdir(root)):
        full = os.path.join(root, d)
        if os.path.isdir(full) and d not in APP_DIRS:
            if any(names for _, _, names in os.walk(full)):
                raise SystemExit(f'前端产物里多出一个目录 {d}/:头显用得到就加进 APP_DIRS,用不到就加进 PRUNE_DIRS')
            shutil.rmtree(full)
    missing = [n for n in SKY_FIRST if not os.path.isfile(os.path.join(root, PLANETARIUM + n))]
    if missing:
        raise SystemExit('天文馆的素材缺了:' + '、'.join(missing))

    own = sorted(n for n in os.listdir(SKY) if not n.startswith('.') and n != 'CREDITS.md')
    if own != sorted(OWN_SKY):
        raise SystemExit('app/assets/sky 与 OWN_SKY 对不上:没人用的删掉,新加的写进 OWN_SKY,并改 CREDITS.md。多 / 缺:'
                         + '、'.join(sorted(set(own) ^ set(OWN_SKY))))
    os.makedirs(os.path.join(root, 'sky'))
    for n in OWN_SKY:
        shutil.copyfile(os.path.join(SKY, n), os.path.join(root, 'sky', n))
    subprocess.run(['node', os.path.join(HERE, 'make_sky_shapes.mjs'), os.path.join(src, 'Horosa-Web/astrostudyui'), os.path.join(root, SHAPES)],
                   check=True, stdout=subprocess.DEVNULL)
    wanted = set()
    for n in sorted(os.listdir(root)):
        if n.endswith('.js'):
            code = read(os.path.join(root, n))
            wanted |= set(re.findall(r'["\'`](?:\./)?(sky/[\w./-]+\.\w+)["\'`]', code))
    lost = sorted(f for f in wanted if not os.path.isfile(os.path.join(root, f)))
    if lost:
        raise SystemExit('脚本里要的图没带上:' + '、'.join(lost))

    fonts = os.path.join(root, 'static')
    names = set(os.listdir(fonts)) if os.path.isdir(fonts) else set()
    kept = {n.split('.')[0] for n in names if n.endswith('.woff2')}
    for n in names:
        if n.endswith(('.ttf', '.woff')) and n.split('.')[0] in kept:
            os.remove(os.path.join(fonts, n))


def drop_fonts(root):
    """没用上的字体不带上站;哪天真有样式用了它,当场停。"""
    fonts = os.path.join(root, 'static')
    for stem, family in UNUSED_FONTS.items():
        for n in sorted(os.listdir(root)):
            if not n.endswith(('.css', '.js')):
                continue
            path = os.path.join(root, n)
            old = read(path)
            text = re.sub(r'@font-face\s*\{[^{}]*font-family:\s*["\']?%s["\']?[^{}]*\}' % family, '', old) if n.endswith('.css') else old
            if re.search(r'font(?:-family|Family)?["\']?\s*[:=][^;{}]{0,200}\b%s\b' % family, text):
                raise SystemExit(f'{n} 用了字体 {family}:从 UNUSED_FONTS 里拿掉,并在 scripts/notices.py 里写上它的来历')
            if text != old:
                write(path, text)
        for n in os.listdir(fonts) if os.path.isdir(fonts) else ():
            if n.startswith(stem + '.'):
                os.remove(os.path.join(fonts, n))


def drop_paths(root, src):
    """脚本里的本机绝对路径换成相对的(umi 把它生成的插件文件的绝对路径写进了主脚本)。"""
    ui = os.path.join(os.path.abspath(src), 'Horosa-Web', 'astrostudyui')
    modules = os.path.join(ui, 'node_modules')
    pairs = [(modules, 'node_modules'), (os.path.realpath(modules), 'node_modules'), (ui, '.'), (os.path.realpath(ui), '.'), (os.path.abspath(src), '.'), (os.path.realpath(src), '.')]
    for n in sorted(os.listdir(root)):
        if n.endswith('.js'):
            path = os.path.join(root, n)
            old = text = read(path)
            for long, short in pairs:
                text = text.replace(long + '/', short + '/')
            if text != old:
                write(path, text)


def photo_credits(root):
    """每张照片的作者与授权(天文馆资料卡上也写着):写进第三方声明页,断网、没看过照片时也查得到。"""
    data = json.loads(read(os.path.join(root, PLANETARIUM + 'photos.json')))
    at = data['fields'].index('credit') if 'credit' in data.get('fields', []) else 4
    by = {}
    for row in data['photos']:
        by.setdefault(row[at], []).append(row[0].rsplit('.', 1)[0])
    lines = ['Photographs in the planetarium', '==============================', '',
             'Resized and re-encoded from the originals. Each entry: pictures, author, licence, source.', '']
    for i in sorted(by, key=lambda k: by[k][0]):
        author, licence, source = (list(data['credits'][i]) + ['', '', ''])[:3]
        if not author or not licence:
            raise SystemExit(f'照片 {by[i][0]} 没写作者或授权,不能上站')
        lines.append(f'{", ".join(by[i])}: {author}. {licence}.' + (f' {source}' if source else ''))
    return '\n'.join(lines) + '\n'


def sent_bytes(path):
    """这个文件首次下载大约传多少字节。"""
    if not path.endswith(PACKED):
        return os.path.getsize(path)
    with open(path, 'rb') as fh:
        return len(zlib.compress(fh.read(), 6))


def swap_in(new, out):
    """装好的换到站点目录上:两次改名,起着的静态服务几乎觉不出;第二次没成就把原来的放回去。"""
    old = out + '.old'
    shutil.rmtree(old, ignore_errors=True)
    if os.path.exists(out):
        os.rename(out, old)
    try:
        os.rename(new, out)
    except OSError:
        if os.path.exists(old):
            os.rename(old, out)
        raise
    shutil.rmtree(old, ignore_errors=True)


def built_from(root):
    """这一版站点的来历:引擎包的摘要,与引擎包 + 脚本文件名(名字里带内容摘要)合起来的摘要。"""
    engine = sha_file(os.path.join(root, 'engine', 'manifest.json'))[:12]
    scripts = '\n'.join(sorted(n for n in os.listdir(root) if n.endswith('.js')))
    return {'engine': engine, 'code': hashlib.sha256(f'{engine}\n{scripts}'.encode('utf-8')).hexdigest()[:12]}


def rewrite_index(path, cfg, first_mb, later_mb, built):
    html = read(path)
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
    boot = read(os.path.join(QUEST, 'site', 'xr-boot.js'))
    boot, n = re.subn(r'\b([32]0) MB', lambda m: f'{first_mb if m.group(1) == "30" else later_mb} MB', boot)
    if n != 4:
        raise SystemExit('site/xr-boot.js 里「首次打开约下载 30 MB」「其余约 20 MB」中英四处对不上了,换成实际大小的那一步要跟着改')
    if '</script' in boot.lower():
        raise SystemExit('site/xr-boot.js 里不能出现 </script')
    # 这一版的来历:engine = 引擎包,code = 引擎包 + 脚本。头显里存着的星历、算过的盘,换了版就不认(app/quest/questStock.js、utils/requestDedupe.js)
    made = json.dumps(built, sort_keys=True, separators=(',', ':'))
    html, n = re.subn(r'<head>', lambda m: f'<head>\n<meta charset="utf-8">\n<script>window.__horosaBuild={made}</script>\n<script>\n' + boot + '</script>', html, count=1)
    if n != 1:
        raise SystemExit('index.html 里找不到 <head>,启动脚本没放进去')
    # 主包交给启动脚本去执行(boot.run:从图标打开时等加载画面出来),文件照样一开始就取
    main_js = re.findall(r'<script src="(\./umi\.[\w.]+\.js)"></script>', html)
    if len(main_js) != 1:
        raise SystemExit(f'index.html 里的主脚本应当正好一个,现在是 {len(main_js)} 个')
    html = html.replace(f'<script src="{main_js[0]}"></script>', f'<script>HorosaXrBoot.run("{main_js[0]}")</script>')
    html = html.replace('</head>', f'<link rel="preload" as="script" href="{main_js[0]}">\n</head>', 1)
    html = re.sub(r'<html[^>]*>', '<html lang="en">', html, count=1)      # 缺省英文;应用起来后按用户选的语言改
    html = re.sub(r'<title>[^<]*</title>', f'<title>{cfg["appNameEn"]}</title>', html, count=1)
    write(path, html)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--app', required=True)
    ap.add_argument('--engine', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--src', required=True, help='主仓源码树(scripts/horosa_src.sh 备好的,含 LICENSE / THIRD_PARTY_NOTICES.md)')
    a = ap.parse_args()
    cfg = json.loads(read(CONFIG))

    out = os.path.abspath(a.out)
    new = out + '.new'
    shutil.rmtree(new, ignore_errors=True)
    try:
        said = assemble(a, cfg, new)
        swap_in(new, out)
    finally:
        shutil.rmtree(new, ignore_errors=True)
    print(json.dumps({'out': a.out, **said}, ensure_ascii=False))


def assemble(a, cfg, out):
    """在 out 里装好整个站点;哪一处不对就停。返回大小与版本。"""
    bad = build_engine.flaws(a.engine)
    if bad:
        raise SystemExit('引擎包不完整,或打好以后被改过:' + '、'.join(bad[:5]))
    shutil.copytree(a.app, out, ignore=shutil.ignore_patterns('.DS_Store'))
    listing = os.path.join(out, 'modules.json')
    if not os.path.isfile(listing):
        raise SystemExit('前端产物里没有 modules.json(打进了哪些文件,第三方声明要用):用现在的 app/.umirc.quest.js 重做一遍前端')
    modules = json.loads(read(listing))
    os.remove(listing)
    for kind in ('src/quest/', 'node_modules/'):
        if not any(f.startswith(kind) for f in modules):
            raise SystemExit(f'modules.json 里一个 {kind} 的文件都没有:路径没认对(见 app/.umirc.quest.js),照它写的第三方声明会缺一大片')
    slim(out, a.src)
    cities(out, a.src, modules)
    drop_fonts(out)
    drop_paths(out, a.src)
    shutil.copytree(a.engine, os.path.join(out, 'engine'), ignore=shutil.ignore_patterns('.DS_Store'))
    subprocess.run([sys.executable, os.path.join(HERE, 'make_icons.py'), os.path.join(out, 'icons')],
                   check=True, stdout=subprocess.DEVNULL)

    # 许可全文(AGPL 第 5 条的法律声明;「关于与许可」面板链到这里)、第三方声明与隐私政策页(商店后台要一个可访问的隐私政策地址)。
    # 许可取自构建所用的那份主仓源码;第三方声明只列站点上真带着的:自己加的图排在最前,照片一张张排在最后(scripts/notices.py)。
    # 做成声明了 UTF-8 的网页(第三方声明含中文;纯文本文件在不带字符集的托管上会乱码)
    os.makedirs(os.path.join(out, 'licenses'), exist_ok=True)
    third = '\n\n\n'.join([read(os.path.join(SKY, 'CREDITS.md')).strip(), notices.notices(a.src, modules, out, cfg).strip(), photo_credits(out)])
    for dst, title, text in (('LICENSE.html', 'GNU Affero General Public License v3', read(os.path.join(a.src, 'LICENSE'))),
                             ('THIRD_PARTY_NOTICES.html', 'Third-party notices', third)):
        write(os.path.join(out, 'licenses', dst), '<!doctype html>\n<html><head><meta charset="utf-8">'
              '<meta name="viewport" content="width=device-width, initial-scale=1">'
              f'<title>{html.escape(title)}</title>'
              '<style>body{margin:0;background:#0f0e0c;color:#efe4d2}'
              'pre{max-width:56em;margin:0 auto;padding:40px 24px 80px;white-space:pre-wrap;'
              'font:16px/1.65 ui-monospace,Menlo,monospace}</style></head>'
              f'<body><pre>{html.escape(text)}</pre></body></html>\n')
    shutil.copyfile(os.path.join(QUEST, 'site', 'privacy.html'), os.path.join(out, 'privacy.html'))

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
    with open(os.path.join(out, 'manifest.webmanifest'), 'w', encoding='utf-8') as fh:
        json.dump(manifest, fh, ensure_ascii=False, indent=1)

    # 应用包与网站互认(Digital Asset Links):填了签名证书指纹才写;沉浸式应用验证不过 = 打不开,2D 应用会露出浏览器条。
    # 这份文件必须出现在网站「根」下的 /.well-known/,站点若挂在子路径,要由用户另放到根(见 QUEST_PLAYBOOK §4)
    fps = [x.strip() for x in cfg.get('signingSha256', []) if x.strip()]
    if fps:
        os.makedirs(os.path.join(out, '.well-known'), exist_ok=True)
        links = [{
            'relation': ['delegate_permission/common.handle_all_urls'],
            'target': {'namespace': 'android_app', 'package_name': cfg['packageName'], 'sha256_cert_fingerprints': fps},
        }]
        with open(os.path.join(out, '.well-known', 'assetlinks.json'), 'w', encoding='utf-8') as fh:
            json.dump(links, fh, ensure_ascii=False, indent=1)

    def listed():
        for root, _, names in os.walk(out):
            for n in names:
                rel = os.path.relpath(os.path.join(root, n), out).replace(os.sep, '/')
                if rel in ('sw.js', 'store-1024.png') or rel.endswith('.map') or rel.endswith('/store-1024.png') or rel.startswith('.well-known/'):
                    continue
                yield rel

    # 首次打开要下多少、之后在后台再下多少:写在头显的加载画面上
    first = sum(sent_bytes(os.path.join(out, rel)) for rel in listed() if not is_later(rel))
    rest = sum(os.path.getsize(os.path.join(out, rel)) for rel in listed() if is_later(rel))
    rewrite_index(os.path.join(out, 'index.html'), cfg, -(-first // 1000000), -(-rest // 1000000), built_from(out))

    # 主仓标着不随发布走的东西、本机路径与用户名、不该公开的字眼,一个字都不许上站
    leaks = [os.path.relpath(p, out) for p in release_filter.still_marked([out])]
    if leaks:
        raise SystemExit('站点里混进了主仓标着不随发布走的内容:\n  ' + '\n  '.join(leaks[:20]))
    leaks = release_filter.exposed(out)
    if leaks:
        raise SystemExit('站点里带着本机路径、用户名,或不该公开的字眼:\n  ' + '\n  '.join(leaks[:20]))

    # 两份清单 + 版本摘要(按路径排序,结果可复现)
    files = sorted(listed())
    total = 0
    sums = {}
    digest = hashlib.sha256()
    for rel in files:
        full = os.path.join(out, rel)
        total += os.path.getsize(full)
        sums[rel] = sha_file(full)
        digest.update(rel.encode('utf-8') + b'\0' + sums[rel].encode('ascii') + b'\n')
    version = digest.hexdigest()[:16]
    later = sorted((r for r in files if is_later(r)), key=later_rank)
    precache = [['./', sums['index.html'][:16]]] + [[f'./{rel}', sums[rel][:16]] for rel in files if not is_later(rel)]
    sw = read(os.path.join(QUEST, 'site', 'sw.template.js'))
    for name, value in (('__VERSION__', version), ('__PRECACHE__', json.dumps(precache, ensure_ascii=False)),
                        ('__LATER__', json.dumps([[f'./{r}', sums[r][:16]] for r in later], ensure_ascii=False))):
        if sw.count(name) != 1:
            raise SystemExit(f'site/sw.template.js 里 {name} 应当正好出现一次')
        sw = sw.replace(name, value)
    write(os.path.join(out, 'sw.js'), sw)
    # 上架主图不进站点
    store = os.path.join(out, 'icons', 'store-1024.png')
    if os.path.exists(store):
        os.makedirs(os.path.join(QUEST, 'build', 'store'), exist_ok=True)
        shutil.move(store, os.path.join(QUEST, 'build', 'store', 'icon-1024.png'))
    return {'version': version, 'files': len(files), 'bytes': total, 'firstDownload': first, 'later': len(later), 'laterBytes': rest}


if __name__ == '__main__':
    main()
