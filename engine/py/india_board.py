# -*- coding: utf-8 -*-
"""印度盘只要盘面时的近路(头显版自己的接口 /india/board)。

桌面版一张印度盘(/india/chart)连着算大运、六力、分盘、过运、年盘……回来七百多 KB,盘面只读其中的 chart 与 params。
这里照 websrv/webindiasrv.py 的 chart() 起同一个内核、走同一道分盘,后面那一大包不算;chart / params / lots 与整份回答逐位相同
(cases.py 里那几例对过),只有一处有意不同:没有日出的日子(见 _Board)。
另给一项 grahas:指着盘上一颗星要说的二十七宿与燃烧,用的是桌面版算 jyotish.nakshatras / strengths 的同两个函数。
"""
import json
import traceback

import cherrypy
import jsonpickle
from astrostudy.india.india_chart_kernel import IndiaChartKernel
from astrostudy.india.primitives import is_combust
from astrostudy.india.varga import apply_varga_chart, normalize_chartnum, normalize_varga_variants
from astrostudy.nakshatra import nakshatra_from_lon
from flatlib import const

GRAHAS = (const.SUN, const.MOON, const.MARS, const.MERCURY, const.JUPITER, const.VENUS, const.SATURN, const.NORTH_NODE, const.SOUTH_NODE)
NAK_KEYS = ('index', 'name', 'label', 'lord', 'pada')


class _Board(IndiaChartKernel):
    def getRiseSetTimes(self):
        """极昼极夜那天没有日出,星历库回 0;桌面版接着把儒略日 0 当时刻写,日出日落成了同一个假钟点。这里照实留空。"""
        times = super().getRiseSetTimes()
        return times if self._civilDaySunrise() else dict(times, sunrise='', sunset='')


def _grahas(chart):
    seen = {o.id: o for o in chart.objects}
    asc, sun = chart.getAngle(const.ASC), seen.get(const.SUN)
    out = {}
    for obj in [seen[g] for g in GRAHAS if g in seen] + [asc]:
        nak = nakshatra_from_lon(obj.lon)
        out[obj.id] = {'nakshatra': {k: nak[k] for k in NAK_KEYS}}
        if sun is not None and obj is not asc:
            out[obj.id]['combust'] = bool(is_combust(obj.id, obj.lon, sun.lon, getattr(obj, 'movedir', None) == 'Retrograde'))
    return out


class IndiaBoardSrv(object):
    def index(self):
        try:
            data = dict(cherrypy.request.json or {})
            data.update(tradition=False, predictive=False, zodiacal=1)          # 以下几行同 IndiaAstroSrv.chart 的开头
            data['hsys'] = data.get('indiaHsys', data.get('hsys', 0))
            data['siderealMode'] = data.get('indiaAyanamsa', data.get('ayanamsa', data.get('siderealMode', 'lahiri')))
            chartnum = normalize_chartnum(data.get('chartnum', 1))
            board = _Board(data)
            apply_varga_chart(board, chartnum, normalize_varga_variants(data.get('vargaVariant')).get(chartnum))
            res = board.to_response(data)
            res['grahas'] = _grahas(board.chart)
            return jsonpickle.encode(res, unpicklable=False)
        except Exception:
            traceback.print_exc()
            return json.dumps({'err': 'param error'})                           # 与整份回答同一个错
