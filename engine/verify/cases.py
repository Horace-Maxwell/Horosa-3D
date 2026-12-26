# -*- coding: utf-8 -*-
"""头显版引擎验收用例(固定种子,可复现):桌面版七条接口(入参形状 = 服务层整理后交给计算服务的形状,
quest/engine/javaWire.js 的产物)+ 头显版自己的宫头近路、天象预报与印度盘面。年份取头显版星历覆盖的 1200–2999。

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


def cusp_body(hsys, max_lat=66):
    """天文馆与浑天仪只要宫头时发的那一种请求(components/planetarium/sky/houses.js,经 javaWire 整理)。"""
    date, time, zone = when()
    lat, lon, slat, slon = geo(max_lat)
    return {'date': date, 'time': time, 'ad': 1, 'zone': zone, 'lat': slat, 'lon': slon, 'hsys': hsys, 'zodiacal': 0, 'siderealAyanamsa': '',
            'doubingSu28': 0, 'southchart': False, 'predictive': False, 'starLimit': 0, 'gpsLat': round(lat, 6), 'gpsLon': round(lon, 6),
            'includeOverlays': True, 'includeTraditions': False}


HOUSE_SYSTEMS = 25   # astrostudy/perchart_parts/chart_tables.py 的 hsys 表


def cusps():
    """每种宫制两次:寻常纬度、一直到极圈里。"""
    return [{'path': '/planetarium/cusps', 'body': cusp_body(k, lat)} for lat in (66, 89) for k in range(HOUSE_SYSTEMS)]


def ephem():
    """网页端真会要的几种长短(sky/ephemeris.js 的 blockPlan),连同改历前后、星历两头、不成倍数的步长与两种报错。"""
    def ask(start, days, step):
        return {'path': '/planetarium/ephem', 'body': {'from': start, 'to': start + days, 'step': step}}
    out = [ask(2461396.4165, 8, 0.25), ask(2461296.0, 400, 1), ask(2459000.5, 2800, 2), ask(2299150.25, 16, 0.25), ask(2159400.0, 112, 1),
           ask(2816100.0, 200, 1), ask(2451545.0, 7.3, 0.31), ask(2455000.0, 2, 0.5), ask(2461000.0, 1200, 1),
           ask(2461000.0, -1, 1), ask(2461000.0, 4000, 1)]
    for _ in range(5):
        out.append(ask(round(2451545.0 + (rng.randint(1210, 2980) - 2000) * 365.2425 + rng.uniform(0, 365), 5), rng.choice([8, 16, 160, 400]), rng.choice([0.25, 0.5, 1])))
    return out


def planetarium_events():
    out = []
    for i in range(10):
        lat, lon, _, _ = geo(80)
        year = rng.randint(1850, 2100) if i % 2 else rng.randint(1210, 2960)
        body = {'jd': round(2451545.0 + (year - 2000) * 365.2425 + rng.uniform(0, 365), 5), 'lat': round(lat, 4), 'lon': round(lon, 4)}
        if i % 3 == 1:
            body.update(height=rng.choice([150, 3000]), days=400)
        out.append({'path': '/planetarium/events', 'body': body})
    return out


def pd3d_sidereal():
    """恒星黄道的盘看主限天球:弧按回归黄道的真位置算、标签按恒星黄道写(perpredict 的 labelTurn)。"""
    out = []
    for i, c in enumerate(pd3d(8)):
        c['body'].update(zodiacal=1, siderealAyanamsa=AYANAMSAS[1 + i % 3])
        out.append(c)
    return out


SOUTH_LATS = [-0.2, -12.05, -22.91, -33.87, -45.03, -54.8, -65.9, -77.85]   # 贴着赤道一直到南极圈里


def south_charts():
    """南纬盘按涵义星座读(southchart:全盘黄经转 180°,只换星座标签):各纬度、各宫制、回归与恒星黄道;连同主限表、站心月、
    只用传统星、福点整宫制与中天居中等宫。最后两例是北纬盘带着这一项来问:应当不起作用。"""
    out = []
    for i, lat in enumerate(SOUTH_LATS * 3):
        date, time, zone = when()
        lon = rng.uniform(-179.9, 179.9)
        slat, slon = latlon_text(lat, lon)
        body = dict(WIRE, date=date, time=time, zone=zone, lat=slat, lon=slon, hsys=[1, 0, 3, 24, 8, 2, 5, 6, 1][i % 9], tradition=bool(i % 6 == 5),
                    doubingSu28=0, strongRecption=False, virtualPointReceiveAsp=bool(i % 2), simpleAsp=False, predictive=True,
                    includePrimaryDirection=bool(i % 4 == 1), southchart=True, zodiacal=1 if i % 3 == 2 else 0)
        if body['zodiacal']:
            body['siderealAyanamsa'] = AYANAMSAS[1 + (i // 3) % 3]
        if body['includePrimaryDirection']:
            body.update(pdMethod=PD_METHODS[i % len(PD_METHODS)], pdTimeKey=PD_KEYS[(i // 4) % 2], pdYears=100, pdtype=0, pdaspects=[0, 60, 90, 120, 180])
        if i % 8 == 3:
            body['topocentricMoon'] = 1
        out.append({'path': '/', 'body': body})
    for lat in (0.2, 51.5):
        twin = dict(out[0]['body'], lat=latlon_text(lat, 0)[0])
        out.append({'path': '/', 'body': twin})
    return out


def south_pd3d():
    """同样读法的盘去看主限天球:弧仍按真位置算,标签转 180°。"""
    out = []
    for i, c in enumerate(pd3d(8)):
        lat = SOUTH_LATS[i % 7]
        c['body'].update(southchart=True, lat=latlon_text(lat, 0)[0])
        if i % 3 == 2:
            c['body'].update(zodiacal=1, siderealAyanamsa=AYANAMSAS[1 + i % 3])
        out.append(c)
    return out


def india_body(date, time, zone, lat, lon, chartnum=1, **more):
    """印度盘的入参(javaWire.js 的 indiaParams 去掉经纬度小数)。印度盘缺省:岁差 lahiri、整宫、平交点。"""
    slat, slon = latlon_text(lat, lon)
    body = dict(WIRE, date=date, time=time, ad=1, zone=zone, lat=slat, lon=slon, hsys=0, indiaHsys=0, indiaAyanamsa='lahiri', ayanamsa='lahiri', siderealMode='lahiri',
                nodeType='mean', tradition=False, strongRecption=False, virtualPointReceiveAsp=False, simpleAsp=False, predictive=False, includePrimaryDirection=False,
                southchart=False, zodiacal=1, chartnum=chartnum, _indiaOptionsRev='verify')
    del body['_runtimeVer']
    body.update(more)
    return body


# 高纬(极圈内外、贴着两极)与公元 1300 年:宫头、出没、换算历法各有各的难处
HARD_SPOTS = [('1300/05/17', '13:20:00', '+08:00', 34.27, 108.9), ('1300/12/21', '00:05:00', '+00:00', 69.65, 18.96), ('1990/06/21', '12:00:00', '+01:00', 78.22, 15.65),
              ('2026/12/21', '06:30:00', '+12:00', -77.85, 166.67), ('1985/03/20', '18:00:00', '+00:00', 89.5, 0.0), ('2990/02/28', '23:59:59', '-11:00', -66.5, -170.0),
              ('1582/10/04', '23:30:00', '+01:00', 41.9, 12.5)]


def india_board():
    """印度盘的盘面:寻常地点八例、难处七例,再加分盘 D9、真交点、别的岁差与宫制各一例。"""
    out = []
    for _ in range(8):
        date, time, zone = when()
        lat, lon, _, _ = geo()
        out.append(india_body(date, time, zone, lat, lon))
    out += [india_body(*spot) for spot in HARD_SPOTS]
    base = ('1990/05/17', '13:20:00', '+08:00', 31.22, 121.47)
    out += [india_body(*base, chartnum=9), india_body(*base, nodeType='true'),
            india_body(*base, indiaAyanamsa='raman', ayanamsa='raman', siderealMode='raman'), india_body(*base, hsys=7, indiaHsys=7)]
    return [{'path': '/india/board', 'body': b} for b in out]


def election_pan():
    """七政盘要的动盘十一曜与十一套分宫(javaWire.js 的 electionParams):寻常地点五例、难处七例。"""
    out = []
    spots = [when() + geo()[:2] for _ in range(5)] + HARD_SPOTS
    for i, (date, time, zone, lat, lon) in enumerate(spots):
        body = {'date': date, 'time': time, 'zone': zone, 'gpsLat': round(lat, 6), 'gpsLon': round(lon, 6), 'staticDate': date, 'staticTime': '08:15:00',
                'eleLifeMode': ['sunrise', 'noon', 'sunset'][i % 3], 'nodeType': ['mean', 'true'][i % 2], 'lilithType': ['mean', 'true'][i // 2 % 2],
                'nodeMode': ['northKetuSouthRahu', 'northRahuSouthKetu'][i % 2], 'ayanamsaDeg': 0,
                'extraBodies': [{'id': 'PurpleClouds', 'label': '炁', 'lon': 123.4, 'lat': 0, 'speed': 0}] if i % 2 else []}
        out.append({'path': '/qizhengelection/pan', 'body': body})
    return out


def main():
    cases = chart(40) + planetarium(24) + chart3d(32) + pd3d(30) + sky_events(24) + eclipses() + paths() + cusps() + ephem() + planetarium_events() \
        + pd3d_sidereal() + south_charts() + south_pd3d() + india_board() + election_pan()      # 新的只往后加:前面那些的随机数不变
    for idx, c in enumerate(cases):
        c['id'] = idx
    json.dump(cases, sys.stdout, ensure_ascii=False)


if __name__ == '__main__':
    main()
