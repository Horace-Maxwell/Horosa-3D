# -*- coding: utf-8 -*-
"""compare.py 的自检:放宽的每一条都要有反例证明它没放过真差异。
用法:python3 compare_selftest.py(全过退出 0)
"""
import base64
import struct

import compare

NAN = float('nan')


def b64(*v):
    return base64.b64encode(struct.pack('<%dd' % len(v), *v)).decode('ascii')


MOON = (0.002, -0.0015, 0.0005, 0.0003, 0.0004, 0.0002)      # 离地 0.0026 天文单位
FAR = (20.0, -25.0, 8.0, 0.001, 0.002, 0.0005)


def shifted(row, at, by):
    return tuple(v + (by if i == at else 0) for i, v in enumerate(row))


ROW = {'i': 0, 'arc': 7.3962, 'prom': 'C_Mercury', 'sig': 'N_North Node_0', 'cat': 'Z', 'date': '1999-10-28 22:14:02'}


LINE = [5.106426975625224, 'S_Moon_60', 'N_North Node_0', 'Z', '2600-05-15 07:03:54']
TWIN = [5.106426975625282, 'D_Moon_120', 'N_South Node_0', 'Z', '2600-05-15 07:03:54']
LATER = [5.142776287250748, 'D_Sun_90', 'N_Purple Clouds_0', 'Z', '2600-05-28 13:29:05']


def bad(a, b):
    acc = compare.Acc()
    compare.walk(a, b, '', acc)
    return bool(acc.violations), acc


CASES_MUST_PASS = [
    ('浮点末位', {'x': 1.0}, {'x': 1.0 + 3e-7}),
    ('角度回绕', {'az': 0.0}, {'az': 359.999999999}),
    ('时刻差 1 秒(跨分)', {'d': '2011-03-22 04:18:59'}, {'d': '2011-03-22 04:19:00'}),
    ('时刻差 1 秒(日期钟点分两格,跨日)', {'date': '2011-03-21', 'time': '23:59:59'}, {'date': '2011-03-22', 'time': '00:00:00'}),
    ('对冲平手', {'id': 'MC', 'asp': 120, 'orb': 1.5}, {'id': 'IC', 'asp': 60, 'orb': 1.5}),
    ('计时字段', {'timingMs': {'total': 1.0}}, {'timingMs': {'total': 99.0}}),
    ('并列换序', [dict(ROW, i=0), dict(ROW, i=1, prom='A_Mercury', sig='N_South Node_0')],
     [dict(ROW, i=0, prom='A_Mercury', sig='N_South Node_0'), dict(ROW, i=1)]),
    ('并列换序(排盘接口的表)', [LINE, TWIN, LATER], [[LINE[0] + 2e-13] + TWIN[1:], LINE, LATER]),
    ('零弧边界', [dict(ROW, i=0)], [dict(ROW, i=0, arc=8e-14, prom='N_South Node_180'), dict(ROW, i=1)]),
    ('星历块:末位噪声', {'pos': b64(*(MOON + FAR))}, {'pos': b64(*(shifted(MOON, 0, 2e-13) + shifted(FAR, 4, 2e-8)))}),
    ('星历块:缺数的位置一样', {'mag': b64(NAN, 1.5)}, {'mag': b64(NAN, 1.5 + 1e-9)}),
    ('星历块:恒星时余项', {'nodes': {'gst': b64(0.01, 0.02)}}, {'nodes': {'gst': b64(0.01 + 1e-8, 0.02)}}),
    ('月亮近地的时刻(极值)', {'kind': 'moonDistance', 'jd': 2461000.0}, {'kind': 'moonDistance', 'jd': 2461000.00008}),
]

