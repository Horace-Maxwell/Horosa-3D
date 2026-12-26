# -*- coding: utf-8 -*-
"""打头显版计算引擎目录(静态文件,随站点一起离线缓存)。

用法:python3 build_engine.py <输出目录> --web <主仓源码树的 Horosa-Web> [--cache <工具链缓存>] [--reuse](build_quest.sh 会传)
--reuse:输出目录里已有的包正是从这一份源码、这一套工具做出来的就沿用;不是就照常重做。

输出目录结构:
  worker.mjs / boot.mjs 引擎线程(Web Worker,模块型)与起引擎的公用部分
  pyodide/              Pyodide 运行时(5 个文件;标准库编成字节码)
  horosa.pack.gz        引擎入口 + 桌面版计算服务源码(字节码)+ 依赖 + 星历库 + 运行所需数据(星表 / 精简星历)
  snapshot-<摘要>.bin.gz 解释器起好、计算模块导入完的内存快照:第二次打开起直接铺回来(没有它也能起,只是慢)
  manifest.json         版本 / 清单 / 各文件 sha256 / inputs(全部素材与工具的摘要:认得出这个包是从哪一份做的)

取舍(config/quest_release.json 单一出处):
  · 源码:sourceDirs 下全部 .py(不按实测裁剪 —— 冷门选项走到的 import 也在);
  · 数据:dataFiles + sourceDirs 下的小数据文件(排除 dataExcludeDirs / dataExcludeSuffixes);
  · 星历:ephemerisFiles(1200–3000 年,第 0 阶段实测与全量一致);
  · 主仓里标着不随发布走的文件与段落一律剔掉,剔不干净就不出包;说明文字(docstring)不带(release_filter.py)。
运行时取自本机缓存 ~/Library/Caches/horosa-quest(pyodide-<版本>/),依赖 wheel 在仓里 toolchain/wheels/;来历见 toolchain/README.md。
"""
import argparse
import gzip
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import zipfile

import release_filter

HERE = os.path.dirname(os.path.abspath(__file__))
QUEST = os.path.dirname(HERE)
PYODIDE_FILES = ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json']
SWE_DIR = 'flatlib-ctrad2/flatlib/resources/swefiles'


def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def collect_sources(web, cfg):
    files = []
    excl_dirs = [os.path.join(web, d) + os.sep for d in cfg['dataExcludeDirs']]
    for d in cfg['sourceDirs']:
        root = os.path.join(web, d)
        for cur, dirs, names in os.walk(root):
            dirs[:] = sorted(x for x in dirs if x not in ('__pycache__', 'tests', 'test', '.horosa-cache'))      # .horosa-cache:桌面版记着排过的盘,万万不能进包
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


def patch_runtime(path):
    """铺内存快照之前先把内存扩到装得下:这一版 Pyodide 按快照长度设的初始内存不起作用(内存是 wasm 模块自带的),
    快照比出厂的 30 MB 大就铺不回来。"""
    s = open(path, encoding='utf-8').read()
    old = 'return Module.HEAP8.set(t),l};'
    new = 'return Module.HEAP8.length<t.length&&growMemory(t.length),Module.HEAP8.set(t),l};'
    if s.count(old) != 1 or 'growMemory=' not in s:
        sys.exit('Pyodide 换了版本?找不到铺快照的那一句,补丁没打上(见 patch_runtime)')
    with open(path, 'w', encoding='utf-8') as fh:
        fh.write(s.replace(old, new))


def check_toolchain(cache):
    """运行时与 wheel 的内容要与登记的一致(缓存被换过、下错版本当场停)。"""
    for line in open(os.path.join(HERE, 'toolchain', 'SHA256SUMS'), encoding='utf-8'):
        want, rel = line.split()
        path = os.path.join(os.path.join(HERE, 'toolchain') if rel.startswith('wheels/') else cache, rel)
        got = hashlib.sha256(open(path, 'rb').read()).hexdigest() if os.path.isfile(path) else '缺文件'
        if got != want:
            sys.exit('工具链与 engine/toolchain/SHA256SUMS 对不上:%s(%s)' % (path, got))


