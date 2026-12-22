#!/usr/bin/env python3
"""从本机装着的 Stellarium 里取几张授权允许再分发的天文影像,缩到头显够用的大小存成 WebP(各张的作者与授权见 app/assets/sky/CREDITS.md)。
用法:python3 make_textures.py <…/Stellarium.app/Contents/Resources/textures> <输出目录>"""
import os
import sys

from PIL import Image

Image.MAX_IMAGE_PIXELS = None
JOBS = [            # 源文件, 输出, 尺寸, 质量
    ('milkyway.png', 'milkyway.webp', (2048, 1024), 90),
    ('moon_4k.jpg', 'moon.webp', (2048, 1024), 86),
    ('sun.webp', 'sun.webp', (1024, 512), 84),
    ('mercury.png', 'mercury.webp', None, 90),
    ('venus.png', 'venus.webp', None, 90),
    ('jupiter.png', 'jupiter.webp', None, 92),
    ('saturn.png', 'saturn.webp', None, 92),
    ('uranus.png', 'uranus.webp', None, 90),
    ('neptune.png', 'neptune.webp', None, 90),
    ('pluto.png', 'pluto.webp', None, 90),
    ('mars.png', 'mars.webp', None, 90),
    ('earthmap.png', 'earth.webp', (512, 256), 90),
]
src, out = sys.argv[1:3]
os.makedirs(out, exist_ok=True)
for name, dst, size, q in JOBS:
    im = Image.open(os.path.join(src, name)).convert('RGB')
    if size and im.size != size:
        im = im.resize(size, Image.LANCZOS)
    path = os.path.join(out, dst)
    im.save(path, 'WEBP', quality=q, method=6)
    print(dst, im.size, os.path.getsize(path))