CASES_MUST_FAIL = [
    ('数值越线', {'x': 1.0}, {'x': 1.0 + 2e-5}),
    ('角度差 1°', {'az': 0.0}, {'az': 359.0}),
    ('时刻差 2 秒', {'d': '2011-03-22 04:18:59'}, {'d': '2011-03-22 04:19:01'}),
    ('分两格的时刻差 2 秒', {'date': '2011-03-22', 'time': '04:18:59'}, {'date': '2011-03-22', 'time': '04:19:01'}),
    ('分两格、只差日期', {'date': '2011-03-22', 'time': '04:18:59'}, {'date': '2011-03-23', 'time': '04:18:59'}),
    ('时刻跨年号', {'d': '2011-03-22 04:18:59'}, {'d': '2012-03-22 04:18:59'}),
    ('非对冲换点', {'id': 'MC', 'asp': 120}, {'id': 'Asc', 'asp': 60}),
    ('对冲但相位不补', {'id': 'MC', 'asp': 120}, {'id': 'IC', 'asp': 120}),
    ('对冲平手但容许度不同', {'id': 'MC', 'asp': 120, 'orb': 1.5}, {'id': 'IC', 'asp': 60, 'orb': 1.6}),
    ('缺键', {'a': 1, 'b': 2}, {'a': 1}),
    ('文本', {'t': '子'}, {'t': '丑'}),
    ('布尔', {'f': True}, {'f': False}),
    ('数组长度(非零弧行)', [dict(ROW)], [dict(ROW), dict(ROW, arc=3.0)]),
    ('换序但内容也变', [dict(ROW, i=0), dict(ROW, i=1, prom='A_Mercury')],
     [dict(ROW, i=0, prom='A_Venus'), dict(ROW, i=1)]),
    ('远距离换序(超窗口)', [dict(ROW, arc=float(k), prom='P%d' % k) for k in range(12)],
     [dict(ROW, arc=float(k), prom='P%d' % k) for k in [11] + list(range(1, 11)) + [0]]),
    ('排盘接口的表:弧不同的两行换了位置', [LINE, LATER], [LATER, LINE]),
    ('排盘接口的表:并列的两行里有一行内容也变', [LINE, TWIN], [TWIN, LINE[:2] + ['N_Mars_0'] + LINE[3:]]),
    ('排盘接口的表:并列的两行都成了同一行', [LINE, TWIN], [LINE, LINE]),
    ('不是表的数组换了先后', [['a', 'b', 'c'], ['d', 'e', 'f']], [['d', 'e', 'f'], ['a', 'b', 'c']]),
    ('星历块:月亮差 1e-10 天文单位(按绝对值看很小,按月亮的距离算就大了)', {'pos': b64(*MOON)}, {'pos': b64(*shifted(MOON, 0, 1e-10))}),
    ('星历块:速度', {'pos': b64(*FAR)}, {'pos': b64(*shifted(FAR, 3, 2e-6))}),
    ('星历块:少一个取样', {'pos': b64(*(MOON + MOON))}, {'pos': b64(*MOON)}),
    ('星历块:两颗星对调', {'pos': b64(*(MOON + FAR))}, {'pos': b64(*(FAR + MOON))}),
    ('星历块:一边缺数', {'mag': b64(NAN, 1.5)}, {'mag': b64(2.0, 1.5)}),
    ('星历块:变成无穷大', {'mag': b64(1.0)}, {'mag': b64(float('inf'))}),
    ('星历块:旋转矩阵', {'rot': b64(1.0, 0.0)}, {'rot': b64(1.0, 1e-9)}),
    ('星历块:时差', {'dt': b64(69.2)}, {'dt': b64(69.2001)}),
    ('星历块之外的 base64 照文字比', {'name': b64(1.0)}, {'name': b64(1.0 + 1e-15)}),
    ('不是数的文字不当星历块', {'pos': '天顶'}, {'pos': '天底'}),
    ('极值时刻差太多', {'kind': 'moonDistance', 'jd': 2461000.0}, {'kind': 'moonDistance', 'jd': 2461000.0003}),
    ('别的天象不跟着放宽', {'kind': 'season', 'jd': 2461000.0}, {'kind': 'season', 'jd': 2461000.00008}),
]


def main():
    fails = []
    for name, a, b in CASES_MUST_PASS:
        hit, acc = bad(a, b)
        if hit:
            fails.append('应判等价却判红:%s %s' % (name, acc.violations[:2]))
    for name, a, b in CASES_MUST_FAIL:
        hit, _ = bad(a, b)
        if not hit:
            fails.append('应判红却放过:%s' % name)
    for f in fails:
        print(f)
    print('compare 自检:%d 条放宽 / %d 条反例,%s' % (len(CASES_MUST_PASS), len(CASES_MUST_FAIL), '失败' if fails else '全过'))
    return 1 if fails else 0


if __name__ == '__main__':
    raise SystemExit(main())
