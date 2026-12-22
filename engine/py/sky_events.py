# -*- coding: utf-8 -*-
"""天象预报(头显版「天象」页用):从某一刻往后(或往前)找接下来的若干件天象。纯天文,只用星历库,不碰排盘代码。

分类:
  today    此地此后一昼夜:日出、日中天、日落、天黑(太阳在地平下 18°)、天亮、月出、月中天、月落
  moon     月相:朔、上弦、望、下弦
  eclipse  日食、月食(带食甚地点,和此地看不看得到)
  planets  行星:冲日、大距、留(顺转逆 / 逆转顺)、两颗行星靠近到 2° 以内
  terms    二十四节气
  meteors  流星雨:极大那一夜,此地天黑后辐射点最高的时候(那一刻大约一小时几颗、有没有月光)

另有两条:「食的盘面」(eclipse_track):此地看去,日月两个圆面(或月亮与地影)每两分钟的相对位置;
「行星走过的路」(sky_path):一颗行星前后各半年左右在群星间的位置,顺行还是逆行,每月一号与转向各在哪一处。

每件:{ kind, jd, date, time, ... };date / time 是给定时区的钟面时刻(1582-10-04 及以前按儒略历)。
口径:月相、节气、冲、留按地心视黄经(随岁差的真黄道);大距、相合按天球上的角距。
"""
import heapq
import itertools
import json
import math

import cherrypy
import swisseph

FLAGS = swisseph.FLG_SWIEPH | swisseph.FLG_SPEED
GREGORIAN_FROM = 2299160.5
SUN, MOON = swisseph.SUN, swisseph.MOON
PLANETS = {
    'Mercury': swisseph.MERCURY, 'Venus': swisseph.VENUS, 'Mars': swisseph.MARS, 'Jupiter': swisseph.JUPITER,
    'Saturn': swisseph.SATURN, 'Uranus': swisseph.URANUS, 'Neptune': swisseph.NEPTUNE,
}
INNER = ('Mercury', 'Venus')
OUTER = ('Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune')
NAKED = ('Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn')
CLOSE_DEG = 2.0
PHASES = (('new', 0.0), ('firstQuarter', 90.0), ('full', 180.0), ('lastQuarter', 270.0))
SYNODIC = 29.530588853
MINUTE = 1.0 / 1440


def _n180(x):
    return (x + 180.0) % 360.0 - 180.0


def _pos(jd, body):
    return swisseph.calc_ut(jd, body, FLAGS)[0]


def _lon(jd, body):
    return _pos(jd, body)[0]


def _sep(a, b):
    """两处黄经黄纬(度)在天球上的角距(度)。"""
    l1, b1, l2, b2 = (math.radians(v) for v in (a[0], a[1], b[0], b[1]))
    h = math.sin((b2 - b1) / 2) ** 2 + math.cos(b1) * math.cos(b2) * math.sin((l2 - l1) / 2) ** 2
    return math.degrees(2 * math.asin(min(1.0, math.sqrt(h))))


def _bisect(f, a, b, tol=1e-6):
    fa = f(a)
    while abs(b - a) > tol:
        m = (a + b) / 2
        fm = f(m)
        if (fa <= 0) == (fm <= 0):
            a, fa = m, fm
        else:
            b = m
    return (a + b) / 2


def _extreme(f, a, b, tol=1e-4):
    """[a, b] 里的极小点(单谷)。"""
    k = (math.sqrt(5) - 1) / 2
    c, d = b - k * (b - a), a + k * (b - a)
    fc, fd = f(c), f(d)
    while b - a > tol:
        if fc < fd:
            b, d, fd = d, c, fc
            c = b - k * (b - a)
            fc = f(c)
        else:
            a, c, fc = c, d, fd
            d = a + k * (b - a)
            fd = f(d)
    return (a + b) / 2


