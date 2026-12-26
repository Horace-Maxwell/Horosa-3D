# -*- coding: utf-8 -*-
"""头显版的第三方声明(站点 licenses/THIRD_PARTY_NOTICES.html 的正文):站点上真带着的每一样,连同版权行与许可全文。

各包的许可文字一律从装着的那份包里抄,不凭记忆写:
  · 前端:这一版脚本里打进了哪些文件,由构建配置(app/.umirc.quest.js)记在 modules.json;包在 node_modules 里;
  · 计算引擎的依赖:engine/toolchain/wheels 里的四个 wheel;
  · 运行时(Pyodide 与编在里头的那些库)的安装包里没有许可文件:用 site/licenses/ 里收着的;
  · 数据、图片、字体、改过的源码:桌面版 THIRD_PARTY_NOTICES.md 里写着的,只取头显带着的那几节(SECTIONS)。
桌面版声明里多出没见过的一节、有包没写许可、或许可不在认得的那几种里,都当场停,要人看一眼。

只看不写:python3 scripts/notices.py <主仓源码树> <modules.json> <站点目录>
"""
import gzip
import json
import os
import re
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
QUEST = os.path.dirname(HERE)
TEXTS = os.path.join(QUEST, 'site', 'licenses')
WHEELS = os.path.join(QUEST, 'engine', 'toolchain', 'wheels')
UI = 'Horosa-Web/astrostudyui'

# 桌面版声明的各节(标题开头)→ 头显带着它的凭据:脚本里的源文件、站点里的文件、引擎包里的文件,有一条对上就算带着。None = 头显从来不带
SECTIONS = {
    'kintaiyi': None, 'kinjinkou': None, 'kinwangji': None, 'kinwuzhao': None, 'taixuanshifa': None, 'jingjue': None, 'shenyishu': None,
    'kinastro': None, 'kinqimen': None,                 # Horosa-Web/vendor 下的计算引擎,不进引擎包
    'TypeSafe SDK': None,
    'Stellarium': None,
    'd3-celestial': r'^src/data/(constellationLines|constellationBounds|sanyuanWalls)\.json$',
    '天文馆 sky data': r'^planetarium/sky/',
    'flatlib': r'^flatlib-ctrad2/',
    'Swiss Ephemeris': r'^site/swisseph',
    'MediaPipe': r'mediapipe|^(xf|fs)-vision/',
    'Noto Sans CJK SC': r'^fonts/HorosaCJK', 'Noto Sans JP': r'^fonts/HorosaCJK',
    'Jigmo': r'^static/horosa-rare-cjk',
    'Classical texts': r'dianji\.sqlite$|/lingqianSets\.js$',
    'GeoNames': r'^src/data/citiesFull\.json$',
    'Natural Earth': r'/world\.geo\.json$',
    'pdf-lib': r'^node_modules/pdf-lib/',
    'OpenCC': r'^node_modules/opencc-js/|/enT2s\.js$|^src/data/(cityTradSimpMap|citiesFull)\.json$',
    'lunar-javascript': r'^node_modules/lunar-javascript/|official_lunar_months\.json$',
    'Unicode Han Database': r'/kangxiStrokes\.js$',
    'dom-align': r'^node_modules/dom-align/',
}

# 桌面版那一节没提到、头显却带着的:补在那一节后头。转换程序本身没打进来,但用它的词典生成的表也要写来历
HERE_TOO = {
    'OpenCC': 'In the headset app: the place search uses two files made with this dictionary data. `src/data/cityTradSimpMap.json` maps Traditional to Simplified characters; '
              'the Chinese names in `src/data/citiesFull.json` were converted to Simplified characters. The full text of the Apache License 2.0 is printed below, under "LLVM runtime libraries".',
}

