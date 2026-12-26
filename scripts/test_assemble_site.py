# -*- coding: utf-8 -*-
"""assemble_site.py 的单测:哪些随首次打开下载、哪些用到才取,清单与文件对得上;该停的地方会停。
用法:python3 scripts/test_assemble_site.py(只用标准库,几秒)"""
import contextlib
import gzip
import hashlib
import io
import json
import os
import re
import shutil
import struct
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import assemble_site as site  # noqa: E402

INDEX = '<!doctype html><html lang="zh-Hans"><head><title>x</title></head><body><div id="root"><!-- 骨架 -->连接本地排盘服务<!-- boot-splash:end --></div><script src="./umi.1.js"></script></body></html>'
PHOTOS = {'fields': ['file', 'corners', 'uv', 'brightness', 'credit'], 'credits': [['Ann', 'CC BY 4.0', 'https://a.test/1'], ['Bo', 'CC0 1.0', '']],
          'photos': [['m31.webp', [], [], 1, 0], ['m33.webp', [], [], 1, 1], ['m32.webp', [], [], 1, 0]]}


PACK = ['astropy/websrv/a.pyc', 'flatlib-ctrad2/flatlib/x.pyc', 'site/swisseph.so']
MIT = 'MIT License\n\nCopyright (c) %s\n\nPermission is hereby granted, free of charge, to any person'
DESKTOP = '# 第三方声明\n\n## kintaiyi\n\nOnly on the desktop.\n\n## flatlib\n\n- License: MIT License\n\n## GeoNames (cities)\n\nCC BY 4.0\n\n## pdf-lib\n\nNot in the headset app.\n' \
    '\n## OpenCC dictionary data (opencc-js)\n\nApache License 2.0\n'

CITIES = json.dumps([{'n': '城%d' % i, 'e': 'City %d' % i, 'y': i / 10, 'x': 1} for i in range(120)], ensure_ascii=False)


def put(root, rel, data=b'x'):
    path = os.path.join(root, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'wb') as fh:
        fh.write(data if isinstance(data, bytes) else data.encode('utf-8'))