# —— 月相 ——
def moon_phases(jd, back, count):
    def elong(t):
        return (_lon(t, MOON) - _lon(t, SUN)) % 360.0

    out = []
    step = -1 if back else 1
    q = math.floor(elong(jd) / 90.0) + (0 if back else 1)
    t = jd
    while len(out) < count:
        name, goal = PHASES[int(q) % 4]
        guess = t + _n180(goal - elong(t)) / 360.0 * SYNODIC
        if step * (guess - t) < -2:
            guess += step * SYNODIC
        for _ in range(12):
            e = _n180(elong(guess) - goal)
            guess -= e / 12.190749
            if abs(e) < 1e-7:
                break
        if step * (guess - jd) > MINUTE:
            out.append({'kind': 'phase', 'phase': name, 'jd': guess, 'target': 'Moon'})
        t = guess
        q += step
    return out


# —— 二十四节气 ——
def solar_terms(jd, back, count):
    out = []
    step = -1 if back else 1
    lon = _lon(jd, SUN)
    n = math.floor(lon / 15.0) + (0 if back else 1)
    t = jd
    while len(out) < count:
        goal = (n * 15.0) % 360.0
        guess = t + _n180(goal - _lon(t, SUN)) / 0.985647
        for _ in range(12):
            p = _pos(guess, SUN)
            e = _n180(p[0] - goal)
            guess -= e / p[3]
            if abs(e) < 1e-8:
                break
        if step * (guess - jd) > MINUTE:
            out.append({'kind': 'term', 'lon': int(round(goal)) % 360, 'jd': guess, 'target': 'Sun'})
        t = guess
        n += step
    return out


# —— 日月食 ——
def _solar_kind(ret):
    if ret & swisseph.ECL_ANNULAR_TOTAL:
        return 'hybrid'
    if ret & swisseph.ECL_TOTAL:
        return 'total'
    if ret & swisseph.ECL_ANNULAR:
        return 'annular'
    return 'partial'


def _sub_point(jd, body):
    """此刻这个天体在哪里正当头顶:(纬度, 经度)。"""
    ra, dec = swisseph.calc_ut(jd, body, FLAGS | swisseph.FLG_EQUATORIAL)[0][:2]
    return dec, _n180(ra - swisseph.sidtime(jd) * 15.0)


def _altitude(jd, body, geo):
    p = _pos(jd, body)
    return swisseph.azalt(jd, swisseph.ECL2HOR, geo, 0, 0, (p[0], p[1], p[2]))[1]


def _solar_here(peak, geo):
    """此地看不看得到这次日食:全球食甚前后三个半小时里,太阳在地平上时食分最大的那一刻;看不到给 None。"""
    def look(t):
        ret, attr = swisseph.sol_eclipse_how(t, geo, swisseph.FLG_SWIEPH)
        return (attr[0] if attr[5] > 0 else 0.0), ret

    step = 10 * MINUTE
    grid = [peak + i * step for i in range(-21, 22)]
    mags = [look(t)[0] for t in grid]
    top = max(mags)
    if top <= 0:
        return None
    i = mags.index(top)
    t = _extreme(lambda x: -look(x)[0], grid[max(0, i - 1)], grid[min(len(grid) - 1, i + 1)], 2e-5)
    mag, ret = look(t)
    if mag < top:
        t, (mag, ret) = grid[i], look(grid[i])
    return {'jd': t, 'mag': mag, 'type': _solar_kind(ret)}


def solar_eclipses(jd, back, geo):
    """从 jd 起一次接一次的日食(要几次取几次)。"""
    t = jd
    while True:
        ret, times = swisseph.sol_eclipse_when_glob(t, swisseph.FLG_SWIEPH, 0, back)
        peak = times[0]
        _, where, attr = swisseph.sol_eclipse_where(peak, swisseph.FLG_SWIEPH)
        ev = {'kind': 'solarEclipse', 'type': _solar_kind(ret), 'jd': peak, 'target': 'Sun',
              'place': {'lat': where[1], 'lon': where[0]}, 'mag': attr[0], 'here': None}
        ev['here'] = _solar_here(peak, geo)
        yield ev
        t = peak - 10 if back else peak + 10


_UMBRAL = swisseph.ECL_TOTAL | swisseph.ECL_PARTIAL   # 半影月食肉眼看不出,不列


