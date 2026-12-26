# -*- coding: utf-8 -*-
"""check_listing.py 与 store_assets.sh 的单测:截图的名字、张数、规格不对都要拦下来;一键出图做出来的那五张正好过得了。
用法:python3 scripts/test_check_listing.py(要有 Pillow,一两秒)"""
import os
import shutil
import struct
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import check_listing as lst  # noqa: E402

NODE = '''#!%s
import os, sys
from PIL import Image
out = sys.argv[6]
os.makedirs(out, exist_ok=True)
for i in range(1, 6):
    Image.new('RGBA', (2560, 1440), (i, len(out), 0, 255)).save('%%s/%%02d-shot.png' %% (out, i))
''' % sys.executable


class Listing(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.tmp)
        self.upload = os.path.join(self.tmp, 'build/store/upload')
        for rel in ('scripts/check_listing.py', 'scripts/store_assets.sh', 'store/listing.md'):
            os.makedirs(os.path.dirname(os.path.join(self.tmp, rel)), exist_ok=True)
            shutil.copy(os.path.join(os.path.dirname(HERE), rel), os.path.join(self.tmp, rel))

    def shots(self, lang, names, size=(2560, 1440), depth=8, kind=2):
        folder = os.path.join(self.upload, lang)
        shutil.rmtree(folder, ignore_errors=True)
        os.makedirs(folder)
        for n in names:
            with open(os.path.join(folder, n + '.png'), 'wb') as fh:
                fh.write(b'\x89PNG\r\n\x1a\n' + struct.pack('>I4sIIBBBBB', 13, b'IHDR', *size, depth, kind, 0, 0, 0))

    def check(self, *args):
        r = subprocess.run([sys.executable, '-B', os.path.join(self.tmp, 'scripts/check_listing.py'), *args], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        return r.returncode, r.stdout.decode('utf-8')

    def test_five_named_shots(self):
        names = [n for n, _ in lst.SHOTS]
        self.assertEqual(len(names), 5)
        self.assertEqual(self.check()[0], 0)                      # 还没拍过:只查文案
        for lang in ('zh', 'en'):
            self.shots(lang, names)
        self.assertEqual(self.check()[0], 0)
        # 上一版界面的那五张:张数、尺寸都对,也不能交
        self.shots('en', ['01-milky-way', '02-constellations', '03-step-into-the-stars', '04-solar-system', '05-chart3d'])
        code, said = self.check()
        self.assertEqual(code, 1)
        for word in ('05-chart3d', '02-armillary-sphere', 'store_assets.sh'):
            self.assertIn(word, said)
        self.shots('en', names[:4])
        self.assertEqual(self.check()[0], 1)
        self.shots('en', names, size=(1440, 1440))
        self.assertEqual(self.check()[0], 1)
        self.shots('en', names, kind=6)
        self.assertEqual(self.check()[0], 1)

    def test_named_folder_must_be_there(self):
        self.assertEqual(self.check(os.path.join(self.upload, 'nowhere'))[0], 1)

    def test_store_assets_makes_what_is_checked(self):
        tools = os.path.join(self.tmp, 'bin')
        os.makedirs(tools)
        for path, text in ((os.path.join(tools, 'node'), NODE), (os.path.join(tools, 'python3'), '#!/bin/bash\nexec "%s" "$@"\n' % sys.executable),
                           (os.path.join(self.tmp, 'scripts/make_store_art.py'), 'import os, sys\nos.makedirs(sys.argv[2] + "/en", exist_ok=True)\n')):
            with open(path, 'w', encoding='utf-8') as fh:
                fh.write(text)
            os.chmod(path, 0o755)
        self.shots('zh', ['05-chart3d'])                          # 上回留下的名字不同:换掉,不混着
        r = subprocess.run(['bash', os.path.join(self.tmp, 'scripts/store_assets.sh'), 'pw', 'exe', 'iwer'], stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                           env=dict(os.environ, PATH=tools + os.pathsep + os.environ['PATH'], PYTHONDONTWRITEBYTECODE='1'))
        self.assertEqual(r.returncode, 0, r.stdout.decode('utf-8'))
        for lang in ('zh', 'en'):
            self.assertEqual(sorted(os.listdir(os.path.join(self.upload, lang))), [n + '.png' for n, _ in lst.SHOTS])
        self.assertEqual(self.check()[0], 0)


if __name__ == '__main__':
    unittest.main()
