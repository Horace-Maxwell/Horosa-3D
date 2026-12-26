# -*- coding: utf-8 -*-
"""本机预览 / 头显实测用的静态服务:只绑 127.0.0.1(头显经 adb reverse 访问 localhost,属安全上下文,
离线缓存才生效)。不加缓存头以外的任何东西,行为与正式托管一致。

用法:python3 serve_site.py <站点目录> [端口,缺省 8813]
头显:adb reverse tcp:8813 tcp:8813 之后在头显浏览器打开 http://localhost:8813/
"""
import http.server
import sys
from functools import partial

SITE = sys.argv[1]
PORT = int(sys.argv[2]) if len(sys.argv) > 2 else 8813


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = dict(http.server.SimpleHTTPRequestHandler.extensions_map,
                          **{'.wasm': 'application/wasm', '.mjs': 'text/javascript', '.js': 'text/javascript',
                             '.whl': 'application/zip', '.zip': 'application/zip',
                             '.webmanifest': 'application/manifest+json'})

    def send_head(self):
        # 换接到一份更早的站点时(scripts/quest_boot.mjs 的 via),按改动时间比会答「没变」,浏览器就换不到那一版:这一个文件总给全文
        if self.path.split('?')[0].endswith('/sw.js'):
            del self.headers['If-Modified-Since']
        return super().send_head()

    def end_headers(self):
        # 离线缓存脚本本身每次都要能取到最新的(浏览器据此发现新版本)
        if self.path.split('?')[0].endswith('/sw.js'):
            self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def log_message(self, fmt, *args):
        pass


http.server.ThreadingHTTPServer(('127.0.0.1', PORT), partial(Handler, directory=SITE)).serve_forever()
