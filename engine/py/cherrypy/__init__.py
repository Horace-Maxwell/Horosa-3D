# -*- coding: utf-8 -*-
"""最小 cherrypy 替身:让 websrv 的端点类在没有 HTTP 服务器的环境里(头显内 Pyodide)
原样被 import、被直接调用。

只提供端点代码实际用到的几样:装饰器一律原样返回函数,request.json 由调用方注入,
response.headers 是普通 dict。任何未列出的属性都退化成「原样返回的装饰器工厂」,
保证 import 不炸;真被调用到的业务路径不依赖它们。
"""
import types


def _identity_decorator(*args, **kwargs):
    if len(args) == 1 and callable(args[0]) and not kwargs:
        return args[0]

    def deco(fn):
        return fn
    return deco


def expose(*args, **kwargs):
    # 与真 cherrypy 一致:被 expose 的函数带 exposed=True(端点测试会查这个标记)
    def mark(fn):
        fn.exposed = True
        return fn
    if len(args) == 1 and callable(args[0]) and not kwargs:
        return mark(args[0])
    return mark
config = _identity_decorator


class _Tools(object):
    def __getattr__(self, name):
        return _AnyTool()


class _AnyTool(object):
    def __call__(self, *args, **kwargs):
        return _identity_decorator(*args, **kwargs)

    def __getattr__(self, name):
        return _AnyTool()


tools = _Tools()

request = types.SimpleNamespace(json=None, method='POST', headers={}, params={})
response = types.SimpleNamespace(headers={}, status=200)


class HTTPError(Exception):
    def __init__(self, status=500, message=None):
        Exception.__init__(self, status, message)
        self.status = status


class Tool(object):
    def __init__(self, *args, **kwargs):
        pass


def __getattr__(name):
    return _AnyTool()
