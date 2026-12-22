#!/usr/bin/env python3
"""把地面全景照片的天空裁掉:照片是黄昏拍的,天边那片日落不管几点都亮着;天色现在按太阳此刻的位置另画(见 app/quest/xr/skyShade.js)。
沿山脊线切:每一列找「上亮下暗」最明显的那一行,相邻列只许差几行(动态规划走一条最清楚的线,首尾相接)。
山脊上下留两三个像素过渡;山脊下面那一截里透出来的暖光也一并压掉。

用法:python3 cut_ground.py <主仓的 horizon-panorama.png> <输出 ground.webp> [对照图.png]
"""
import hashlib
import sys

import numpy as np
from PIL import Image, ImageFilter


# 照片接缝两边远处还有一道淡淡的高山,和天空只差一点点,自己认会认到前面那道深色的山上去:给它一条大概的走向(列 → 行),只在附近找
FAR = [(3400, 312), (3480, 296), (3560, 270), (3700, 257), (3780, 248), (3900, 249), (3990, 235), (4096, 231),
       (4196, 235), (4296, 250), (4406, 248), (4496, 257), (4696, 282), (4756, 292)]


def far_rows(w):
    xs = np.arange(w)
    a, b = [c for c, _ in FAR], [r for _, r in FAR]
    x = np.where(xs < 2048, xs + w, xs)
    g = np.interp(x, a, b)
    return np.where((x >= a[0]) & (x <= a[-1]), g, np.nan)


def ridge(lum, top, bottom, step=3):
    """lum[行, 列] → 每列山脊所在的行(小数)。"""
    k = 3
    up = np.stack([np.roll(lum, i + 1, axis=0) for i in range(k)]).mean(axis=0)
    dn = np.stack([np.roll(lum, -i, axis=0) for i in range(k)]).mean(axis=0)
    score = (up - dn) / (up + dn + 12)
    guide = far_rows(lum.shape[1])
    off = np.abs(np.arange(lum.shape[0])[:, None] - guide[None, :])
    score = np.where(np.isnan(off) | (off <= 7), score, -5)
    score = score[top:bottom]
    n, w = score.shape
    wide = np.concatenate([score, score], axis=1)        # 绕两圈,首尾自然接上
    best = np.zeros_like(wide)
    back = np.zeros(wide.shape, np.int32)
    best[:, 0] = wide[:, 0]
    rows = np.arange(n)
    for x in range(1, wide.shape[1]):
        cand = np.full((2 * step + 1, n), -1e9)
        for j, d in enumerate(range(-step, step + 1)):
            src = rows + d
            ok = (src >= 0) & (src < n)
            cand[j, ok] = best[src[ok], x - 1] - 0.004 * abs(d)
        pick = cand.argmax(axis=0)
        back[:, x] = pick - step
        best[:, x] = cand[pick, rows] + wide[:, x]
    y = int(best[:, -1].argmax())
    path = np.zeros(wide.shape[1], np.int32)
    for x in range(wide.shape[1] - 1, -1, -1):
        path[x] = y
        y += back[y, x]
    mid = path[w // 2: w // 2 + w]
    return np.roll(mid, w // 2) + top


def main():
    src = sys.argv[1]
    im = Image.open(src).convert('RGBA')
    a = np.asarray(im).astype(np.float64)
    lum = np.asarray(im.convert('RGB').filter(ImageFilter.GaussianBlur(1.2))).astype(np.float64) @ [0.3, 0.55, 0.15]
    line = ridge(lum, 215, 372).astype(np.float64)
    slope = np.interp(np.arange(3400, 3560), [c for c, _ in FAR], [r for _, r in FAR])
    line[3400:3560] = slope      # 露头处顺着大概的走向斜下来
    ker = np.ones(5) / 5
    line = np.convolve(np.concatenate([line[-2:], line, line[:2]]), ker, 'valid')
    h, w = lum.shape
    y = np.arange(h)[:, None]
    alpha = np.clip((y - line[None, :] - 0.5) / 3.0, 0, 1)
    out = a.copy()
    out[..., 3] = alpha * 255
    # 山脊往下一截透出来的天光:往下面几行的颜色上靠
    deep = np.clip(1 - (y - line[None, :]) / 9.0, 0, 1) * (alpha > 0)
    below = np.zeros_like(a[..., :3])
    for x in range(w):
        r = int(min(h - 1, line[x] + 12))
        below[:, x] = a[r:r + 6, x, :3].mean(axis=0)
    out[..., :3] = out[..., :3] * (1 - 0.8 * deep[..., None]) + below * (0.8 * deep[..., None])
    # 远山刚从近山后面露头的那一截,照片里已经和天空一个颜色:换成它后面那段远山的颜色
    dim = a[262:275, 3640:3700, :3].mean(axis=(0, 1))
    for x in range(3400, 3640):
        k = np.clip((3640 - x) / 60, 0, 1)
        bright = np.clip((lum[:, x] - 62) / 25, 0, 1) * (y[:, 0] >= line[x]) * (y[:, 0] < line[x] + 60) * k
        out[:, x, :3] = out[:, x, :3] * (1 - bright[:, None]) + dim * bright[:, None]
    # 裁掉的地方颜色照着山脊填(缩小取样时边上不泛亮)
    fill = alpha <= 0
    out[..., :3][fill] = below[fill]
    Image.fromarray(out.astype(np.uint8), 'RGBA').save(sys.argv[2], 'WEBP', quality=93, alpha_quality=100, method=6, exact=True)
    print('来源', hashlib.sha256(open(src, 'rb').read()).hexdigest()[:16], '山脊行', int(line.min()), int(line.max()))
    if len(sys.argv) > 3:
        out = np.roll(out, 700, axis=1)
        bg = np.zeros((h, w, 3)); bg[:] = (200, 40, 120)
        al = out[..., 3:] / 255
        Image.fromarray((out[..., :3] * al + bg * (1 - al)).astype(np.uint8)).crop((0, 200, 1600, 400)).resize((1600, 400)).save(sys.argv[3])


if __name__ == '__main__':
    main()