# 运行时:标题、许可、说明、site/licenses 里的全文
RUNTIME = (
    ('Pyodide {pyodide} (modified)', 'Mozilla Public License 2.0', 'Copyright (C) Pyodide contributors.\nSource code: https://github.com/pyodide/pyodide (release {pyodide}).\n'
     'Changes made here: one line of pyodide.asm.mjs, so that memory is enlarged before a memory snapshot is put back, and the standard library is stored as bytecode. '
     'Both are done by engine/build_engine.py and engine/precompile.mjs in the source code of this app ({source}).', 'mpl-2.0.txt'),
    ('Python 3.14 (interpreter and standard library, inside Pyodide)', 'Python Software Foundation License Version 2', 'https://www.python.org/. '
     'Smaller parts that Python itself takes over, such as the HACL* hash functions, are listed with their licences at https://docs.python.org/3.14/license.html', 'python.txt'),
    ('Emscripten (runtime, inside Pyodide)', 'MIT or University of Illinois/NCSA', 'https://emscripten.org/', 'emscripten.txt'),
    ('musl (C library, inside Emscripten)', 'MIT', 'https://musl.libc.org/', 'musl.txt'),
    ('LLVM runtime libraries (inside Emscripten)', 'Apache License 2.0 with LLVM Exceptions', 'https://llvm.org/', 'llvm.txt'),
    ('zlib (inside Pyodide)', 'zlib License', 'https://zlib.net/', 'zlib.txt'),
    ('bzip2 (inside Pyodide)', 'bzip2 License', 'https://sourceware.org/bzip2/', 'bzip2.txt'),
    ('XZ Utils / liblzma (inside Pyodide)', '0BSD', 'Copyright (C) The XZ Utils authors and contributors. https://tukaani.org/xz/', 'xz.txt'),
    ('Zstandard (inside Pyodide)', 'BSD-3-Clause', 'https://github.com/facebook/zstd', 'zstd.txt'),
    ('Expat (inside Pyodide)', 'MIT', 'https://libexpat.github.io/', 'expat.txt'),
    ('libffi (inside Pyodide)', 'MIT', 'https://github.com/libffi/libffi', 'libffi.txt'),
    ('libmpdec (inside Pyodide)', 'BSD-2-Clause', 'https://www.bytereef.org/mpdecimal/', 'mpdecimal.txt'),
    ('SQLite (inside Pyodide)', 'Public domain', 'https://www.sqlite.org/', 'sqlite.txt'),
    ('error-stack-parser and stackframe (inside Pyodide)', 'MIT', 'https://www.stacktracejs.com/', 'stackframe.txt'),
)

MOIRA = '''Licence: GPL-2.0-or-later
Copyright (C) 2004-2015 At Home Projects

The Qi Zheng Si Yu wheel in this app uses rule tables (spirits, transformed stars, full and empty houses, dignities) taken from moira_s.prop, a data file of Moira.
Changed on 2026-12-23: only the entries the wheel needs were kept, and they were converted to JSON by scripts/make_moira_prop.mjs; the values were not altered.

This program is free software; you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation; either version 2 of the License, or (at your option) any later version.
It is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.'''