def _lunar_here(times, mag, geo):
    """此地看不看得到这次月食:食甚时月亮在地平上就是食甚;不在,看初亏到复圆之间离食甚最近的露面时刻(带食月出 / 带食月落);都不在给 None。"""
    peak, begin, end = times[0], times[2], times[3]
    up = lambda x: _altitude(x, MOON, geo)
    if up(peak) > 0:
        return {'jd': peak, 'mag': mag}
    step = 5 * MINUTE
    for i in range(1, int((end - begin) / step) + 2):
        for t, edge in ((min(end, peak + i * step), 'rise'), (max(begin, peak - i * step), 'set')):
            if up(t) > 0:
                t = _bisect(up, *sorted((t, peak)))
                t += MINUTE if edge == 'rise' else -MINUTE
                return {'jd': t, 'mag': swisseph.lun_eclipse_how(t, geo, swisseph.FLG_SWIEPH)[1][0], 'edge': edge}
    return None


def lunar_eclipses(jd, back, geo):
    """从 jd 起一次接一次的月食(要几次取几次)。"""
    t = jd
    while True:
        ret, times = swisseph.lun_eclipse_when(t, swisseph.FLG_SWIEPH, _UMBRAL, back)
        peak = times[0]
        attr = swisseph.lun_eclipse_how(peak, geo, swisseph.FLG_SWIEPH)[1]
        kind = 'total' if ret & swisseph.ECL_TOTAL else 'partial'
        lat, lon = _sub_point(peak, MOON)
        yield {'kind': 'lunarEclipse', 'type': kind, 'jd': peak, 'target': 'Moon', 'place': {'lat': lat, 'lon': lon},
               'mag': attr[0], 'here': _lunar_here(times, attr[0], geo)}
        t = peak - 10 if back else peak + 10


# —— 行星 ——
def _planet_window(a, b):
    """[a, b] 里的行星天象(按时间排好)。两天一格地扫,找到变号 / 极值再收紧。"""
    step = 2.0
    n = int(math.ceil((b - a) / step))
    grid = [a + i * step for i in range(-1, n + 2)]
    sun = [_pos(t, SUN) for t in grid]
    pos = {k: [_pos(t, v) for t in grid] for k, v in PLANETS.items()}
    out = []

    def add(t, **ev):
        if a <= t < b:
            out.append(dict(ev, jd=t))

    for name in OUTER:
        body = PLANETS[name]
        f = [_n180(p[0] - s[0] - 180.0) for p, s in zip(pos[name], sun)]
        for i in range(len(grid) - 1):
            if f[i] > 0 >= f[i + 1] and f[i] - f[i + 1] < 90:
                t = _bisect(lambda x: -_n180(_lon(x, body) - _lon(x, SUN) - 180.0), grid[i], grid[i + 1])
                add(t, kind='opposition', target=name)
    for name in INNER:
        body = PLANETS[name]
        e = [_sep(p, s) for p, s in zip(pos[name], sun)]
        for i in range(1, len(grid) - 1):
            if e[i] > e[i - 1] and e[i] >= e[i + 1]:
                t = _extreme(lambda x: -_sep(_pos(x, body), _pos(x, SUN)), grid[i - 1], grid[i + 1])
                p, s = _pos(t, body), _pos(t, SUN)
                add(t, kind='elongation', target=name, side='east' if _n180(p[0] - s[0]) > 0 else 'west', deg=_sep(p, s))
    for name in NAKED:
        body = PLANETS[name]
        v = [p[3] for p in pos[name]]
        for i in range(len(grid) - 1):
            if (v[i] > 0) != (v[i + 1] > 0):
                t = _bisect(lambda x: _pos(x, body)[3], grid[i], grid[i + 1])
                add(t, kind='station', target=name, turn='retrograde' if v[i] > 0 else 'direct')
    for i1, n1 in enumerate(NAKED):
        for n2 in NAKED[i1 + 1:]:
            b1, b2 = PLANETS[n1], PLANETS[n2]
            d = [_sep(p, q) for p, q in zip(pos[n1], pos[n2])]
            for i in range(1, len(grid) - 1):
                if d[i] < 6 and d[i] < d[i - 1] and d[i] <= d[i + 1]:
                    t = _extreme(lambda x: _sep(_pos(x, b1), _pos(x, b2)), grid[i - 1], grid[i + 1])
                    s = _sep(_pos(t, b1), _pos(t, b2))
                    if s <= CLOSE_DEG:
                        add(t, kind='conjunction', target=n1, other=n2, deg=s,
                            sun=_sep(_pos(t, b1), _pos(t, SUN)))
    return sorted(out, key=lambda x: x['jd'])