class Assemble(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.tmp)
        few = mock.patch.object(site, 'CITIES_MIN', 100)
        few.start()
        self.addCleanup(few.stop)
        self.app, self.engine, self.src, self.own, self.out = (os.path.join(self.tmp, d) for d in ('app', 'engine', 'src', 'own', 'out'))
        put(self.app, 'index.html', INDEX)
        put(self.app, 'umi.1.js', "const a='./sky/earth.webp';" + 'x' * 1000)
        put(self.app, 'static/a.1.woff2')
        put(self.app, 'static/a.2.ttf')
        put(self.app, 'astrodata/big.json')
        os.makedirs(os.path.join(self.app, 'vendor'))      # 主仓腾空了、构建照样带过来的目录
        for n in site.SKY_FIRST:
            put(self.app, site.PLANETARIUM + n, json.dumps(PHOTOS) if n == 'photos.json' else 'first ' + n)
        put(self.app, site.PLANETARIUM + 'stars-1.bin', os.urandom(2500000))
        for n in ('stars-4.bin', 'photos/m31.webp', 'photos/m32.webp', 'photos/m33.webp', 'figures/ori.webp', 'bodies/fine/moon-0-0.webp', 'stars-3.bin', 'features.json'):
            put(self.app, site.PLANETARIUM + n, 'later ' + n)
        put(self.app, site.PLANETARIUM + 'bodies/mars.webp', 'mars')
        put(self.engine, 'worker.mjs', 'worker')
        self.seal()
        put(self.src, 'LICENSE', 'AGPL')
        put(self.src, 'THIRD_PARTY_NOTICES.md', DESKTOP)
        put(self.src, 'Horosa-Web/flatlib-ctrad2/LICENSE', MIT % 'FlatAngle')
        put(self.src, 'Horosa-Web/astrostudyui/src/data/citiesFull.json', CITIES)
        put(self.src, 'Horosa-Web/astropy/resources/bsc5-LICENSE.txt', MIT % 'Bretton Wade')
        self.packages(alpha=('MIT', MIT % 'Ann'), beta=('MIT', MIT % 'Ann'), gamma=('ISC', 'ISC text of gamma'), delta=('MIT', None))
        put(self.own, 'earth.webp', 'earth')
        put(self.own, 'CREDITS.md', 'CREDITS of the headset app')

    def packages(self, **all_of_them):
        """依赖包:名字 → (许可, 许可文件的内容)。前端产物里记着它们都打进去了。"""
        ui = os.path.join(self.src, 'Horosa-Web/astrostudyui/node_modules')
        put(ui, '@umijs/deps/compiled/webpack/package.json', '{"name": "webpack", "license": "MIT"}')
        put(ui, '@umijs/deps/compiled/webpack/LICENSE', MIT % 'JS Foundation')
        for name, (lic, text) in all_of_them.items():
            put(ui, name + '/package.json', json.dumps(dict({'name': name, 'version': '1.0.0', 'author': 'Dee <d@x>'}, **({'license': lic} if lic else {}))))
            if text:
                put(ui, name + '/LICENSE', text)
        put(self.app, 'modules.json', json.dumps(['node_modules/%s/index.js' % n for n in all_of_them] + ['src/quest/QuestApp.js']))

    def seal(self):
        """引擎包:清单与文件对得上。"""
        index = json.dumps([[n, 0, 0] for n in PACK]).encode()
        put(self.engine, 'horosa.pack.gz', gzip.compress(struct.pack('<I', len(index)) + index))
        files = {}
        for d, _, names in os.walk(self.engine):
            for n in names:
                rel = os.path.relpath(os.path.join(d, n), self.engine)
                if rel != 'manifest.json':
                    files[rel] = {'sha256': site.sha_file(os.path.join(d, n))}
        put(self.engine, 'manifest.json', json.dumps({'files': files}))

    def run_site(self):
        def icons(cmd, **_):
            put(*os.path.split(cmd[-1])) if cmd[-1].endswith('.bin') else put(cmd[-1], 'icon-192.png')
        say = io.StringIO()
        argv = ['x', '--app', self.app, '--engine', self.engine, '--out', self.out, '--src', self.src]
        with mock.patch.object(sys, 'argv', argv), mock.patch.object(site, 'SKY', self.own), mock.patch.object(site.subprocess, 'run', icons), contextlib.redirect_stdout(say):
            site.main()
        return json.loads(say.getvalue())

    def lists(self):
        sw = site.read(os.path.join(self.out, 'sw.js'))
        return [json.loads(re.search(r'const %s = (\[.*\]);' % n, sw).group(1)) for n in ('PRECACHE', 'LATER')]

    def test_two_lists(self):
        said = self.run_site()
        first, later = self.lists()
        names = [u for u, _ in later]
        base = './' + site.PLANETARIUM
        self.assertEqual(names, [base + n for n in ('features.json', 'stars-3.bin', 'bodies/fine/moon-0-0.webp', 'figures/ori.webp',
                                                    'photos/m31.webp', 'photos/m32.webp', 'photos/m33.webp', 'stars-4.bin')])
        have = [u for u, _ in first]
        for n in site.SKY_FIRST + ('bodies/mars.webp',):
            self.assertIn(base + n, have)
        self.assertIn('./' + site.SHAPES, have)
        self.assertFalse(set(have) & set(names))
        # 站点里的每个文件都在两份清单之一,摘要对得上;离线缓存脚本自己不在里面
        every = {'./' + os.path.relpath(os.path.join(d, n), self.out).replace(os.sep, '/') for d, _, ns in os.walk(self.out) for n in ns if not d.endswith('.well-known')}
        self.assertEqual(every - {'./sw.js'}, set(have) - {'./'} | set(names))
        for url, digest in first + later:
            with open(os.path.join(self.out, 'index.html' if url == './' else url[2:]), 'rb') as fh:
                self.assertEqual(hashlib.sha256(fh.read()).hexdigest()[:16], digest, url)
        self.assertEqual(said['later'], len(later))
        self.assertGreater(said['bytes'], said['laterBytes'])

    def test_pruned_and_pages(self):
        said = self.run_site()
        for gone in ('astrodata', 'vendor', 'static/a.2.ttf', 'sky/CREDITS.md', 'modules.json'):
            self.assertFalse(os.path.exists(os.path.join(self.out, gone)), gone)
        self.assertTrue(os.path.isfile(os.path.join(self.out, 'sky/earth.webp')))
        page = site.read(os.path.join(self.out, 'index.html'))
        self.assertIn('<html lang="en">', page)
        self.assertIn('downloads about 3 MB. About 1 MB more', page)             # 2.5 MB 的星表加上别的,往上取整;后台再下的也写真数
        self.assertIn('首次打开约下载 3 MB,之后几秒即开。其余图片约 1 MB', page)
        self.assertNotRegex(page, r'[23]0 MB')
        self.assertNotIn('连接本地排盘服务', page)
        self.assertEqual(said['laterBytes'], sum(os.path.getsize(os.path.join(self.out, u[2:])) for u, _ in self.lists()[1]))

    def notices(self):
        page = site.read(os.path.join(self.out, 'licenses/THIRD_PARTY_NOTICES.html'))
        return page.replace('&quot;', '"').replace('&#x27;', "'")

    def test_built_from(self):
        """网页里写着是哪一版引擎、哪一版脚本:换引擎两样都变,只换脚本只变后一样;主包交给启动脚本执行、照样先取。"""
        def build():
            self.run_site()
            page = site.read(os.path.join(self.out, 'index.html'))
            return page, json.loads(re.search(r'__horosaBuild=(\{.*?\})<', page).group(1))
        page, one = build()
        self.assertLess(page.index('__horosaBuild='), page.index('win.HorosaXrBoot = boot'))
        self.assertIn('HorosaXrBoot.run("./umi.1.js")', page)
        self.assertIn('<link rel="preload" as="script" href="./umi.1.js">', page)
        self.assertNotIn('<script src=', page)
        os.rename(os.path.join(self.app, 'umi.1.js'), os.path.join(self.app, 'umi.2.js'))
        put(self.app, 'index.html', INDEX.replace('umi.1', 'umi.2'))
        two = build()[1]
        self.assertEqual(one['engine'], two['engine'])
        self.assertNotEqual(one['code'], two['code'])
        put(self.engine, 'worker.mjs', 'worker 2')
        self.seal()
        three = build()[1]
        self.assertNotEqual(two['engine'], three['engine'])
        self.assertNotEqual(two['code'], three['code'])
        put(self.app, 'index.html', INDEX.replace('umi.1', 'other.1'))
        self.stops('主脚本')

    def test_notices_cover_what_ships(self):
        self.run_site()
        text = self.notices()
        at = [text.index(x) for x in ('CREDITS of the headset app', 'flatlib\n-------', 'GeoNames (cities)', 'Copyright (c) FlatAngle', 'Copyright (c) Bretton Wade',
                                      'Pyodide 314.0.8 (modified)', 'Mozilla Public License Version 2.0', 'PYTHON SOFTWARE FOUNDATION LICENSE VERSION 2', 'Emscripten authors', 'Rich Felker',
                                      'jsonpickle 4.1.1', 'python-dateutil 2.9.0.post0', 'six 1.17.0', 'alpha 1.0.0 (MIT)\nbeta 1.0.0 (MIT)\n', 'gamma 1.0.0 (ISC)', 'JS Foundation',
                                      'm31, m32: Ann. CC BY 4.0. https://a.test/1', 'm33: Bo. CC0 1.0.')]
        self.assertEqual(at, sorted(at))
        self.assertEqual(text.count('Copyright (c) Ann'), 1)          # 一模一样的许可只印一遍
        self.assertIn('delta 1.0.0 (MIT), by Dee', text)              # 没带许可文件的照实说
        self.assertIn('contain no licence file', text)
        for absent in ('kintaiyi', 'Not in the headset app', 'Astrological symbols'):
            self.assertNotIn(absent, text)

    def test_cities_in_lines(self):
        """地名大库:一行一小把,次序不变、一座不少;不当脚本打包也写来历;不像大库就停。"""
        self.run_site()
        lines = site.read(os.path.join(self.out, 'cities.txt')).split('\n')
        self.assertEqual(lines.pop(), '')
        self.assertTrue(all(len(json.loads(x)) <= site.CITIES_LINE for x in lines))
        self.assertEqual([c for x in lines for c in json.loads(x)], json.loads(CITIES))
        self.assertIn('./cities.txt', [f[0] for f in self.lists()[0]])
        self.assertIn('GeoNames', self.notices())
        put(self.src, 'Horosa-Web/astrostudyui/src/data/citiesFull.json', '[]')
        self.stops('大库')

    def test_notices_cover_made_tables(self):
        """用别人的词典生成的表:生成它的包没打进来,表打进来了就要写来历。"""
        def shipped(*data):
            put(self.app, 'modules.json', json.dumps(['node_modules/alpha/index.js', 'src/quest/QuestApp.js', *data]))
            self.run_site()
            return self.notices()
        for data in ('src/data/cityTradSimpMap.json', 'src/data/citiesFull.json'):
            text = shipped(data)
            self.assertIn('OpenCC dictionary data (opencc-js)', text)
            self.assertIn(data, text)
            self.assertIn('Apache License 2.0\n\nIn the headset app: ', text)

    def test_stops_on_licence_trouble(self):
        self.packages(alpha=(None, None))
        self.stops('alpha')
        self.packages(alpha=('SEE LICENSE IN x', 'text'))
        self.stops('alpha')
        self.packages(alpha=('(MIT OR GPL-3.0)', MIT % 'Ann'))
        put(self.src, 'THIRD_PARTY_NOTICES.md', DESKTOP + '\n## 新来的\n\ntext\n')
        self.stops('新来的')

    def test_unused_font_dropped(self):
        put(self.app, 'static/morinus-webfont.1.woff2')
        put(self.app, 'static/morinus-webfont.1.ttf')
        put(self.app, 'static/ywastrochart.1.woff2')
        face = '@font-face{font-family:"%s";src:url(static/%s.1.woff2) format("woff2"),url(static/%s.1.ttf);font-weight:400}'
        put(self.app, 'umi.1.css', 'a{color:red}' + face % (('Morinus',) + ('morinus-webfont',) * 2) + face % (('ywastrochart',) * 3))
        self.run_site()
        css = site.read(os.path.join(self.out, 'umi.1.css'))
        self.assertEqual(css, 'a{color:red}' + face % (('ywastrochart',) * 3))
        self.assertEqual(sorted(os.listdir(os.path.join(self.out, 'static'))), ['a.1.woff2', 'ywastrochart.1.woff2'])
        self.assertIn('Astrological symbols', self.notices())
        put(self.app, 'x.js', 'label:"Morinus",style:{fontFamily:"Morinus"}')
        self.stops('Morinus')

    def test_local_paths(self):
        ui = os.path.join(self.src, 'Horosa-Web/astrostudyui')
        put(self.app, 'umi.1.js', "const a='./sky/earth.webp';Q({path:%s,m:%s});" % (json.dumps(ui + '/src/.umi/runtime.tsx'), json.dumps(ui + '/node_modules/a/b.js')))
        one = self.run_site()['version']
        code = site.read(os.path.join(self.out, 'umi.1.js'))
        self.assertIn('Q({path:"./src/.umi/runtime.tsx",m:"node_modules/a/b.js"})', code)
        self.assertNotIn(self.tmp, code)
        moved = os.path.join(self.tmp, 'elsewhere')                  # 换个地方展开源码,站点一个字节不变
        os.rename(self.src, moved)
        self.src = moved
        put(self.app, 'umi.1.js', code.replace('./src/', moved + '/Horosa-Web/astrostudyui/src/').replace('"node_modules/', '"' + moved + '/Horosa-Web/astrostudyui/node_modules/'))
        self.assertEqual(self.run_site()['version'], one)

    def test_stops_on_exposed_text(self):
        home = os.path.expanduser('~')
        for name, text in (('path.js', '"%s/x"' % home), ('photo.txt', 'by %s' % os.path.basename(home))):
            put(self.app, name, text)
            if site.release_filter.private_patterns().search(text.encode()):       # 用户名谁都可能叫的机器上不查那一条
                self.stops(name)
            os.remove(os.path.join(self.app, name))

    def test_failure_leaves_old_site(self):
        self.run_site()
        before = {os.path.join(d, n): site.sha_file(os.path.join(d, n)) for d, _, ns in os.walk(self.out) for n in ns}
        put(self.app, 'y.js', '/* ' + site.release_filter.MARK + 'x */')
        self.stops('y.js')
        self.assertEqual({os.path.join(d, n): site.sha_file(os.path.join(d, n)) for d, _, ns in os.walk(self.out) for n in ns}, before)
        self.assertEqual(sorted(n for n in os.listdir(self.tmp) if n.startswith('out')), ['out'])
        os.remove(os.path.join(self.app, 'y.js'))
        put(self.app, 'z.js', 'new')
        self.run_site()
        self.assertTrue(os.path.isfile(os.path.join(self.out, 'z.js')))
        self.assertEqual(sorted(n for n in os.listdir(self.tmp) if n.startswith('out')), ['out'])

    def test_failed_swap_puts_old_back(self):
        self.run_site()
        real = os.rename

        def rename(a, b):
            if a.endswith('.new'):
                raise OSError('no')
            real(a, b)
        with mock.patch.object(site.os, 'rename', rename), self.assertRaises(OSError):
            self.run_site()
        self.assertTrue(os.path.isfile(os.path.join(self.out, 'sw.js')))

    def test_stops_on_torn_engine(self):
        put(self.engine, 'worker.mjs', 'debug')
        self.stops('worker.mjs')
        self.seal()
        put(self.engine, 'more.js')
        self.stops('more.js')
        os.remove(os.path.join(self.engine, 'manifest.json'))
        self.stops('manifest.json')

    def test_stops_without_module_list(self):
        put(self.app, 'modules.json', json.dumps(['node_modules/alpha/index.js']))
        self.stops('src/quest/')
        os.remove(os.path.join(self.app, 'modules.json'))
        self.stops('modules.json')

    def test_same_input_same_version(self):
        one = self.run_site()['version']
        self.assertEqual(self.run_site()['version'], one)
        put(self.app, site.PLANETARIUM + 'photos/m31.webp', 'other')
        self.assertNotEqual(self.run_site()['version'], one)

    def stops(self, words):
        with self.assertRaises(SystemExit) as got:
            self.run_site()
        self.assertIn(words, str(got.exception))

    def test_stops_on_missing_sky(self):
        os.remove(os.path.join(self.app, site.PLANETARIUM + 'stars-2.bin'))
        self.stops('stars-2.bin')

    def test_stops_on_unknown_folder(self):
        put(self.app, 'new-models/a.bin')
        self.stops('new-models/')

    def test_stops_on_lost_picture(self):
        put(self.app, 'x.js', 'get("sky/star3d.bin")')
        self.stops('sky/star3d.bin')

    def test_stops_on_unused_picture(self):
        put(self.own, 'old.webp')
        self.stops('old.webp')

    def test_stops_on_private_text(self):
        put(self.app, 'y.js', '/* ' + site.release_filter.MARK + 'x */')
        self.stops('y.js')

    def test_stops_on_uncredited_photo(self):
        bad = dict(PHOTOS, credits=[['Ann', '', ''], ['Bo', 'CC0 1.0', '']])
        put(self.app, site.PLANETARIUM + 'photos.json', json.dumps(bad))
        self.stops('m31')


if __name__ == '__main__':
    unittest.main()
