# -*- coding: utf-8 -*-
"""头显内计算引擎入口:接口路径 → 桌面版计算服务端点处理函数(原样调用,不复制任何计算代码)。

运行环境:浏览器 Web Worker 里的 Pyodide。sys.path 最前是 cherrypy 替身(本目录),
其后是桌面版 astropy 与 flatlib 源码(打包进 horosa.zip 解到 /horosa)。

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
}

_HANDLERS = {}
_IMPORT_MS = {}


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
