// 天文馆在沉浸面板上的选项:图层、预设、星等、播放档。键、分组、中文名与缺省一律取自桌面版 sky/settings.js(改了那边这里跟着变),
// 英文名都在 EN 一张表里。面板的格子窄,英文用短写法;没写到的键照中文名给,测试会指出来。
import { LAYER_GROUPS, PRESETS, SPEEDS, STAR_LIMIT_MIN, STAR_LIMIT_MAX, presetOf } from '../../components/planetarium/sky/settings';
import { L } from '../questI18n';
import { backwards } from '../xr/homePage';

const EN = {
	group: { sky: 'Sky', things: 'Objects', chart: 'Astrology', west: 'Western', east: 'Chinese', rings: 'Circles', grids: 'Grids', scales: 'Scales' },
	layer: {
		atmosphere: 'Atmosphere', ground: 'Ground', milkyWay: 'Milky Way', photos: 'Photos',
		stars: 'Stars', starNames: 'Star names', bodies: 'Solar System', minorPlanets: 'Asteroids', comets: 'Comets', dso: 'Deep sky', surfaceNames: 'Surface names', planetTrails: 'Planet trails', analemma: 'Analemma',
		zodiacSectors: 'Zodiac signs', houses: 'Houses', signDegrees: 'Sign degrees', nodes: 'Lunar nodes',
		constellationLines: 'Lines', constellationNames: 'Names', figures: 'Pictures', constellationBounds: 'Boundaries',
		xingguan: 'All figures', su28: '28 Mansions', su28Sectors: 'Mansion sectors', threeEnclosures: 'Enclosures', beidou: 'Big Dipper',
		horizon: 'Horizon', meridian: 'Meridian', equator: 'Equator', ecliptic: 'Ecliptic', galacticEquator: 'Galactic equator', poles: 'Poles and zenith', eclipticPoles: 'Ecliptic poles', galacticPoles: 'Galactic poles', precessionCircle: 'Precession circle',
		horizontalGrid: 'Alt-az', equatorialGrid: 'Equatorial', eclipticGrid: 'Ecliptic', su28Grid: 'Mansion', galacticGrid: 'Galactic', coordLabels: 'Numbers',
		azimuthScale: 'Azimuth', altitudeScale: 'Altitude', raHourScale: 'RA hours', eclipticDegreeScale: 'Ecliptic', galacticScale: 'Galactic',
	},
	preset: { astro: 'Astrology', night: 'Naked eye', west: 'Western', east: 'Chinese', chart: 'Coordinates', plain: 'Stars only' },
};
// 「显示」底下几小页各放哪几组:天空、星座、圈与网格、字与刻度
const PAGE = { sky: 'show', things: 'show', west: 'marks', east: 'marks', chart: 'marks', rings: 'circles', grids: 'circles', scales: 'text' };
const ORDER = ['sky', 'things', 'west', 'east', 'chart', 'rings', 'grids', 'scales'];      // 天文馆看的是天:占星那几层排在星座与星官后头

export const XR_LAYER_GROUPS = LAYER_GROUPS.map((g)=>({
	id: g.id, page: PAGE[g.id] || 'marks', label: [g.title, EN.group[g.id] || g.title],
	chips: g.layers.map(([k, zh])=>[k, zh, EN.layer[k] || zh]),
}));
// 「真实大小」= 桌面版「日月画大一点」的反面,同一项设置
export const layerGroups = (item, trueSize)=>XR_LAYER_GROUPS.slice().sort((a, b)=>ORDER.indexOf(a.id) - ORDER.indexOf(b.id)).map((g)=>({
	page: g.page, label: L(g.label[0], g.label[1]),
	items: [...g.chips.map(item), ...(g.id === 'sky' ? [{ id: 'toggle:trueSize', label: L('真实大小', 'True size'), on: !!trueSize }] : [])],
}));

// 画到多暗的星:桌面版是一根拖杆,这里整数等一格一档,后面一格「+0.5」再加半等(十三档排开要两行,英文界面装不下)。
// 关着恒星时没有哪一档算亮着,点一档就把恒星也打开
export const XR_MAG_STEPS = Array.from({ length: STAR_LIMIT_MAX - STAR_LIMIT_MIN + 1 }, (_, i)=>STAR_LIMIT_MIN + i);
export const magItems = (limit, starsOn = true)=>{
	const near = Math.max(STAR_LIMIT_MIN, Math.min(STAR_LIMIT_MAX, Math.round(Number(limit) * 2) / 2)) || STAR_LIMIT_MIN, whole = Math.floor(near), half = near !== whole;
	return [
		...XR_MAG_STEPS.map((v)=>({ id: `mag:${v}`, label: `${v}`, active: !!starsOn && v === whole })),
		// 加上了就再点一下去掉:写成 6.0,同「6 等」那颗的编号分得开
		{ id: `mag:${(half ? whole : Math.min(STAR_LIMIT_MAX, whole + 0.5)).toFixed(1)}`, label: '+0.5', active: !!starsOn && half, ...(whole >= STAR_LIMIT_MAX ? { off: true } : {}) },
	];
};

