# -*- coding: utf-8 -*-
"""商店文案的长度与截图(正好那五张、尺寸、色深),不合 exit 1(Meta 文档 publish-app-metadata / asset-guidelines,2026-12)。
用法:python3 scripts/check_listing.py [截图目录 …,缺省 build/store/upload 下的 zh 与 en]"""
import pathlib
import re
import struct
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
LIMITS = {'name': 40, 'short': 500, 'long': 1500}
SIZE = (2560, 1440)
# 后台正好要五张:交上去的名字(排序就是先后)、各是 build/store/vr/<语言>/ 里的哪一张。store_assets.sh 照这张表出图;
# 换了画面就换名字 —— 文件夹里留着上一版的图时,张数、尺寸都对,只有名字看得出来
SHOTS = (
    ('01-milky-way', 'sky/01-shot.png'),
    ('02-armillary-sphere', 'chart/03-shot.png'),
    ('03-constellations', 'sky/02-shot.png'),
    ('04-solar-system', 'sky/04-shot.png'),
    ('05-step-into-the-stars', 'sky/05-shot.png'),
)


def sections(text):
    parts = re.split(r'^## (.+)$', text, flags=re.M)
    return dict(zip(parts[1::2], (p.strip() for p in parts[2::2])))


def two(text):
    return [re.sub(r'^- (中文|English)[::]\s*', '', x).strip() for x in text.splitlines() if x.startswith('- ')]


def main():
    sec = sections((ROOT / 'store/listing.md').read_text(encoding='utf-8'))
    rows = [('name', v) for v in two(sec['名称'])] + [('short', v) for v in two(sec['一句话简介'])]
    rows += [('long', sec['详细描述(中文)']), ('long', sec['Description (English)'])]
    bad = 0
    for kind, v in rows:
        ok = 0 < len(v) <= LIMITS[kind]
        bad += not ok
        print('✓' if ok else '✗', kind, len(v), '/', LIMITS[kind], v[:24].replace('\n', ' '))
    folders = [pathlib.Path(x) for x in sys.argv[1:]] or [ROOT / 'build/store/upload' / x for x in ('zh', 'en')]
    for folder in folders:
        print(folder.name)
        if not folder.is_dir():
            bad += bool(sys.argv[1:])                            # 点了名却没有 = 写错了;没点名 = 还没拍
            print('✗' if sys.argv[1:] else '·', '没有截图:bash scripts/store_assets.sh')
            continue
        shots = sorted(folder.glob('*.png'))
        want, have = {n for n, _ in SHOTS}, {f.stem for f in shots}
        if want != have:
            bad += 1
            print('✗ 截图不是现在这五张:少 %s;多 %s。重新出图:bash scripts/store_assets.sh' % tuple('、'.join(sorted(x)) or '无' for x in (want - have, have - want)))
        for f in shots:
            head = f.read_bytes()[:26]
            size, depth, kind = struct.unpack('>II', head[16:24]), head[24], head[25]
            ok = size == SIZE and depth == 8 and kind == 2      # 2 = 不带透明的 24 位
            bad += not ok
            print('✓' if ok else '✗', f.name, size, depth * 3 if kind == 2 else f'颜色类型 {kind}')
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main())