def planet_events(jd, back, count):
    out = []
    span = 240.0
    t = jd
    for _ in range(12):
        lo, hi = (t - span, t - MINUTE) if back else (t + MINUTE, t + span)
        got = _planet_window(lo, hi)
        out.extend(reversed(got) if back else got)
        if len(out) >= count:
            break
        t = lo if back else hi
    return out[:count]


# —— 此地一昼夜 ——
_DAY = (
    ('sunrise', SUN, swisseph.CALC_RISE), ('sunnoon', SUN, swisseph.CALC_MTRANSIT), ('sunset', SUN, swisseph.CALC_SET),
    ('dusk', SUN, swisseph.CALC_SET | swisseph.BIT_ASTRO_TWILIGHT), ('dawn', SUN, swisseph.CALC_RISE | swisseph.BIT_ASTRO_TWILIGHT),
    ('moonrise', MOON, swisseph.CALC_RISE), ('moontransit', MOON, swisseph.CALC_MTRANSIT), ('moonset', MOON, swisseph.CALC_SET),
)


def day_events(jd, back, count, geo):
    out = []
    for name, body, how in _DAY:
        start = jd - 1.1 if back else jd + MINUTE
        best = None
        for _ in range(3):
            res, times = swisseph.rise_trans(start, body, how, geo, 1013.25, 15.0, swisseph.FLG_SWIEPH)
            if res != 0:   # 极昼 / 极夜 / 整夜不黑:没有这一件
                break
            if not back:
                best = times[0]
                break
            if times[0] >= jd - MINUTE:
                break
            best = times[0]
            start = times[0] + 0.02
        if best is not None and abs(best - jd) < 1.2:
            out.append({'kind': name, 'jd': best, 'target': 'Sun' if body == SUN else 'Moon'})
    out.sort(key=lambda x: x['jd'], reverse=back)
    return out[:count]


def _eclipses(jd, back, count, geo):
    # 两路各自按时间排好,边取边合:日食、月食的疏密一年一个样,各取固定几次再截会漏
    start = jd + (-1 if back else 1) * MINUTE
    both = heapq.merge(solar_eclipses(start, back, geo), lunar_eclipses(start, back, geo), key=lambda x: x['jd'], reverse=bool(back))
    return list(itertools.islice(both, count))


# 流星雨:名目、极大时的太阳黄经(J2000)、辐射点赤经赤纬(J2000)、入大气速度(千米 / 秒)、极大时每小时天顶流量(ZHR)。
# 数值照国际流星组织(IMO)2027 年流星雨年历表 5「Working List of Visual Meteor Showers」(带加号的取写着的那个数);
# 只收一小时五颗以上、流量年年差不多的。流量几十上百年会变,所以只推 1950–2100
SHOWERS = (
    ('QUA', 283.15, 230, 49, 41, 80), ('LYR', 32.32, 271, 34, 49, 18), ('ETA', 45.5, 338, -1, 66, 50), ('CAP', 128.0, 307, -10, 23, 5),
    ('SDA', 128.0, 340, -16, 41, 25), ('PER', 140.0, 48, 58, 59, 110), ('DRA', 195.4, 263, 56, 20, 5), ('ORI', 208.0, 95, 16, 66, 20),
    ('STA', 223.0, 52, 15, 27, 7), ('NTA', 230.0, 58, 22, 29, 5), ('LEO', 235.27, 152, 22, 71, 15), ('GEM', 262.2, 112, 33, 35, 150),
    ('URS', 270.7, 217, 76, 33, 10),
)
SHOWER_YEARS = (1950, 2100)
DARK_DEG = -12.0       # 太阳低过这么多才算天黑
RADIANT_MIN = 10.0     # 辐射点至少升到这么高


