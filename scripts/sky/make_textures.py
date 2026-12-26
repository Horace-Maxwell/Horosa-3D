#!/usr/bin/env python3
"""从本机装着的 Stellarium 里取地球那张影像,缩到够用的大小存成 WebP(作者与授权见 app/assets/sky/CREDITS.md)。
用法:python3 make_textures.py <…/Stellarium.app/Contents/Resources/textures> <输出目录>"""
import os
import sys

from PIL import Image

Image.MAX_IMAGE_PIXELS = None
JOBS = [('earthmap.png', 'earth.webp', (512, 256), 90)]            # 源文件, 输出, 尺寸, 质量(别的天体用星阙自己带的;地球它没有,太阳系模型要用)
src, out = sys.argv[1:3]
os.makedirs(out, exist_ok=True)
for name, dst, size, q in JOBS:
    im = Image.open(os.path.join(src, name)).convert('RGB')
    if size and im.size != size:
        im = im.resize(size, Image.LANCZOS)
    path = os.path.join(out, dst)
    im.save(path, 'WEBP', quality=q, method=6)
    print(dst, im.size, os.path.getsize(path))
