# -*- coding: utf-8 -*-
"""头显内计算引擎入口:接口路径 → 桌面版计算服务端点处理函数(原样调用,不复制任何计算代码)。

运行环境:浏览器 Web Worker 里的 Pyodide。sys.path 最前是 cherrypy 替身(本目录),
其后是桌面版 astropy 与 flatlib 源码(打进 horosa.pack.gz,解到 /horosa)。

前端在交给本模块之前已按桌面版服务层口径整理过入参(quest/engine/javaWire.js),
这里与桌面版计算服务收到的请求体相同。
"""
import json
import time

import cherrypy  # 替身

# 接口路径 → (模块, 类, 方法)。路径与桌面版计算服务的挂载点一致。
_SPEC = {
    '/': ('websrv.webchartsrv', 'WebChartSrv', 'index'),
    '/planetarium/state': ('websrv.webplanetariumsrv', 'PlanetariumSrv', 'state'),
    '/chart3d/state': ('websrv.webchart3dsrv', 'Chart3DSrv', 'state'),
    '/predict/pd3d': ('websrv.webpredictsrv', 'PredictSrv', 'pd3d'),
    '/sky/events': ('sky_events', 'SkyEventsSrv', 'index'),   # 这三条是头显版自己的(桌面版没有)
    '/sky/eclipse': ('sky_events', 'SkyEventsSrv', 'eclipse'),
    '/sky/path': ('sky_events', 'SkyEventsSrv', 'path'),
}

# 纯数据、与时刻地点无关、头一次用到才读的表:做内存快照时先读好(亮星星表八千多颗,头显上要三四百毫秒)
_TABLES = (
    ('websrv.webplanetariumsrv', '_base_star_catalog'),
)

_HANDLERS = {}
_IMPORT_MS = {}


def _fast_json():
    """响应编码走桌面版自己的快径。它平时由排盘主服务模块装上;这里先被叫到的往往是天文馆,不先装就慢四倍。"""
    import jsonpickle
    from websrv.fastjson import install_global
    install_global(jsonpickle)


_fast_json()


def paths():
    return sorted(_SPEC.keys())


def _handler(path):
    h = _HANDLERS.get(path)
    if h is None:
        if path not in _SPEC:
            raise KeyError('unknown path: %s' % path)
        mod_name, cls_name, meth = _SPEC[path]
        t0 = time.perf_counter()
        mod = __import__(mod_name, fromlist=[cls_name])
        h = getattr(getattr(mod, cls_name)(), meth)
        _IMPORT_MS[path] = round((time.perf_counter() - t0) * 1000)
        _HANDLERS[path] = h
    return h


def warm(path):
    """预先 import 某条路径的处理模块(不计算)。返回耗时毫秒。"""
    _handler(path)
    return _IMPORT_MS.get(path, 0)


def load_tables():
    """把上面那些表读进来(各自模块里有缓存,读过就不再读)。返回各表条数。"""
    return [len(getattr(__import__(m, fromlist=[f]), f)()) for m, f in _TABLES]


def export_stars():
    """亮星星表(与时刻地点无关,坐标固定在 J2000)按列导出:构建时存成 stars.json,前端直接读,
    天文馆每次取天象就不必把八千多颗星再传一遍(见 app/quest/engine/starCatalog.js)。"""
    srv = __import__('websrv.webplanetariumsrv', fromlist=['PlanetariumSrv'])
    rows = srv._base_star_catalog()
    fields = list(rows[0])
    if any(list(r) != fields for r in rows):
        raise RuntimeError('star catalogue rows differ in shape')
    return json.dumps({
        'fields': fields,
        'columns': [[r[f] for r in rows] for f in fields],
        'counts': {
            'catalogCount': len(rows),
            'bsc5CatalogCount': len(srv._read_bsc5_catalog()),
            'swissFixedStarCount': len(srv._read_star_catalog()),
        },
    }, ensure_ascii=False, separators=(',', ':'))


def call(path, body_json):
    """path = 计算服务接口路径;body_json = 请求体 JSON 文本。返回响应 JSON 文本。"""
    handler = _handler(path)
    cherrypy.request.json = json.loads(body_json) if body_json else {}
    cherrypy.request.method = 'POST'
    cherrypy.response.headers = {}
    out = handler()
    if isinstance(out, bytes):
        out = out.decode('utf-8')
    return out
