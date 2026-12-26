# -*- coding: utf-8 -*-
"""只要宫头的近路(engine/py/house_cusps.py)与桌面版整份天象里的宫头逐位相同;参数不对时报同一个错。
原生与引擎包里各跑一遍(run_wasm.mjs 的第五个参数)。全过退出 0。
"""
import contextlib
import io
import json
import sys

import cases
import horosa_engine


def both(body):
    return [json.loads(horosa_engine.call('/planetarium/' + p, json.dumps(body))) for p in ('state', 'cusps')]


def main():
    fails, n = [], 0
    for lat in (66, 89.9):
        for hsys in list(range(cases.HOUSE_SYSTEMS)) * 4 + [99, '3', None]:      # 末三种:没有的编号、写成文字、没给
            body = cases.cusp_body(hsys, lat)
            full, quick = both(body)
            if 'err' in full or 'err' in quick:
                fails.append('算不出 %r:%r / %r' % (body, full.get('err'), quick.get('err')))
                continue
            a, b = ([(h['id'], h['lon']) for h in x['overlays']['houses']] for x in (full, quick))
            n += 1
            if len(a) != 12 or a != b:
                fails.append('宫头不同 %r:%r / %r' % (body, a, b))
    for broken in ({'date': 'x'}, dict(cases.cusp_body(1), time=''), {}):
        with contextlib.redirect_stderr(io.StringIO()):                          # 桌面版会把回溯打出来
            full, quick = both(broken)
        if 'err' not in full or full != quick:
            fails.append('参数不对时的报错不同:%r / %r' % (list(full)[:3], quick))
    for f in fails[:10]:
        print(f)
    print('宫头近路自检:%d 例,%s' % (n, '失败 %d 处' % len(fails) if fails else '全过'))
    return 1 if fails else 0


if __name__ == '__main__':
    sys.exit(main())
