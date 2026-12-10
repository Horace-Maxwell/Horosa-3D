# -*- coding: utf-8 -*-
"""打头显版计算引擎目录(静态文件,随站点一起离线缓存)。

用法:python3 build_engine.py <输出目录> --web <主仓源码树的 Horosa-Web> [--cache <工具链缓存>](build_quest.sh 会传)

输出目录结构:
  worker.mjs            引擎线程(Web Worker,模块型)
  pyodide/              Pyodide 运行时(5 个文件)
  wheels/               依赖 wheel(pyswisseph 为本仓自编的 wasm 版,其余为 Pyodide 官方包)
  horosa.zip            引擎入口 + 桌面版计算服务源码 + 运行所需数据(星表 / 精简星历)
  manifest.json         版本 / 清单 / 各文件 sha256

取舍(config/quest_release.json 单一出处):
  · 源码:sourceDirs 下全部 .py(不按实测裁剪 —— 冷门选项走到的 import 也在);
  · 数据:dataFiles + sourceDirs 下的小数据文件(排除 dataExcludeDirs / dataExcludeSuffixes);
  · 星历:ephemerisFiles(1200–3000 年,第 0 阶段实测与全量一致)。
工具链缓存默认 ~/Library/Caches/horosa-quest(pyodide-<版本>/ 与 wheels/;来历见 toolchain/README.md)。
"""
import argparse
import hashlib
import json
import os
import shutil
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
QUEST = os.path.dirname(HERE)
PYODIDE_FILES = ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json']
SWE_DIR = 'flatlib-ctrad2/flatlib/resources/swefiles'
# zip 内固定时间戳:同一输入两次打包逐字节相同(离线缓存按 sha256 判更新)
ZIP_TIME = (2026, 1, 1, 0, 0, 0)


def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def zip_add(z, src, arc):
    info = zipfile.ZipInfo(arc, ZIP_TIME)
    info.compress_type = zipfile.ZIP_DEFLATED
    info.external_attr = 0o644 << 16
    with open(src, 'rb') as fh:
        z.writestr(info, fh.read(), compresslevel=9)


def collect_sources(web, cfg):
    files = []
    excl_dirs = [os.path.join(web, d) + os.sep for d in cfg['dataExcludeDirs']]
    for d in cfg['sourceDirs']:
        root = os.path.join(web, d)
        for cur, dirs, names in os.walk(root):
            dirs[:] = sorted(x for x in dirs if x not in ('__pycache__', 'tests', 'test'))
            for n in sorted(names):
                p = os.path.join(cur, n)
                if n.endswith('.py'):
                    files.append(p)
                    continue
                if any(n.endswith(s) for s in cfg['dataExcludeSuffixes']):
                    continue
                if any((p + os.sep).startswith(x) or p.startswith(x) for x in excl_dirs):
                    continue
                files.append(p)
    for f in cfg['dataFiles']:
        files.append(os.path.join(web, f))
    for f in cfg['ephemerisFiles']:
        files.append(os.path.join(web, SWE_DIR, f))
    return files


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('out')
    ap.add_argument('--web', required=True)
    ap.add_argument('--cache', default=os.path.expanduser('~/Library/Caches/horosa-quest'))
    args = ap.parse_args()
    cfg = json.load(open(os.path.join(QUEST, 'config', 'quest_release.json'), encoding='utf-8'))
    web = os.path.realpath(args.web)
    out = os.path.realpath(args.out)
    pyodide_dir = os.path.join(args.cache, 'pyodide-%s' % cfg['pyodide'])
    wheel_dir = os.path.join(args.cache, 'wheels')
    for need in (pyodide_dir, wheel_dir):
        if not os.path.isdir(need):
            sys.exit('缺工具链缓存:%s(见 engine/toolchain/README.md)' % need)

    if os.path.isdir(out):
        shutil.rmtree(out)
    os.makedirs(os.path.join(out, 'pyodide'))
    os.makedirs(os.path.join(out, 'wheels'))
    shutil.copy2(os.path.join(HERE, 'worker.mjs'), os.path.join(out, 'worker.mjs'))
    for f in PYODIDE_FILES:
        shutil.copy2(os.path.join(pyodide_dir, f), os.path.join(out, 'pyodide', f))

    wheels = []
    for prefix in cfg['wheels']:
        hits = sorted(f for f in os.listdir(wheel_dir) if f.startswith(prefix + '-') and f.endswith('.whl'))
        if len(hits) != 1:
            sys.exit('wheel 不唯一或缺失:%s → %s' % (prefix, hits))
        shutil.copy2(os.path.join(wheel_dir, hits[0]), os.path.join(out, 'wheels', hits[0]))
        wheels.append(hits[0])

    sources = collect_sources(web, cfg)
    missing = [p for p in sources if not os.path.isfile(p)]
    if missing:
        sys.exit('源文件缺失:%s' % missing[:5])
    zpath = os.path.join(out, 'horosa.zip')
    with zipfile.ZipFile(zpath, 'w') as z:
        for arc, src in (('engine/horosa_engine.py', os.path.join(HERE, 'py', 'horosa_engine.py')),
                         ('engine/cherrypy/__init__.py', os.path.join(HERE, 'py', 'cherrypy', '__init__.py'))):
            zip_add(z, src, arc)
        for p in sources:
            zip_add(z, p, os.path.relpath(p, web))

    files = {}
    for cur, _, names in os.walk(out):
        for n in sorted(names):
            p = os.path.join(cur, n)
            files[os.path.relpath(p, out)] = {'bytes': os.path.getsize(p), 'sha256': sha256(p)}
    manifest = {
        'version': cfg['version'],
        'pyodide': cfg['pyodide'],
        'wheels': wheels,
        'source': 'horosa.zip',
        'files': files,
    }
    with open(os.path.join(out, 'manifest.json'), 'w', encoding='utf-8') as fh:
        json.dump(manifest, fh, ensure_ascii=False, indent=1, sort_keys=True)
    total = sum(v['bytes'] for v in files.values())
    print('engine built: %s  %.1f MB  (horosa.zip %.1f MB, %d source/data files)' % (
        out, total / 1e6, os.path.getsize(zpath) / 1e6, len(sources)))


if __name__ == '__main__':
    main()
