#!/usr/bin/env python3
"""商店封面图:用应用里真实渲染的 3D 星盘(商店截图里的画布区)+ 现有应用图标 + 名称合成。
尺寸按 Meta 资产指南 / 开发者博客:横版封面 2560×1440、方版 1440×1440、头图 10:3(这里出 3000×900);
上传前以后台预览里的尺寸与安全区为准。封面上下各 20% 不放文字。

用法:python3 make_store_art.py <商店截图目录> <输出目录> [en]
加 en 时只出英文封面 / 头图(英文名 + 英文副标题),落在 <输出目录>/en/;图标与截图不带文字,中英共用。
"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parents[1]
CFG = json.loads((ROOT / 'config' / 'quest_release.json').read_text(encoding='utf-8'))
ICON = ROOT / 'site' / 'icon-source.png'
BG = (15, 14, 12)
GOLD = (231, 189, 117)
TEXT = (239, 228, 210)
SOFT = (176, 165, 146)
TITLE_FONT = '/System/Library/Fonts/Supplemental/Songti.ttc'
BODY_FONT = '/System/Library/Fonts/Hiragino Sans GB.ttc'
# 标题 / 副标题文字;main() 里按语言改写。
# 副标题留空:Meta VRC.Quest.Asset.2 要求封面只有清楚的标志,不带标语 / 多余文字
TEXTS = {
    'zh': (CFG['appName'], ''),
    'en': (CFG['appNameEn'], ''),
}
TITLE, SUB = TEXTS['zh']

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


def base(w, h, gx=0.66):
    im = Image.new('RGB', (w, h), BG)
    glow = Image.new('L', (w, h), 0)
    d = ImageDraw.Draw(glow)
    r = int(min(w, h) * 0.55)
    d.ellipse((w * gx - r, h * 0.5 - r, w * gx + r, h * 0.5 + r), fill=38)
    glow = glow.filter(ImageFilter.GaussianBlur(r * 0.35))
    tint = Image.new('RGB', (w, h), GOLD)
    return Image.composite(tint, im, glow)


def place_sphere(canvas, sph, cx, cy, height, opacity=1.0):
    s = sph.resize((int(sph.width * height / sph.height), height), Image.LANCZOS)
    if opacity < 1:
        s.putalpha(s.getchannel('A').point(lambda v: int(v * opacity)))
    canvas.paste(s, (int(cx - s.width / 2), int(cy - s.height / 2)), s)


def title_block(canvas, x, cy, scale, align='left', max_w=None):
    d = ImageDraw.Draw(canvas)
    # 英文名与副标题比中文长:整块超出 max_w(不压到球体 / 不出画)时按比例缩小,中文版不受影响
    if max_w:
        tw0 = d.textlength(TITLE, font=font(TITLE_FONT, int(150 * scale), 1))
        sw0 = d.textlength(SUB, font=font(BODY_FONT, int(46 * scale)))
        widest = max(int(150 * scale) + int(40 * scale) + tw0, sw0)
        if widest > max_w:
            scale *= max_w / widest
    ic = icon(int(150 * scale))
    tf = font(TITLE_FONT, int(150 * scale), 1)
    sf = font(BODY_FONT, int(46 * scale))
    title = TITLE
    sub = SUB
    tw = d.textlength(title, font=tf)
    gap = int(40 * scale)
    block_w = ic.width + gap + tw
    left = x - block_w / 2 if align == 'center' else x
    top = cy - ic.height / 2 - (int(30 * scale) if sub else 0)
    canvas.paste(ic, (int(left), int(top)), ic)
    d.text((left + ic.width + gap, top + ic.height / 2), title, font=tf, fill=TEXT, anchor='lm')
    if not sub:
        return
    sw = d.textlength(sub, font=sf)
    sx = left if align == 'left' else x - sw / 2
    d.text((sx, top + ic.height + int(56 * scale)), sub, font=sf, fill=GOLD, anchor='lm')


def main():
    global TITLE, SUB
    shots, out = Path(sys.argv[1]), Path(sys.argv[2])
    lang = sys.argv[3] if len(sys.argv) > 3 else 'zh'
    TITLE, SUB = TEXTS[lang]
    if lang != 'zh':
        out = out / lang
    out.mkdir(parents=True, exist_ok=True)
    sph = sphere(shots)

    w, h = 2560, 1440
    im = base(w, h)
    # Meta 后台「安全区预览」:横版只有约中间 80% 宽 × 57% 高(x 10.4%–89.8%、y 21.4%–78.6%)不会被裁,
    # 标题块与球体都收进这块里
    place_sphere(im, sph, w * 0.68, h * 0.5, int(h * 0.8))
    title_block(im, int(w * 0.13), h * 0.5, 1.25, max_w=w * 0.33)
    im.save(out / 'cover-landscape-2560x1440.png')

    w, h = 1440, 1440
    im = base(w, h)
    # 方版标题只能落在中间带,与球体必然重叠:球体压暗、标题底下垫一条近不透明的底色带,字不与盘面标注打架
    place_sphere(im, sph, w * 0.5, h * 0.5, int(h * 0.8), opacity=0.55)
    shade = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    ImageDraw.Draw(shade).rectangle((0, h * 0.37, w, h * 0.65), fill=BG + (235,))
    im = Image.alpha_composite(im.convert('RGBA'), shade.filter(ImageFilter.GaussianBlur(28))).convert('RGB')
    title_block(im, w / 2, h * 0.5, 1.0, align='center', max_w=w * 0.64)
    im.save(out / 'cover-square-1440x1440.png')

    w, h = 3000, 900
    im = base(w, h)
    # 安全区预览:头图约 x 18%–82%、y 13%–82%,标题块与球体都收进去
    place_sphere(im, sph, w * 0.66, h * 0.47, int(h * 0.72))
    title_block(im, int(w * 0.2), h * 0.47, 1.1, max_w=w * 0.33)
    im.save(out / 'hero-3000x900.png')

    # 竖版封面 1008×1440(Meta 资产指南):球体在上、标题落在中下的安全带里
    w, h = 1008, 1440
    im = base(w, h)
    place_sphere(im, sph, w * 0.5, h * 0.4, int(w * 0.72))
    shade = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    ImageDraw.Draw(shade).rectangle((0, h * 0.58, w, h * 0.76), fill=BG + (235,))
    im = Image.alpha_composite(im.convert('RGBA'), shade.filter(ImageFilter.GaussianBlur(24))).convert('RGB')
    # 安全区预览:竖版约 x 14%–86%、y 10%–77%;方版按同样的左右留白算
    title_block(im, w / 2, h * 0.66, 0.7, align='center', max_w=w * 0.64)
    im.save(out / 'cover-portrait-1008x1440.png')

    # 通用底图(后台 Universal basic asset):Meta 从这一张自动裁横版 / 方版 / 竖版 / 头图。
    # 四种裁法都居中,共同留下的只有正中约 1008×768,再扣各自安全区约剩 720×530:标题块缩进这块,球体压暗垫在后面
    w, h = 2560, 1440
    im = base(w, h, gx=0.5)
    place_sphere(im, sph, w * 0.5, h * 0.5, int(h * 0.82), opacity=0.5)
    shade = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    ImageDraw.Draw(shade).rectangle((0, h * 0.41, w, h * 0.6), fill=BG + (235,))
    im = Image.alpha_composite(im.convert('RGBA'), shade.filter(ImageFilter.GaussianBlur(28))).convert('RGB')
    title_block(im, w / 2, h * 0.5, 1.3, align='center', max_w=600)
    im.save(out / 'universal-2560x1440.png')

    if lang != 'zh':
        print(json.dumps({'out': str(out), 'files': sorted(p.name for p in out.glob('*.png'))}, ensure_ascii=False))
        return
    # 商店图标要求 24 位、实心、直角:把圆角图标里的亮色图案取出来,铺到整块深色方底上
    for size in (512, 1024):
        flat_icon(size).save(out / f'icon-{size}.png')
    # 商店截图:场景版(store_scene_shots.mjs 出在 <输出>/scene/),统一 2560×1440、24 位。
    # 不是 16:9 的等比缩放到铺满再居中裁切,不补黑边:Meta 自动预检(VRC.Quest.Asset.5)把四边黑边判为不合格
    scene, shots_out = out / 'scene', out / 'screenshots'
    if scene.is_dir():
        shots_out.mkdir(exist_ok=True)
        for p in sorted(scene.glob('0*.png')):
            im = Image.open(p).convert('RGB')
            ImageOps.fit(im, (2560, 1440), Image.LANCZOS).save(shots_out / p.name)
    print(json.dumps({'out': str(out), 'files': sorted(p.name for p in out.glob('*.png'))}, ensure_ascii=False))


if __name__ == '__main__':
    main()