def lay_tree(tree, web, cfg):
    """把要打包的素材摆进 tree(engine/ astropy/ flatlib-ctrad2/ site/)。返回主仓里不随发布走、没摆进来的文件。"""
    def put(src, arc, body=None):
        dst = os.path.join(tree, arc)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        if body is None:
            shutil.copyfile(src, dst)
            return
        with open(dst, 'wb') as fh:
            fh.write(body)
    sources = collect_sources(web, cfg)
    missing = [p for p in sources if not os.path.isfile(p)]
    if missing:
        sys.exit('源文件缺失:%s' % missing[:5])
    for cur, _, names in os.walk(os.path.join(HERE, 'py')):
        for n in names:
            if n.endswith('.py'):
                p = os.path.join(cur, n)
                put(p, 'engine/' + os.path.relpath(p, os.path.join(HERE, 'py')))
    removed = []
    for p in sources:
        arc = os.path.relpath(p, web)
        with open(p, 'rb') as fh:
            body = release_filter.project(fh.read(), arc)
        if body is None:
            removed.append(arc)
            continue
        put(p, arc, release_filter.drop_docs(body, arc) if arc.endswith('.py') else body)
    leaks = release_filter.audit(tree, removed)
    if leaks:
        sys.exit('不随发布走的源码没剔干净,不出包:\n  ' + '\n  '.join(leaks[:20]))
    # 依赖 wheel 拆开并进同一个包(site/):开机时不必逐个装
    wheel_dir = os.path.join(HERE, 'toolchain', 'wheels')
    for prefix in cfg['wheels']:
        hits = sorted(f for f in os.listdir(wheel_dir) if f.startswith(prefix + '-') and f.endswith('.whl'))
        if len(hits) != 1:
            sys.exit('wheel 不唯一或缺失:%s → %s' % (prefix, hits))
        with zipfile.ZipFile(os.path.join(wheel_dir, hits[0])) as z:
            z.extractall(os.path.join(tree, 'site'))
    return removed


def inputs_of(tree, cfg):
    """做出这个包的全部东西的摘要:素材树、运行时(按登记的摘要)、本目录里的工具、版本号。一处不同就不是同一个包。"""
    h = hashlib.sha256()
    rows = [(os.path.relpath(p, tree).replace(os.sep, '/'), p) for p in release_filter.walk(tree)]
    rows += [('/' + n, os.path.join(HERE, n)) for n in ('boot.mjs', 'worker.mjs', 'precompile.mjs', 'build_engine.py', 'verify/cases.py', 'toolchain/SHA256SUMS')]
    for name, path in sorted(rows):
        h.update(name.encode('utf-8') + b'\0' + sha256(path).encode('ascii') + b'\n')
    h.update(('%s %s' % (cfg['version'], cfg['pyodide'])).encode('utf-8'))
    return h.hexdigest()


