#!/usr/bin/env python3
"""商店封面图:用头显里真实的画面(store_vr.probe.js 拍的)当底 + 现有应用图标 + 名称合成。
五张同一个画面 —— 浑天仪从外面看(后台写明四种封面与头图要彼此相似一致,别一张一个样)。尺寸按 Meta 资产指南 / 开发者博客:
横版封面 2560×1440、方版 1440×1440、竖版 1008×1440、头图 10:3(这里出 3000×900);上传前以后台预览里的尺寸与安全区为准。

用法:python3 make_store_art.py <截图目录> <输出目录> [en]
截图目录里要有 <语言>/chart/04-shot.png、05-shot.png(见 store_assets.sh)。
加 en 时只出英文封面 / 头图(英文名),落在 <输出目录>/en/;图标不带文字,中英共用。
"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parents[1]
CFG = json.loads((ROOT / 'config' / 'quest_release.json').read_text(encoding='utf-8'))
ICON = ROOT / 'site' / 'icon-source.png'
BG = (11, 11, 11)   # 与应用图标同一个黑底
TEXT = (239, 228, 210)
TITLE_FONT = '/System/Library/Fonts/Supplemental/Songti.ttc'
# 标题文字;main() 里按语言改写。不放副标题:Meta VRC.Quest.Asset.2 要求封面只有清楚的标志,不带标语 / 多余文字
TEXTS = {
    'zh': CFG['appName'],
    'en': CFG['appNameEn'],
}
TITLE = TEXTS['zh']


def font(path, size, index=0):
    try:
        return ImageFont.truetype(path, size, index=index)
    except OSError:
        return ImageFont.load_default()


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


def emblem(size):
    """图标里的新月与圆点(透明底,四边裁到图案),宽 size。"""
    im = flat_icon(1024)
    a = im.convert('L').point(lambda v: max(0, min(255, (v - 14) * 2)))
    box = a.point(lambda v: 255 if v > 60 else 0).getbbox()
    out = im.convert('RGBA')
    out.putalpha(a)
    out = out.crop(box)
    return out.resize((size, round(size * out.height / out.width)), Image.LANCZOS)


def emblem_block(canvas, cx, cy, mark, title_px):
    """大图标 + 下面一行小字名称,整块以 (cx, cy) 为中心。封面必须带应用全名(资产指南;只有图标一栏可以不带字),
    所以名称留着、但不抢图标。"""
    d = ImageDraw.Draw(canvas)
    ic = emblem(mark)
    gap = int(title_px * 0.75)
    top = int(cy - (ic.height + gap + title_px) / 2)
    canvas.paste(ic, (int(cx - ic.width / 2), top), ic)
    d.text((cx, top + ic.height + gap + title_px / 2), TITLE, font=font(TITLE_FONT, title_px, 1), fill=TEXT, anchor='mm')


def shade(im, cx, cy, rx, ry, keep):
    """标志后面压暗一团(中心只留 keep 成亮度),边上看不出接缝。"""
    w, h = im.size
    m = Image.new('L', (w // 8, h // 8), 0)
    ImageDraw.Draw(m).ellipse(((cx - rx) * w / 8, (cy - ry) * h / 8, (cx + rx) * w / 8, (cy + ry) * h / 8), fill=255)
    m = m.filter(ImageFilter.GaussianBlur(min(w, h) / 8 * 0.16)).resize((w, h), Image.BICUBIC)
    dark = Image.blend(Image.new('RGB', (w, h), BG), im, keep)
    return Image.composite(dark, im, m)


def crop(path, w, h, cx=0.5, cy=0.5):
    """按 w:h 裁出以 (cx, cy) 为中心的最大一块,再缩放到位(不补边)。"""
    im = Image.open(path).convert('RGB')
    return ImageOps.fit(im, (w, h), Image.LANCZOS, centering=(cx, cy))


def main():
    global TITLE
    shots, out = Path(sys.argv[1]), Path(sys.argv[2])
    lang = sys.argv[3] if len(sys.argv) > 3 else 'zh'
    TITLE = TEXTS[lang]
    wide, banner = shots / lang / 'chart' / '04-shot.png', shots / lang / 'chart' / '05-shot.png'
    if lang != 'zh':
        out = out / lang
    out.mkdir(parents=True, exist_ok=True)

    # Meta 后台「安全区预览」:横版只有约中间 80% 宽 × 57% 高(x 10.4%–89.8%、y 21.4%–78.6%)不会被裁,标志收进这块里
    im = shade(crop(wide, 2560, 1440), 0.25, 0.5, 0.17, 0.30, 0.55)
    emblem_block(im, 2560 * 0.265, 1440 * 0.5, 430, 104)
    im.save(out / 'cover-landscape-2560x1440.png')

    # 头图:安全区约 x 18%–82%、y 13%–82%
    im = shade(crop(banner, 3000, 900, 0.5, 0.52), 0.32, 0.48, 0.12, 0.36, 0.55)
    emblem_block(im, 3000 * 0.325, 900 * 0.475, 320, 80)
    im.save(out / 'hero-3000x900.png')

    # 方版 / 竖版 / 通用底图以标志为主体(缩成小方块时认得出来),浑天仪从右边进来、不压在标志上
    for (w, h, mark, px, cy, cx, name) in ((1440, 1440, 560, 110, 0.46, 0.68, 'cover-square'), (1008, 1440, 480, 96, 0.44, 0.56, 'cover-portrait'), (2560, 1440, 350, 84, 0.5, 0.5, 'universal')):
        # 通用底图(后台 Universal basic asset):Meta 从这一张自动裁四种版式,共同留下的只有正中约 1008×768,再扣各自安全区约剩 720×530
        im = shade(crop(wide, w, h, cx, 0.5), 0.5, cy, 0.30 * 1440 / w, 0.34, 0.30)
        emblem_block(im, w / 2, h * cy, mark, px)
        im.save(out / f'{name}-{w}x{h}.png')

    if lang == 'zh':
        # 商店图标要求 24 位、实心、直角:把圆角图标里的亮色图案取出来,铺到整块深色方底上
        for size in (512, 1024):
            flat_icon(size).save(out / f'icon-{size}.png')
    print(json.dumps({'out': str(out), 'files': sorted(p.name for p in out.glob('*.png'))}, ensure_ascii=False))


if __name__ == '__main__':
    main()