def _peak(year, lon):
    """那一年太阳走到这个 J2000 黄经的时刻(先按平均速度估,再逼近)。"""
    off = lambda t: _n180(swisseph.calc_ut(t, SUN, FLAGS | swisseph.FLG_J2000 | swisseph.FLG_NONUT)[0][0] - lon)
    t = swisseph.julday(year, 1, 1, 0.0) + ((lon - 280.0) % 360.0) / 0.98565
    for _ in range(6):
        t -= off(t) / 0.98565
    return t


def _best_hour(peak, ra, decl, zhr, geo):
    """极大前后各半天里,天黑着、辐射点最高的那一刻;整段都不黑或升不起来 = None。"""
    years = (peak - 2451545.0) / 365.25
    a, d = math.radians(ra), math.radians(decl)
    spot = (ra + years * (0.01281 + 0.005567 * math.sin(a) * math.tan(d)), decl + years * 0.005567 * math.cos(a), 1.0)
    best = None
    for i in range(-72, 73):
        t = peak + i * 10 * MINUTE
        alt = swisseph.azalt(t, swisseph.EQU2HOR, geo, 0, 0, spot)[1]
        if alt > (best[1] if best else RADIANT_MIN) and _altitude(t, SUN, geo) < DARK_DEG:
            best = (t, alt)
    if not best:
        return None
    t, alt = best
    lit = swisseph.pheno_ut(t, MOON, FLAGS)[1] if _altitude(t, MOON, geo) > 0 else 0.0
    return {'jd': t, 'rate': int(zhr * math.sin(math.radians(alt)) + 0.5), 'moon': round(lit, 2)}


def meteor_showers(jd, back, geo):
    """一年一年往前 / 往后(头显翻一页取一页)。jd = 此地最好看的时候;此地看不到的 = 极大那一刻。"""
    first, last = SHOWER_YEARS
    year = min(last, max(first, swisseph.revjul(jd)[0] + (1 if back else -1)))
    while first <= year <= last:
        found = []
        for name, lon, ra, decl, speed, zhr in SHOWERS:
            peak = _peak(year, lon)
            here = _best_hour(peak, ra, decl, zhr, geo)
            t = here['jd'] if here else peak
            if (t < jd - MINUTE) if back else (t > jd + MINUTE):
                found.append({'kind': 'meteors', 'shower': name, 'jd': t, 'ra': ra, 'decl': decl, 'speed': speed, 'zhr': zhr, 'here': here})
        for ev in sorted(found, key=lambda x: x['jd'], reverse=back):
            yield ev
        year += -1 if back else 1


_CATS = {
    'meteors': lambda jd, back, count, geo: list(itertools.islice(meteor_showers(jd, back, geo), count)),
    'today': lambda jd, back, count, geo: day_events(jd, back, count, geo),
    'moon': lambda jd, back, count, geo: moon_phases(jd, back, count),
    'eclipse': _eclipses,
    'planets': lambda jd, back, count, geo: planet_events(jd, back, count),
    'terms': lambda jd, back, count, geo: solar_terms(jd, back, count),
}


