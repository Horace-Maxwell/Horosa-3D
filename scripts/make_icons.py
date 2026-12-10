# -*- coding: utf-8 -*-
"""星阙 3D 图标:直接用星阙现有的正式应用图标(site/icon-source.png,即对外发行版桌面图标,不带内部版角标),
按 PWA 与上架要求裁出各尺寸,不另画。

用法:python3 make_icons.py <输出目录>
产物:icon-192.png / icon-512.png(圆角方块原样,四角透明)
      maskable-512.png(满版底:系统会按圆形 / 圆角裁切,图案收在中心安全区内)
      store-1024.png(上架用方形主图,满版底)
"""
import os
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SOURCE = os.path.join(os.path.dirname(HERE), 'site', 'icon-source.png')


def main():
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    src = Image.open(SOURCE).convert('RGBA')
    tile = src.crop(src.getchannel('A').getbbox())   # 去掉外圈透明留白,只留圆角方块
    for size in (192, 512):
        tile.resize((size, size), Image.LANCZOS).save(os.path.join(out, f'icon-{size}.png'), optimize=True)
    # 满版:图案(新月 + 行星)都在方块中心半径约 0.33 宽的圆内;圆外一律换成方块自己的底色
    # (去掉圆角与描边),再按「图案半径 ≈ 画布 34%」取景(安全区是 40%) —— 系统怎么裁切都不会切到图案
    from PIL import ImageDraw
    w, h = src.size
    cx, cy = w // 2, h // 2
    bg = src.getpixel((cx, cy))[:3] + (255,)
    keep_r = int(w * 0.337)
    mask = Image.new('L', src.size, 0)
    ImageDraw.Draw(mask).ellipse([cx - keep_r, cy - keep_r, cx + keep_r, cy + keep_r], fill=255)
    full = Image.new('RGBA', src.size, bg)
    full.paste(src, (0, 0), mask)
    half = int(keep_r / 0.34 / 2) + 2   # 0.34:比安全区再留一圈余量
    full = full.crop((cx - half, cy - half, cx + half, cy + half))
    full.resize((512, 512), Image.LANCZOS).save(os.path.join(out, 'maskable-512.png'), optimize=True)
    full.resize((1024, 1024), Image.LANCZOS).save(os.path.join(out, 'store-1024.png'), optimize=True)
    print(out)


if __name__ == '__main__':
    main()