# 加载分包的那一小段程序是 webpack 自己写进产物的,不在它报的文件里
ALWAYS = ('@umijs/deps/compiled/webpack',)
KNOWN = {'MIT', 'ISC', '0BSD', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', 'CC0-1.0', 'CC-BY-4.0', 'Unlicense', 'Zlib', 'BlueOak-1.0.0', 'Python-2.0', 'MPL-2.0'}
LICENCE_FILE = re.compile(r'^(mit-)?licen[sc]e|^copying|^notice', re.I)


def read(path):
    with open(path, encoding='utf-8') as fh:
        return fh.read()


def package_dirs(modules):
    """脚本里的文件 → 各属于哪个包(node_modules 下的路径;别的包里头套着的、umi 自带的编好的包各算各的)。"""
    out = set()
    for f in modules:
        at = f.rfind('node_modules/')
        if at >= 0:
            name = re.match(r'(?:@[^/]+/)?[^/]+(?:/compiled/[^/]+)?', f[at + 13:]).group()
            out.add(f[13:at + 13] + name)
    return out


def _known(expr):
    """许可写法认不认得:「甲 OR 乙」有一样认得就行,「甲 AND 乙」都要认得。"""
    return any(all(x.strip(' ()') in KNOWN for x in re.split(r'\s+AND\s+', part)) for part in re.split(r'\s+OR\s+', expr))


def _same(text):
    return re.sub(r'\s+', ' ', text).strip()


def npm_part(node_modules, dirs):
    """前端各包:名字、版本、许可,与包里的许可文件;文字一模一样的合成一条。"""
    groups, bare = {}, []
    for d in sorted(dirs):
        root = os.path.join(node_modules, d)
        meta = json.loads(read(os.path.join(root, 'package.json')))
        lic = meta.get('license') or meta.get('licenses')
        if isinstance(lic, list):
            lic = ' OR '.join(x.get('type', '') if isinstance(x, dict) else str(x) for x in lic)
        lic = lic.get('type') if isinstance(lic, dict) else lic
        if not lic or not _known(lic):
            raise SystemExit('前端打进了一个许可没写、或不认得的包:%s(%s)。看清楚能不能随本应用发,能就写进 scripts/notices.py' % (d, lic))
        who = meta.get('author') or ''
        who = who.get('name', '') if isinstance(who, dict) else re.sub(r'\s*[<(].*$', '', who)
        title = '%s %s' % (meta.get('name', d), meta.get('version', '')) if '/compiled/' not in d else meta.get('name', d)
        files = sorted(n for n in os.listdir(root) if LICENCE_FILE.match(n) and os.path.isfile(os.path.join(root, n)))
        text = '\n\n'.join(read(os.path.join(root, n)).strip() for n in files)
        if text:
            groups.setdefault(_same(text), (text, []))[1].append('%s (%s)' % (title.strip(), lic))
        else:
            bare.append('%s (%s)%s' % (title.strip(), lic, ', by %s' % who if who else ''))
    out = [entry('\n'.join(dict.fromkeys(names)), text) for text, names in sorted(groups.values(), key=lambda g: g[1][0].lower())]
    if bare:
        mit = next((t[t.index('Permission is hereby granted'):] for t, names in groups.values() if '(MIT)' in names[0] and 'Permission is hereby granted' in t), '')
        out.append(entry('\n'.join(dict.fromkeys(bare)), 'These packages contain no licence file. The licence and author above are the ones declared in each package.json.'
                         + ('\nThe MIT licence reads:\n\n' + mit if any('(MIT)' in b for b in bare) else '')))
    return out


def wheel_part():
    """计算引擎的 Python 依赖:wheel 里的名字、版本与许可文件。"""
    out = []
    for n in sorted(os.listdir(WHEELS)):
        if not n.endswith('.whl'):
            continue
        with zipfile.ZipFile(os.path.join(WHEELS, n)) as z:
            names = z.namelist()
            meta = z.read(next(x for x in names if x.endswith('.dist-info/METADATA'))).decode('utf-8')
            texts = [z.read(x).decode('utf-8').strip() for x in names if '.dist-info/' in x and LICENCE_FILE.match(x.rsplit('/', 1)[1])]
        if not texts:
            raise SystemExit('%s 里没有许可文件' % n)
        get = lambda key: (re.search(r'^%s: (.+)$' % key, meta, re.M) or [None, ''])[1]  # noqa: E731
        head = '%s %s' % (get('Name'), get('Version'))
        if get('Author'):
            head += '\nAuthor: ' + get('Author')
        text = '\n\n'.join(texts)
        if text.lstrip().startswith('GNU AFFERO GENERAL PUBLIC LICENSE'):
            text = 'GNU Affero General Public License, version 3: the same text as the licence of this app (LICENSE.html).'
        out.append(entry(head, text))
    return out


def desktop_part(text, shipped):
    """桌面版声明里头显带着的那几节,原样(HERE_TOO 里有的,后头补一句)。"""
    out = []
    parts = re.split(r'^## (.+)$', text, flags=re.M)
    for title, body in zip(parts[1::2], parts[2::2]):
        key = next((k for k in sorted(SECTIONS, key=len, reverse=True) if title.startswith(k)), None)
        if key is None:
            raise SystemExit('桌面版第三方声明里多了一节「%s」:头显带不带它,写进 scripts/notices.py 的 SECTIONS' % title)
        if SECTIONS[key] and any(re.search(SECTIONS[key], f) for f in shipped):
            out.append(entry(title, '\n\n'.join(x for x in (body.strip(), HERE_TOO.get(key)) if x)))
    return out


def entry(title, body):
    return '%s\n%s\n\n%s' % (title, '-' * min(78, max(len(x) for x in title.split('\n'))), body.strip())


def part(title, lead, entries):
    return '%s\n%s\n\n%s%s' % (title, '=' * len(title), lead + '\n\n' if lead else '', '\n\n\n'.join(entries))


def packed_names(pack):
    with gzip.open(pack) as fh:
        size = int.from_bytes(fh.read(4), 'little')
        return [row[0] for row in json.loads(fh.read(size))]


def notices(src, modules, site, cfg):
    """第三方声明的正文(图片与照片的署名另由 assemble_site.py 排在一前一后)。src 主仓源码树,site 装到一半的站点。"""
    files = [os.path.relpath(os.path.join(d, n), site).replace(os.sep, '/') for d, _, names in os.walk(site) for n in names]
    shipped = files + list(modules) + packed_names(os.path.join(site, 'engine', 'horosa.pack.gz'))
    web = os.path.join(src, 'Horosa-Web')
    own = [entry('d3-celestial (licence text)', read(os.path.join(TEXTS, 'd3-celestial.txt'))),
           entry('flatlib (licence text)', read(os.path.join(web, 'flatlib-ctrad2', 'LICENSE'))),
           entry('Yale Bright Star Catalog, processed data', read(os.path.join(web, 'astropy', 'resources', 'bsc5-LICENSE.txt')))]
    if any(f.startswith('static/ywastro') for f in files):
        own.append(entry('Astrological symbols (static/ywastro*.woff2)', 'The font comes with the source code of the Horosa desktop app. It calls itself "新占星符号", version 1.00, January 3, 2020. '
                         'Its copyright field still holds the unfilled sample text of the font editor, so the file names no author, and it carries no licence text.'))
    # 桌面版的声明里没有这一节(它把规则表收在自己的服务里):头显把表带进了网页,自己写
    if any(re.search(r'^src/quest/xr/flat/moiraProp\.json$', m) for m in modules):
        own.append(entry('Moira, A Chinese Astrology Charting Program (rule tables)', MOIRA + '\n\n' + read(os.path.join(TEXTS, 'gpl-2.0.txt')).strip()))
    runtime = [entry(t.format(**cfg), 'Licence: %s\n%s\n\n%s' % (lic, note.format(pyodide=cfg['pyodide'], source=cfg['sourceUrl']), read(os.path.join(TEXTS, f)).strip())) for t, lic, note, f in RUNTIME]
    return '\n\n\n'.join([
        part('Data, fonts and code taken over from the Horosa desktop app', 'Paths below refer to the source code of the desktop app.', desktop_part(read(os.path.join(src, 'THIRD_PARTY_NOTICES.md')), shipped) + own),
        part('The Python runtime of the calculation engine', '', runtime),
        part('Python packages in the calculation engine', '', wheel_part()),
        part('JavaScript packages in the app', '', npm_part(os.path.join(src, UI, 'node_modules'), package_dirs(modules) | set(ALWAYS))),
    ]) + '\n'


if __name__ == '__main__':
    print(notices(sys.argv[1], json.loads(read(sys.argv[2])), sys.argv[3], json.loads(read(os.path.join(QUEST, 'config', 'quest_release.json')))))