def civil(jd, zone_hours):
    """UT 儒略日 → 给定时区的钟面(四舍五入到秒):('2027-08-02', '18:06:50')。"""
    sec = math.floor((jd + zone_hours / 24.0) * 86400 + 0.5)
    local = sec / 86400.0
    cal = swisseph.GREG_CAL if local >= GREGORIAN_FROM else swisseph.JUL_CAL
    y, m, d, _ = swisseph.revjul(local, cal)
    s = int(sec - math.floor(local - 0.5) * 86400 - 43200)
    return '{0:04d}-{1:02d}-{2:02d}'.format(y, m, d), '{0:02d}:{1:02d}:{2:02d}'.format(s // 3600, s // 60 % 60, s % 60)


def zone_hours(zone):
    sign = -1 if zone.startswith('-') else 1
    h, m = zone.lstrip('+-').split(':')[:2]
    return sign * (int(h) + int(m) / 60.0)


def events(cat, jd, zone, lat, lon, back=False, count=10):
    found = _CATS[cat](jd, bool(back), max(1, min(40, int(count))), (float(lon), float(lat), 0.0))
    zh = zone_hours(zone)
    for ev in found:
        ev['date'], ev['time'] = civil(ev['jd'], zh)
    return found


# —— 食的盘面:月亮怎么盖过太阳、地影怎么扫过月亮(头显里照它画,见 app/quest/xr/eclipseView.js)——
TRACK_STEP = 2 * MINUTE
TRACK_HALF = {'solar': 135 * MINUTE, 'lunar': 200 * MINUTE}
AU_KM = 149597870.7
MOON_KM = 1737.4
SUN_KM = 696000.0
EARTH_KM = 6378.137


def _radec(jd, body, extra=0):
    p = swisseph.calc_ut(jd, body, FLAGS | swisseph.FLG_EQUATORIAL | extra)[0]
    return p[0], p[1], p[2] * AU_KM


def _offset(a, b):
    """b 相对 a 在天球上的位置(度):向东、向北。"""
    d1, d2, dra = math.radians(a[1]), math.radians(b[1]), math.radians(b[0] - a[0])
    return (math.degrees(math.cos(d2) * math.sin(dra)),
            math.degrees(math.sin(d2) * math.cos(d1) - math.cos(d2) * math.sin(d1) * math.cos(dra)))


def _solar_disc(jd):
    """此地看去:月心在日心的东多少、北多少,日、月的视半径(度)。"""
    s, m = (_radec(jd, b, swisseph.FLG_TOPOCTR) for b in (SUN, MOON))
    x, y = _offset(s, m)
    return x, y, math.degrees(math.asin(SUN_KM / s[2])), math.degrees(math.asin(MOON_KM / m[2]))


def _lunar_disc(jd):
    """地影中心在月心的东多少、北多少,月亮、本影、半影的视半径(度)。地影半径照丹戎的算法。"""
    s, m = _radec(jd, SUN), _radec(jd, MOON)
    x, y = _offset(m, ((s[0] + 180.0) % 360.0, -s[1]))
    parallax = 1.01 * math.degrees(math.asin(EARTH_KM / m[2])) + math.degrees(math.asin(EARTH_KM / s[2]))
    sun = math.degrees(math.asin(SUN_KM / s[2]))
    return x, y, math.degrees(math.asin(MOON_KM / m[2])), parallax - sun, parallax + sun


def eclipse_track(jd, lat, lon):
    """离 jd 最近的那次朔 / 望,此地有没有食;有就给出前后两三个小时的盘面(每两分钟一格),没有给 None。"""
    swisseph.set_topo(float(lon), float(lat), 0.0)
    e = (_lon(jd, MOON) - _lon(jd, SUN)) % 360.0
    kind = 'lunar' if 90.0 < e < 270.0 else 'solar'
    goal = 180.0 if kind == 'lunar' else 0.0
    t = jd
    for _ in range(8):
        t -= _n180((_lon(t, MOON) - _lon(t, SUN)) - goal) / 12.190749
    disc = _lunar_disc if kind == 'lunar' else _solar_disc
    gap = lambda x: math.hypot(*disc(x)[:2])
    # 站心视差能把此地的食甚从朔的那一刻挪开两小时:先粗扫再收紧
    grid = [t + i * 10 * MINUTE for i in range(-24, 25)]
    best = min(grid, key=gap)
    peak = _extreme(gap, best - 10 * MINUTE, best + 10 * MINUTE, 1e-5)
    at = disc(peak)
    reach = at[2] + (at[4] if kind == 'lunar' else at[3])
    if gap(peak) >= reach:
        return {'kind': kind, 'around': t, 'rows': None}
    half = TRACK_HALF[kind]
    n = int(round(2 * half / TRACK_STEP))
    return {'kind': kind, 'around': t, 'peak': peak, 'start': peak - half, 'step': TRACK_STEP,
            'rows': [[round(v, 6) for v in disc(peak - half + i * TRACK_STEP)] for i in range(n + 1)]}


# —— 行星走过的路(头显里画在天上,见 app/quest/xr/skyPath.js)——
# 前后各多少天、几天一格:够看到一整个逆行的圈
PATH_SPAN = {'Mercury': (75, 1), 'Venus': (160, 2), 'Mars': (190, 2), 'Jupiter': (190, 4), 'Saturn': (190, 4),
             'Uranus': (190, 5), 'Neptune': (190, 5), 'Pluto': (190, 5)}
J2000 = FLAGS | swisseph.FLG_EQUATORIAL | swisseph.FLG_J2000 | swisseph.FLG_NONUT


def _months(a, b, zone_h):
    """[a, b] 里每个月一号零点(给定时区的钟面;1582-10-04 及以前按儒略历)。"""
    y, m = (int(v) for v in civil(a, zone_h)[0].split('-')[:2])
    while True:
        m += 1
        if m > 12:
            y, m = y + 1, 1
        cal = swisseph.GREG_CAL if (y, m) >= (1582, 11) else swisseph.JUL_CAL
        t = swisseph.julday(y, m, 1, 0.0, cal) - zone_h / 24.0
        if t > b:
            return
        yield t


def sky_path(name, jd, zone):
    """rows = [[jd, 赤经, 赤纬, 逆行 1 / 顺行 0], …](J2000,转向处正好有一格);marks = 每月一号与两种转向,带日期。"""
    half, step = PATH_SPAN[name]
    body = swisseph.PLUTO if name == 'Pluto' else PLANETS[name]
    zone_h = zone_hours(zone)
    speed = lambda t: _pos(t, body)[3]
    n = int(math.ceil(half / step))
    grid = [jd + i * step for i in range(-n, n + 1)]
    v = [speed(t) for t in grid]
    # 转向的一刻速度几乎是平的,差一丝浮点噪声就挪一两秒:取到千分之一天(界面只写到日子)
    turns = [(round(_bisect(speed, grid[i], grid[i + 1]), 3), 'retrograde' if v[i] > 0 else 'direct')
             for i in range(len(grid) - 1) if (v[i] > 0) != (v[i + 1] > 0)]
    at = lambda t: [round(x, 5) for x in swisseph.calc_ut(t, body, J2000)[0][:2]]
    rows = [[t] + at(t) + [1 if s < 0 else 0] for t, s in zip(grid, v)] + [[t] + at(t) + [1 if k == 'retrograde' else 0] for t, k in turns]
    marks = [(t, 'month') for t in _months(grid[0], grid[-1], zone_h)] + turns
    return {'body': name, 'jd': jd, 'half': n * step, 'rows': sorted(rows),
            'marks': [{'jd': t, 'kind': k, 'ra': p[0], 'decl': p[1], 'date': civil(t + (MINUTE if k == 'month' else 0), zone_h)[0]}
                      for t, k in sorted(marks) for p in (at(t),)]}


class SkyEventsSrv:
    def path(self):
        d = cherrypy.request.json
        return json.dumps(sky_path(d['body'], float(d['jd']), d['zone']))

    def eclipse(self):
        d = cherrypy.request.json
        return json.dumps(eclipse_track(float(d['jd']), d['lat'], d['lon']))

    def index(self):
        d = cherrypy.request.json
        try:
            return json.dumps({'cat': d['cat'], 'events': events(d['cat'], float(d['jd']), d['zone'], d['lat'], d['lon'],
                                                                  d.get('back'), d.get('count', 10))})
        except swisseph.Error as e:   # 出了星历覆盖的年代
            return json.dumps({'cat': d['cat'], 'events': [], 'end': True, 'reason': str(e)[:200]})
