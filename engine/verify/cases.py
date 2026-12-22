# -*- coding: utf-8 -*-
"""头显版引擎验收用例(固定种子,可复现):桌面版四条接口(入参形状 = 服务层整理后交给计算服务的形状,
quest/engine/javaWire.js 的产物)+ 头显版自己的天象预报。年份取头显版星历覆盖的 1200–2999。

用法:python3 cases.py > cases.json
"""
import json
import random
import sys

rng = random.Random(20261209)
WIRE = {'_wireRev': 'verify', '_runtimeVer': 'verify'}   # 服务层拿来做缓存键的两项,计算不读
CENTERS = ['geo', 'helio', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn']
PD_METHODS = ['core_alchabitius', 'placidus', 'regiomontanus', 'campanus', 'topocentric',
              'in_zodiaco_lon', 'in_zodiaco_abs', 'horosa_legacy', 'meridian', 'morinus']
PD_KEYS = ['Ptolemy', 'Naibod']
AYANAMSAS = ['', 'lahiri', 'raman', 'fagan_bradley']


def latlon_text(lat, lon):
    def fmt(v, pos, neg):
        h = pos if v >= 0 else neg
        a = abs(v)
        d = int(a)
        m = int(round((a - d) * 60))
        if m == 60:
            d, m = d + 1, 0
        return '{0}{1}{2:02d}'.format(d, h, m)
    return fmt(lat, 'n', 's'), fmt(lon, 'e', 'w')


def when(lo=1200, hi=2999):
    # 常用年份(1850–2100)占多数,其余铺满星历覆盖区间
    year = rng.randint(1850, 2100) if rng.random() < 0.6 else rng.randint(lo, hi)
    date = '{0}/{1:02d}/{2:02d}'.format(year, rng.randint(1, 12), rng.randint(1, 28))
    time = '{0:02d}:{1:02d}:{2:02d}'.format(rng.randint(0, 23), rng.randint(0, 59), rng.randint(0, 59))
    zh = rng.randint(-11, 12)
    zone = '{0}{1:02d}:{2}'.format('+' if zh >= 0 else '-', abs(zh), rng.choice(['00', '30']))
    return date, time, zone


def geo(max_lat=66):
    lat = rng.uniform(-max_lat, max_lat)
    lon = rng.uniform(-179.9, 179.9)
    t = latlon_text(lat, lon)
    return lat, lon, t[0], t[1]


def chart(n):
    out = []
    for i in range(n):
        date, time, zone = when()
        lat, lon, slat, slon = geo()
        body = dict(WIRE, date=date, time=time, zone=zone, lat=slat, lon=slon,
                    hsys=rng.choice([0, 1, 2, 3, 5, 6]), tradition=bool(i % 3 == 1), doubingSu28=0,
                    strongRecption=False, virtualPointReceiveAsp=bool(i % 2), simpleAsp=False,
                    predictive=True, includePrimaryDirection=bool(i % 4 == 0), southchart=False,
                    zodiacal=1 if i % 5 == 4 else 0)
        if body['zodiacal']:
            body['siderealAyanamsa'] = AYANAMSAS[1 + i % 3]
        if body['includePrimaryDirection']:
            body.update(pdMethod=PD_METHODS[i % len(PD_METHODS)], pdTimeKey=PD_KEYS[i % 2], pdYears=100,
                        pdtype=0, pdaspects=[0, 60, 90, 120, 180])
        out.append({'path': '/', 'body': body})
    return out


def planetarium(n):
    out = []
    for i in range(n):
        date, time, zone = when()
        lat, lon, slat, slon = geo()
        body = {'date': date, 'time': time, 'zone': zone, 'lat': slat, 'lon': slon,
                'hsys': rng.choice([0, 1, 2, 3]), 'zodiacal': 0, 'doubingSu28': 0, 'southchart': False,
                'predictive': False, 'starLimit': 9000, 'gpsLat': round(lat, 6), 'gpsLon': round(lon, 6)}
        mode = i % 4
        if mode == 1:
            body.update(starLimit=0, includeOverlays=False, includeTraditions=False)
        elif mode == 2:
            body['starLimit'] = rng.choice([800, 2500])
        elif mode == 3:
            body.update(includeTrails=1, includeRiseSet=1)
        out.append({'path': '/planetarium/state', 'body': body})
    return out


def chart3d(n):
    out = []
    for i in range(n):
        date, time, zone = when()
        lat, lon, slat, slon = geo()
        body = {'date': date, 'time': time, 'zone': zone, 'lat': slat, 'lon': slon,
                'center': CENTERS[i % len(CENTERS)]}
        if i % 4 == 1:
            body['includeMoon'] = True
        if i % 5 == 2:
            body['asporb'] = rng.choice([0.5, 1.0, 3.0])
        if i % 7 == 3:
            body['aspects'] = ['0', '90', '180']
        out.append({'path': '/chart3d/state', 'body': body})
    return out


def pd3d(n):
    out = []
    for i in range(n):
        date, time, zone = when(lo=1800, hi=2400)
        lat, lon, slat, slon = geo(max_lat=66 if i % 9 else 65.5)
        body = dict(WIRE, date=date, time=time, zone=zone, lat=slat, lon=slon,
                    hsys=rng.choice([0, 1, 2, 3]), tradition=False, predictive=True, southchart=False,
                    pdMethod=PD_METHODS[i % len(PD_METHODS)], pdTimeKey=PD_KEYS[(i // len(PD_METHODS)) % 2],
                    pdYears=100, pdtype=0, pdDirect=1, pdConverse=1, pdAntiscia=0, pdTerms=0,
                    pdaspects=[0, 60, 90, 120, 180], asporb=1.0, nodeRetrograde=False, datetime=None,
                    zodiacal=0)
        out.append({'path': '/predict/pd3d', 'body': body})
    return out


def sky_events(n):
    out = []
    cats = ['today', 'moon', 'eclipse', 'planets', 'terms', 'meteors']
    for i in range(n):
        year = rng.randint(1850, 2100) if rng.random() < 0.6 else rng.randint(1210, 2980)
        jd = 2451545.0 + (year - 2000) * 365.2425 + rng.uniform(0, 365)
        lat, lon, _, _ = geo()
        _, _, zone = when()
        out.append({'path': '/sky/events', 'body': {'cat': cats[i % len(cats)], 'jd': round(jd, 6), 'zone': zone, 'lat': round(lat, 4),
                                                   'lon': round(lon, 4), 'back': i % 3 == 2, 'count': 8}})
    return out


def eclipses():
    """食的盘面:日全 / 日环 / 日偏 / 月全 / 月偏 / 半影,以及「此地看不到」与远年。"""
    spots = [(2461619.92, 25.69, 32.64), (2461265.2, 64.15, -21.94), (2460232.2, 29.42, -98.49), (2464572.5, 39.9, 116.4),
             (2461619.9, 31.2, 121.5), (2461102.98, 31.2, 121.5), (2461280.7, 51.5, 0.0), (2461457.5, -33.9, 151.2),
             (2159400.0, 34.3, 108.9), (2816385.0, -89.9, 0.0)]
    return [{'path': '/sky/eclipse', 'body': {'jd': jd, 'lat': lat, 'lon': lon}} for jd, lat, lon in spots]


def paths():
    """行星走过的路:八颗各一次,连同历法交界与远年。"""
    names = ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto']
    jds = [2461396.0, 2299160.4, 2163000.25, 2816385.0]
    return [{'path': '/sky/path', 'body': {'body': n, 'jd': jds[i % 4], 'zone': ['+08:00', '-05:00', '+05:30'][i % 3]}} for i, n in enumerate(names)]


def main():
    cases = chart(40) + planetarium(24) + chart3d(32) + pd3d(30) + sky_events(24) + eclipses() + paths()
    for idx, c in enumerate(cases):
        c['id'] = idx
    json.dump(cases, sys.stdout, ensure_ascii=False)


if __name__ == '__main__':
    main()
