# -*- coding: utf-8 -*-
"""逐例调用引擎入口 horosa_engine.call,记录输出与耗时(原生与 Pyodide 共用本脚本)。

用法:python3 run_cases.py <cases.json> <out.ndjson> <标签>
原生运行时 sys.path 须含 engine/py、astropy、flatlib-ctrad2,且当前目录为 astropy。
"""
import json
import sys
import time


def main(cases_path, out_path, label):
    t0 = time.perf_counter()
    import horosa_engine
    import_ms = (time.perf_counter() - t0) * 1000
    cases = json.load(open(cases_path, encoding='utf-8'))
    with open(out_path, 'w', encoding='utf-8') as fh:
        fh.write(json.dumps({'label': label, 'import_ms': import_ms}) + '\n')
        for c in cases:
            t = time.perf_counter()
            err = None
            try:
                out = horosa_engine.call(c['path'], json.dumps(c['body']))
            except Exception as e:  # 引擎层异常照样记下(对拍要求两边同样失败)
                out = None
                err = '%s: %s' % (type(e).__name__, e)
            fh.write(json.dumps({'id': c['id'], 'path': c['path'], 'ms': (time.perf_counter() - t) * 1000,
                                 'err': err, 'out': out}, ensure_ascii=False) + '\n')


if __name__ == '__main__':
    main(*sys.argv[1:4])
