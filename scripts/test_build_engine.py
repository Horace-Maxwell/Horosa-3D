# -*- coding: utf-8 -*-
"""engine/build_engine.py 的单测:已有的引擎包只在「正是从这一份源码做的、一个字节没动」时才沿用。
真正编字节码、做快照的那一步换成假的。用法:python3 scripts/test_build_engine.py(只用标准库,一两秒)"""
import contextlib
import gzip
import io
import json
import os
import shutil
import struct
import sys
import tempfile
import types
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'engine'))
import build_engine as eng  # noqa: E402

CFG = json.load(open(os.path.join(eng.QUEST, 'config', 'quest_release.json'), encoding='utf-8'))


def put(root, rel, text='x'):
    path = os.path.join(root, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as fh:
        fh.write(text)


class Reuse(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.tmp)
        self.web, self.cache, self.out = (os.path.join(self.tmp, d) for d in ('web', 'cache', 'out'))
        for f in eng.PYODIDE_FILES:
            put(self.cache, 'pyodide-%s/%s' % (CFG['pyodide'], f), f)
        for f in CFG['dataFiles']:
            put(self.web, f)
        for f in CFG['ephemerisFiles']:
            put(self.web, eng.SWE_DIR + '/' + f)
        put(self.web, 'astropy/websrv/a.py', '"""给开发看的记号"""\nX = 1\n')
        put(self.web, 'astropy/websrv/.horosa-cache/paramhash/x.json', '{"birth": "1990-01-01"}')      # 桌面版排过的盘:不许进包
        self.made, self.seen = 0, ''

    def fake(self, cmd, **kw):
        if cmd[1].endswith('cases.py'):
            return types.SimpleNamespace(returncode=0)
        self.made += 1
        out, tree = cmd[2:4]
        self.caches = [c for c, _, _ in os.walk(tree) if '.horosa-cache' in c]
        with open(os.path.join(tree, 'astropy/websrv/a.py'), encoding='utf-8') as fh:
            self.seen = fh.read()
        for n, body in (('horosa.pack.gz', struct.pack('<I', 2) + b'[]'), ('snapshot-1.bin.gz', b's')):
            with open(os.path.join(out, n), 'wb') as fh:
                fh.write(gzip.compress(body))
        return types.SimpleNamespace(returncode=0, stdout=json.dumps({'snapshot': 'snapshot-1.bin', 'files': 1, 'thawMs': 1}))

    def build(self, *more):
        with mock.patch.object(sys, 'argv', ['x', self.out, '--web', self.web, '--cache', self.cache, *more]), \
                mock.patch.object(eng, 'check_toolchain'), mock.patch.object(eng, 'patch_runtime'), \
                mock.patch.object(eng.subprocess, 'run', self.fake), contextlib.redirect_stdout(io.StringIO()):
            eng.main()
        with open(os.path.join(self.out, 'manifest.json'), encoding='utf-8') as fh:
            return json.load(fh)

    def test_reuse_only_same_source(self):
        first = self.build('--reuse')                       # 还没有包:照常做
        self.assertEqual((self.made, eng.flaws(self.out)), (1, []))
        self.assertNotIn('记号', self.seen)                 # 说明文字没进包
        self.assertEqual(self.caches, [])
        self.assertEqual(self.build('--reuse'), first)
        self.assertEqual(self.made, 1)
        put(self.web, 'astropy/websrv/a.py', '"""换了说明"""\nX = 1\n')
        self.assertEqual(self.build('--reuse')['inputs'], first['inputs'])
        self.assertEqual(self.made, 1)
        put(self.web, 'astropy/websrv/a.py', 'X = 2\n')
        self.assertNotEqual(self.build('--reuse')['inputs'], first['inputs'])
        self.assertEqual(self.made, 2)
        self.build()                                        # 不说沿用:总是重做
        self.assertEqual(self.made, 3)

    def test_touched_pack_is_rebuilt(self):
        self.build()
        for n, act in enumerate((lambda: put(self.out, 'worker.mjs', 'debug'), lambda: put(self.out, 'extra.js'),
                                 lambda: os.remove(os.path.join(self.out, 'horosa.pack.gz')), lambda: os.remove(os.path.join(self.out, 'manifest.json')))):
            act()
            self.assertTrue(eng.flaws(self.out))
            self.build('--reuse')
            self.assertEqual((self.made, eng.flaws(self.out)), (n + 2, []))


if __name__ == '__main__':
    unittest.main()
