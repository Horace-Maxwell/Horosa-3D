# -*- coding: utf-8 -*-
"""只要十二宫头时的近路(头显版自己的接口 /planetarium/cusps)。

天文馆与浑天仪播放时隔两秒要一次宫头,桌面版走的是整份天象(/planetarium/state):行星、宿度、昏见晨伏全算一遍,只读十二个数。
宫头在起盘的前半截(Chart 与 custHouse)就定下了,后半截(reinit)不必跑。照样由桌面版的 PerChart 算,这里只是叫它早点收工;
与整份回答里 overlays.houses 的黄经逐位相同(engine/verify/cusps_selftest.py 逐个宫制对)。
"""
import json
import traceback

import cherrypy
from astrostudy.perchart import PerChart
from flatlib import const
from websrv import webplanetariumsrv as desktop


class _CuspChart(PerChart):
    def reinit(self):
        pass           # 行星状态、宿度、相位、尊贵:与宫头无关


class HouseCuspsSrv(object):
    def index(self):
        try:
            data = dict(cherrypy.request.json or {})
            data.setdefault('hsys', 1)
            data['needpars'] = False
            data['objlists'] = [const.SUN, const.MOON]                 # 福点整宫制要这两个
            desktop._force_pure_astronomy(data)
            chart = _CuspChart(data).chart
            return json.dumps({'overlays': {'houses': [{'id': h.id, 'lon': desktop._num(h.lon)} for h in chart.houses]}})
        except Exception:
            traceback.print_exc()
            return json.dumps({'err': 'planetarium param error'})      # 与整份回答同一个错
