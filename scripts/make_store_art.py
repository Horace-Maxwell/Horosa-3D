#!/usr/bin/env python3
"""商店封面图:用应用里真实渲染的 3D 星盘(商店截图里的画布区)+ 现有应用图标 + 名称合成。
尺寸按 Meta 资产指南 / 开发者博客:横版封面 2560×1440、方版 1440×1440、头图 10:3(这里出 3000×900);
上传前以后台预览里的尺寸与安全区为准。封面上下各 20% 不放文字。

用法:python3 make_store_art.py <商店截图目录> <输出目录>
"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
CFG = json.loads((ROOT / 'config' / 'quest_release.json').read_text(encoding='utf-8'))
ICON = ROOT / 'site' / 'icon-source.png'
BG = (15, 14, 12)
GOLD = (231, 189, 117)
TEXT = (239, 228, 210)
SOFT = (176, 165, 146)
TITLE_FONT = '/System/Library/Fonts/Supplemental/Songti.ttc'
BODY_FONT = '/System/Library/Fonts/Hiragino Sans GB.ttc'

# 商店截图 02-chart3d.png(1280×720 视口 ×2)里 3D 画布的位置:左 22、上 150、右 888、下 697(视口像素)
CANVAS_BOX = (22 * 2, 150 * 2, 888 * 2, 697 * 2)


def font(path, size, index=0):
    try:
        return ImageFont.truetype(path, size, index=index)
    except OSError:
        return ImageFont.load_default()


def sphere(shots):
    im = Image.open(shots / '02-chart3d.png').convert('RGB').crop(CANVAS_BOX)
    # 画布是纯黑底:按亮度做透明度,球体贴到深色底上不留方框
    mask = im.convert('L').point(lambda v: min(255, v * 3))
    out = Image.new('RGBA', im.size)
    out.paste(im, (0, 0), mask)
    return out


def icon(size):
    im = Image.open(ICON).convert('RGBA')
    bbox = im.getchannel('A').getbbox()
    return im.crop(bbox).resize((size, size), Image.LANCZOS)


def flat_icon(size):
    src = icon(size * 2)
    lum = src.convert('L')
    # 只留亮色图案(月牙与圆点);圆角外框的暗色斜面与透明角都不要
    mask = Image.composite(lum.point(lambda v: max(0, min(255, (v - 120) * 4))), Image.new('L', src.size, 0), src.getchannel('A'))
    # 外框斜面的高光细线也会过阈值:离边 11% 以内一律不取(图案本身在 15%–85% 之间)
    edge = int(src.width * 0.11)
    keep = Image.new('L', src.size, 0)
    ImageDraw.Draw(keep).rectangle((edge, edge, src.width - edge, src.height - edge), fill=255)
    mask = Image.composite(mask, keep, keep)
    out = Image.new('RGB', src.size, BG)
    out.paste(src.convert('RGB'), (0, 0), mask)
    return out.resize((size, size), Image.LANCZOS)


def base(w, h):
    im = Image.new('RGB', (w, h), BG)
    glow = Image.new('L', (w, h), 0)
    d = ImageDraw.Draw(glow)
    r = int(min(w, h) * 0.55)
    d.ellipse((w * 0.66 - r, h * 0.5 - r, w * 0.66 + r, h * 0.5 + r), fill=38)
    glow = glow.filter(ImageFilter.GaussianBlur(r * 0.35))
    tint = Image.new('RGB', (w, h), GOLD)
    return Image.composite(tint, im, glow)


def place_sphere(canvas, sph, cx, cy, height, opacity=1.0):
    s = sph.resize((int(sph.width * height / sph.height), height), Image.LANCZOS)
    if opacity < 1:
        s.putalpha(s.getchannel('A').point(lambda v: int(v * opacity)))
    canvas.paste(s, (int(cx - s.width / 2), int(cy - s.height / 2)), s)


def title_block(canvas, x, cy, scale, align='left'):
    d = ImageDraw.Draw(canvas)
    ic = icon(int(150 * scale))
    tf = font(TITLE_FONT, int(150 * scale), 1)
    sf = font(BODY_FONT, int(46 * scale))
    title = CFG['appName']
    sub = '天文馆 · 3D 星盘 · 主限法天球'
    tw = d.textlength(title, font=tf)
    gap = int(40 * scale)
    block_w = ic.width + gap + tw
    left = x - block_w / 2 if align == 'center' else x
    top = cy - ic.height / 2 - int(30 * scale)
    canvas.paste(ic, (int(left), int(top)), ic)
    d.text((left + ic.width + gap, top + ic.height / 2), title, font=tf, fill=TEXT, anchor='lm')
    sw = d.textlength(sub, font=sf)
    sx = left if align == 'left' else x - sw / 2
    d.text((sx, top + ic.height + int(56 * scale)), sub, font=sf, fill=GOLD, anchor='lm')


def main():
    shots, out = Path(sys.argv[1]), Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    sph = sphere(shots)

    w, h = 2560, 1440
    im = base(w, h)
    place_sphere(im, sph, w * 0.68, h * 0.5, int(h * 0.92))
    title_block(im, int(w * 0.07), h * 0.5, 1.25)
    im.save(out / 'cover-landscape-2560x1440.png')

    w, h = 1440, 1440
    im = base(w, h)
    # 方版标题只能落在中间带,与球体必然重叠:球体压暗、标题底下垫一条近不透明的底色带,字不与盘面标注打架
    place_sphere(im, sph, w * 0.5, h * 0.5, int(h * 0.8), opacity=0.55)
    shade = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    ImageDraw.Draw(shade).rectangle((0, h * 0.37, w, h * 0.65), fill=BG + (235,))
    im = Image.alpha_composite(im.convert('RGBA'), shade.filter(ImageFilter.GaussianBlur(28))).convert('RGB')
    title_block(im, w / 2, h * 0.5, 1.0, align='center')
    im.save(out / 'cover-square-1440x1440.png')

    w, h = 3000, 900
    im = base(w, h)
    place_sphere(im, sph, w * 0.72, h * 0.5, int(h * 1.05))
    title_block(im, int(w * 0.1), h * 0.5, 1.1)
    im.save(out / 'hero-3000x900.png')

    # 竖版封面 1008×1440(Meta 资产指南):球体在上、标题落在中下的安全带里
    w, h = 1008, 1440
    im = base(w, h)
    place_sphere(im, sph, w * 0.5, h * 0.4, int(w * 0.72))
    shade = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    ImageDraw.Draw(shade).rectangle((0, h * 0.58, w, h * 0.76), fill=BG + (235,))
    im = Image.alpha_composite(im.convert('RGBA'), shade.filter(ImageFilter.GaussianBlur(24))).convert('RGB')
    title_block(im, w / 2, h * 0.66, 0.7, align='center')
    im.save(out / 'cover-portrait-1008x1440.png')

    # 商店图标要求 24 位、实心、直角:把圆角图标里的亮色图案取出来,铺到整块深色方底上
    for size in (512, 1024):
        flat_icon(size).save(out / f'icon-{size}.png')
    # 商店截图:场景版(store_scene_shots.mjs 出在 <输出>/scene/),统一 2560×1440、24 位;不是 16:9 的等比缩放后补黑边
    scene, shots_out = out / 'scene', out / 'screenshots'
    if scene.is_dir():
        shots_out.mkdir(exist_ok=True)
        for p in sorted(scene.glob('0*.png')):
            im = Image.open(p).convert('RGB')
            k = min(2560 / im.width, 1440 / im.height)
            im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
            canvas = Image.new('RGB', (2560, 1440), (0, 0, 0))
            canvas.paste(im, ((2560 - im.width) // 2, (1440 - im.height) // 2))
            canvas.save(shots_out / p.name)
    print(json.dumps({'out': str(out), 'files': sorted(p.name for p in out.glob('*.png'))}, ensure_ascii=False))


if __name__ == '__main__':
    main()