export const presetItems = (layers = null)=>{
	const now = layers ? presetOf(layers) : '';
	return PRESETS.map((p)=>({ id: `preset:${p.id}`, label: L(p.title, EN.preset[p.id] || p.title), active: p.id === now }));
};
export const presetLayers = (id)=>{ const p = PRESETS.find((x)=>x.id === id); return p ? { ...p.layers } : null; };

// ---------- 播放 ----------
// 档位的数值 = 比真实快多少倍;正反两向共用,往回走由「倒退」一格管
export const DAY = 86400;
export const DAY_STEP_SPEED = 430820;      // 一天一步:每 0.2 秒过一个恒星日(86164 秒),星空不动,只有日月行星在走
const speedOf = (i)=>Math.round(SPEEDS[i][0] * DAY);
// 每一档:[倍数, 面板「每秒走」那一排上的短写法, 一整句]。一秒三小时以上的几档接桌面版的;桌面版以后多出来的档照它自己的话写
const WORDS = {
	0: ['暂停', 'Pause', '时间停着', 'Time is stopped'], 1: ['实时', '1×', '和真实时间一样快', 'Real time'], 60: ['1分', '1 min', '每秒走 1 分钟', '1 minute per second'], 600: ['10分', '10 min', '每秒走 10 分钟', '10 minutes per second'],
	3600: ['1时', '1 h', '每秒走 1 小时', '1 hour per second'], 10000: ['3时', '3 h', '每秒走 3 小时', '3 hours per second'], [DAY_STEP_SPEED]: ['一天一步', 'Day by day', '一天一步', 'Day by day'],
	[DAY]: ['1天', '1 day', '每秒走 1 天', '1 day per second'], [DAY * 7]: ['1周', '1 wk', '每秒走 1 周', '1 week per second'], [DAY * 30]: ['1月', '1 mo', '每秒走 1 个月', '1 month per second'], [DAY * 365]: ['1年', '1 yr', '每秒走 1 年', '1 year per second'],
};
const COARSE = SPEEDS.map((s, i)=>[speedOf(i), s[1]]).filter(([v])=>v > 3600);
const PLAY = [[0], [1], [60], [600], [3600], ...COARSE.filter(([v])=>v < DAY), [DAY_STEP_SPEED], ...COARSE.filter(([v])=>v >= DAY)].map(([v, text])=>[v, ...(WORDS[v] || [text, text, text, text])]);
export const PLAY_SPEEDS = PLAY.map(([v])=>v);
// value 带正负号(0 = 停着);back = 倒退开着
export const playItems = (value = 0, back = value < 0)=>[
	...PLAY.map(([v, zh, en])=>({ id: `play:${v}`, label: L(zh, en), active: Math.abs(value) === v })),
	{ id: 'play:back', label: L('倒着走', 'Backwards'), active: !!back },
];
// 单子里没有的快慢(平面上还有 360、1000 倍两档):照数写,不是整的写「约」
const UNITS = [[DAY, '天', 'day', 'days'], [3600, '小时', 'hour', 'h'], [60, '分钟', 'minute', 'min'], [1, '秒', 'second', 'sec']];      // 带「About」的英文写短的那种,播放那一颗里才写得下
const paceOf = (v)=>{
	const [size, zh, en, brief] = UNITS.find(([s])=>v >= s) || UNITS[3], n = Math.round(v / size), near = Math.abs(v / size - n) > 1e-6;
	return L(`每秒走${near ? '约' : ''} ${n} ${zh}`, near ? `About ${n} ${brief} per second` : `${n} ${en}${n === 1 ? '' : 's'} per second`);
};
/** 走多快写成一句话(首页的播放、标题后面)。back = 倒着走 */
export const speedWords = (value, back = false)=>{
	const n = Math.abs(Number(value) || 0), w = PLAY.find(([v])=>v === n), text = w ? L(w[3], w[4]) : paceOf(n);
	return back && n ? backwards(text) : text;
};
// 倍数 → 桌面版的流速档(页面按档位决定要不要取宫头、算升落):取比例上最近的一档,一样近取慢的
export function levelOf(value){
	const v = Math.abs(Number(value) || 0);
	if(!v){ return 0; }
	let best = 0;
	SPEEDS.forEach((_, i)=>{ if(Math.abs(Math.log(speedOf(i) / v)) < Math.abs(Math.log(speedOf(best) / v)) - 1e-9){ best = i; } });
	return (best + 1) * Math.sign(value);
}
export const speedOfLevel = (level)=>(level ? speedOf(Math.min(SPEEDS.length, Math.abs(level)) - 1) * Math.sign(level) : 0);
