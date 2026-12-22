# -*- coding: utf-8 -*-
"""compare.py 的自检:放宽的每一条都要有反例证明它没放过真差异。
用法:python3 compare_selftest.py(全过退出 0)
"""
import compare

ROW = {'i': 0, 'arc': 7.3962, 'prom': 'C_Mercury', 'sig': 'N_North Node_0', 'cat': 'Z', 'date': '1999-10-28 22:14:02'}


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
    ('零弧边界', [dict(ROW, i=0)], [dict(ROW, i=0, arc=8e-14, prom='N_South Node_180'), dict(ROW, i=1)]),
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