def flaws(out):
    """引擎目录与它自己的清单对不对得上:缺的、多的、内容不同的。没有清单 = 没做完。"""
    try:
        with open(os.path.join(out, 'manifest.json'), encoding='utf-8') as fh:
            listed = json.load(fh)['files']
    except (OSError, ValueError, KeyError):
        return ['manifest.json']
    have = {os.path.relpath(p, out).replace(os.sep, '/') for p in release_filter.walk(out)} - {'manifest.json'}
    return sorted(have ^ set(listed)) + sorted(n for n in have & set(listed) if sha256(os.path.join(out, n)) != listed[n]['sha256'])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('out')
    ap.add_argument('--web', required=True)
    ap.add_argument('--cache', default=os.path.expanduser('~/Library/Caches/horosa-quest'))
    ap.add_argument('--reuse', action='store_true')
    args = ap.parse_args()
    cfg = json.load(open(os.path.join(QUEST, 'config', 'quest_release.json'), encoding='utf-8'))
    web = os.path.realpath(args.web)
    out = os.path.realpath(args.out)
    pyodide_dir = os.path.join(args.cache, 'pyodide-%s' % cfg['pyodide'])
    if not os.path.isdir(pyodide_dir):
        sys.exit('缺工具链缓存:%s(见 engine/toolchain/README.md)' % pyodide_dir)
    check_toolchain(args.cache)

    node = os.environ.get('HOROSA_QUEST_NODE', 'node')
    with tempfile.TemporaryDirectory(prefix='horosa-engine-') as tree:
        removed = lay_tree(tree, web, cfg)
        inputs = inputs_of(tree, cfg)
        if args.reuse and not flaws(out):
            with open(os.path.join(out, 'manifest.json'), encoding='utf-8') as fh:
                if json.load(fh).get('inputs') == inputs:
                    print('引擎包沿用已有的:正是从这一份源码做的')
                    return
            print('已有的引擎包不是从这一份源码做的,重做')
        if os.path.isdir(out):
            shutil.rmtree(out)
        os.makedirs(os.path.join(out, 'pyodide'))
        for f in PYODIDE_FILES:
            shutil.copy2(os.path.join(pyodide_dir, f), os.path.join(out, 'pyodide', f))
        patch_runtime(os.path.join(out, 'pyodide', 'pyodide.asm.mjs'))
        for f in ('boot.mjs', 'worker.mjs'):
            shutil.copy2(os.path.join(HERE, f), os.path.join(out, f))
        # 编成字节码、打包、做快照(要用头显上那一个 Pyodide 来做,见 precompile.mjs)
        cases = os.path.join(os.path.dirname(tree), os.path.basename(tree) + '-cases.json')
        with open(cases, 'w', encoding='utf-8') as fh:
            subprocess.run([sys.executable, os.path.join(HERE, 'verify', 'cases.py')], stdout=fh, check=True)
        try:
            r = subprocess.run([node, os.path.join(HERE, 'precompile.mjs'), out, tree, cases], stdout=subprocess.PIPE, text=True)
        finally:
            os.remove(cases)
        if r.returncode:
            sys.exit('引擎预编译失败:%s' % (r.stdout.strip() or '见上'))
        made = json.loads(r.stdout.strip().split('\n')[-1])
        with gzip.open(os.path.join(out, 'horosa.pack.gz')) as fh:
            leaks = release_filter.audit_pack(fh.read(), removed)
        with gzip.open(os.path.join(out, made['snapshot'] + '.gz')) as fh:
            leaks += ['内存快照里还有不随发布走的记号'] if release_filter.marked(fh.read()) else []
        if leaks:
            shutil.rmtree(out)
            sys.exit('不随发布走的源码进了引擎包:\n  ' + '\n  '.join(leaks[:20]))

    files = {}
    for cur, _, names in os.walk(out):
        for n in sorted(names):
            p = os.path.join(cur, n)
            files[os.path.relpath(p, out)] = {'bytes': os.path.getsize(p), 'sha256': sha256(p)}
    manifest = {
        'version': cfg['version'],
        'pyodide': cfg['pyodide'],
        'source': 'horosa.pack.gz',
        'snapshot': made['snapshot'],
        'inputs': inputs,
        'files': files,
    }
    with open(os.path.join(out, 'manifest.json'), 'w', encoding='utf-8') as fh:
        json.dump(manifest, fh, ensure_ascii=False, indent=1, sort_keys=True)
    total = sum(v['bytes'] for v in files.values())
    print('engine built: %s  %.1f MB  (源码与数据 %d 件 %.1f MB,快照 %.1f MB,铺回来 %d ms,剔掉主仓不随发布走的文件 %d 个)' % (
        out, total / 1e6, made['files'], files['horosa.pack.gz']['bytes'] / 1e6, files[made['snapshot'] + '.gz']['bytes'] / 1e6, made['thawMs'], len(removed)))


if __name__ == '__main__':
    main()
