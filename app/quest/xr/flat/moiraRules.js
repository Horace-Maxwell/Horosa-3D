// 七政圆盘上的判读规则:两圈神煞(本命、流年)、化曜、十二宫虚实、行星庙旺、命身度。纯计算,不碰页面。
// 桌面版这一层在 Java 服务里(MoiraPropRuleEngine 与 QizhengMoiraRuleService),头显里没有,照原样搬过来;
// 规则表是 moiraProp.json(scripts/make_moira_prop.mjs 从桌面版那份 moira_s.prop 里挑出来的,改表去那边改)。
// 与 Java 逐项对过(moiraRules.test.js 里带着标准答案),所以下面有几处看着绕的写法是跟着它走的,别顺手「改好」。
//
//   moiraRules({ chartObj, params, transitChartObj, transitParams })
//       四样与桌面版发给 /qizheng/moira 的相同;chartObj 要先换好罗计(applyGuolaoNodeMode)、挂上四柱(withNongli)。
//       没有流年盘就不给(两圈都按本命算,流年那圈没有卦气)。
//       返回也与它同形。没有的几样:格局(patterns、patternHints、summary、snapshot、style…,盘上不画)与 nativeRules(桌面版界面没人读)。
//   withNongli(chartObj, lite)   lite = buildLocalNongliLite 的结果。**要给它 timeAlg: 0**(真太阳时,与桌面版服务层同),不给就按钟表时起时柱
//       本地四柱与服务层的口径一样(日界、晚子时、真太阳时都对过)。只有恰好卡在界线上那几秒会差一格:两边推地球自转变慢用的式子不同 ——
//       真太阳时在 1600 年以前差一秒;交节在 1550–2050 年差三十几秒以内,1300–1500 年差一分半到两分半,2100 年前后差一分半。
import PROP from './moiraProp.json';

const SIGN_IDS = ['Aries', 'Taurus', 'Gemini', 'Cancer', 'Leo', 'Virgo', 'Libra', 'Scorpio', 'Sagittarius', 'Capricorn', 'Aquarius', 'Pisces'];
const SIGN_NAMES = ['白羊', '金牛', '双子', '巨蟹', '狮子', '处女', '天秤', '天蝎', '射手', '摩羯', '水瓶', '双鱼'];
const SIGN_ZI = ['戌', '酉', '申', '未', '午', '巳', '辰', '卯', '寅', '丑', '子', '亥'];
const SIGN_AREAS = ['降娄', '大梁', '实沉', '鹑首', '鹑火', '鹑尾', '寿星', '大火', '析木', '星纪', '玄枵', '娵訾'];
const HOUSES = ['命宫', '财帛', '兄弟', '田宅', '男女', '奴仆', '夫妻', '疾厄', '迁移', '官禄', '福德', '相貌'];
const STAR_HOUSES = ['命宫', '相貌', '福德', '官禄', '迁移', '疾厄', '夫妻', '奴仆', '男女', '田宅', '兄弟', '财帛'];
const PILLARS = [['year', '年'], ['month', '月'], ['day', '日'], ['time', '时']];
const STEMS = '甲乙丙丁戊己庚辛壬癸', BRANCHES = '子丑寅卯辰巳午未申酉戌亥';
const PLANETS = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'North Node', 'South Node', 'Purple Clouds', 'Dark Moon'];
const CN = { Sun: '日', Moon: '月', Mercury: '水', Venus: '金', Mars: '火', Jupiter: '木', Saturn: '土', 'North Node': '罗', 'South Node': '计', 'Purple Clouds': '炁', 'Dark Moon': '孛' };
const PLANET_CN = ['日', '月', '金', '木', '水', '火', '土', '计', '罗', '炁', '孛'];
const ID_OF = Object.fromEntries(Object.keys(CN).map((id)=>[CN[id], id]));
// 各宫的垣主、殿主、失垣、落陷,次序同 SIGN_IDS;空 = 没有
const DIGNITY = [
	['入垣', ['Mars', 'Venus', 'Mercury', 'Moon', 'Sun', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Saturn', 'Jupiter']],
	['升殿', ['Sun', 'Moon', '', 'Jupiter', '', 'Mercury', 'Saturn', '', '', 'Mars', '', 'Venus']],
	['失垣', ['Venus', 'Mars', 'Jupiter', 'Saturn', 'Saturn', 'Jupiter', 'Mars', 'Venus', 'Mercury', 'Moon', 'Sun', 'Mercury']],
	['落陷', ['Saturn', '', '', '', '', 'Venus', 'Sun', 'Moon', '', 'Jupiter', '', 'Mercury']],
];
const LIFE_NAMES = { asc: '占星上升', yumao: '日出安命', cotrans: '赤黄转换', gumao: '遇卯安命(古法)' };

const wrap = (v, n)=>((v % n) + n) % n;
const norm = (v)=>{ const d = v % 360; return d < 0 ? d + 360 : d; };
const signOf = (lon)=>wrap(Math.floor(norm(lon) / 30), 12);
const round = (v, k)=>Math.round(v * k) / k + 0;          // + 0:负零写成 0
const mapOf = (o)=>(o && typeof o === 'object' && !Array.isArray(o) ? o : {});
const listOf = (o)=>(Array.isArray(o) ? o : []);
const str = (o, def = '')=>(o === null || o === undefined ? def : `${o}`);
const num = (o)=>{ const v = typeof o === 'number' ? o : (typeof o === 'string' && o.trim() ? Number(o) : NaN); return Number.isFinite(v) ? v : 0; };
const has = (o, k)=>Object.prototype.hasOwnProperty.call(o, k);
const isZhi = (s)=>s.length === 1 && BRANCHES.includes(s);
const hourOf = (time)=>{ const h = str(time).split(':')[0]; return /^[+-]?\d+$/.test(h) ? Number(h) : 12; };

/* ---- 规则表 ---- */

const RAW = PROP.rules;
const LISTS = new Map();
/** 表里的一行 → 逗号隔开的几项。解析一次就记住 */
function list(key){
	let a = LISTS.get(key);
	if(!a){ LISTS.set(key, a = has(RAW, key) ? RAW[key].split(',').map((s)=>s.trim()).filter(Boolean) : []); }
	return a;
}
/** 「子:水, 丑:土」这样的一行里查一个字 */
function lookup(key, zi){
	const hit = zi && list(key).find((s)=>s.startsWith(`${zi}:`));
	return hit ? hit.slice(zi.length + 1) : '';
}
const poleIndex = (pole)=>list('birth_year_names').indexOf(pole);
/** 年干支 → 第 order 位(90 起)是哪颗星 */
function yearStar(year, order){
	const seq = list('year_star_seq'), n = order - Number(list('year_star_range')[0]);
	return year < 0 || n < 0 ? '' : seq[(year + n) % seq.length];
}

/* ---- 四柱 ---- */

function pole(one){
	const text = str(one.text) || str(one.name) || str(one.value) || (str(mapOf(one.stem).cell) + str(mapOf(one.branch).cell));
	return list('birth_year_names').find((p)=>text.includes(p)) || '';
}
function polesOf(chartObj, params){
	const own = mapOf(mapOf(mapOf(chartObj.chart).nongli).bazi), bazi = Object.keys(own).length ? own : mapOf(mapOf(chartObj.nongli).bazi);
	const poles = PILLARS.map(([k])=>pole(mapOf(bazi[k])));
	if(!poles[0]){      // 没挂四柱:年柱按日期里的年份顶上(历史纪年,没有公元 0 年;认不出当 2000)
		const m = str(params.date).trim().match(/^(-?)(\d+)(?=[-/ T]|$)/), y = m && Number(m[2]) ? Number(m[1] + m[2]) : 2000;
		poles[0] = list('birth_year_names')[wrap(y - 1984, 60)];
	}
	return poles;
}

/* ---- 化曜:天禄至天权 ---- */

/** 模板里的两位数字逐个换成星。只换第一处,与 Java 的 replaceFirst 同 */
function yearInfo(poles, birth, life){
	const year = poleIndex(poles[0]), stem = poles[0][0] || '', zi = SIGN_ZI[life], first = (s, mark, v)=>(v ? s.replace(mark, ()=>v) : s);
	let s = RAW[birth ? 'birth_year_info' : 'current_year_info'];
	list(poles[0]).forEach((v, i)=>{ s = first(s, `${i + 1}`.padStart(2, '0'), v); });
	const wife = list('wife_signs');
	s = first(s, '00', birth ? wife[wrap(life - Number(RAW.birth_wife_sign), wife.length)] : ' ');
	if(birth){
		const each = (names, marks, valueOf)=>list(names).forEach((k, i)=>{ s = first(s, list(marks)[i], valueOf(k)); });
		each('month_key_seq', 'month_index_seq', (k)=>lookup(k, (poles[1] || '')[1]));
		const [earth, mark] = list('year_birth_earth_key');
		s = first(s, mark, lookup(earth, zi));
		each('sky_key_seq', 'sky_index_seq', (k)=>lookup(k + stem, zi));
		each('power_key', 'power_index', (k)=>lookup(k, stem));
	}
	const [from, to] = list('year_star_range').map(Number);
	for(let i = from; i < to; i++){ s = s.split(`${i}`).join(yearStar(year, i)); }
	return s;
}
function yearStarsOf(poles, birth, life){
	const groups = [], of = Object.fromEntries(PLANET_CN.map((p)=>[p, []]));
	yearInfo(poles, birth, life).replace(/\$/g, '').split('|').forEach((part)=>{
		const items = part.split('%').map((t)=>t.trim().match(/^([^︵]+)︵([^︶]*)︶/)).filter(Boolean).map((m)=>({ name: m[1].trim(), star: m[2].trim() }));
		if(items.length){ groups.push({ main: items[0].name, mainStar: items[0].star, items }); }
		items.forEach(({ name, star })=>{ if(of[star] && !of[star].includes(name)){ of[star].push(name); } });
	});
	const ten = list('ten_god_list_org');
	return {
		yearPole: poles[0], yearStar: yearStar(poleIndex(poles[0]), Number(list('year_star_range')[0])), groups,
		planetRows: PLANET_CN.map((star)=>({ star, changeTo: of[star].find((n)=>ten.includes(n)) || '', items: of[star] })),
	};
}
/** 十二宫各归哪颗命曜 */
function yearSignRows(poles, birth, life){
	const year = poleIndex(poles[0]);
	return list('birth_year_signs').map((name, i)=>{
		const [code, shortName, quality] = list(name + RAW.year_sign_key), k = wrap(life - i, 12);
		return { name, star: yearStar(year, Number(code)), shortName, quality, zi: SIGN_ZI[k], sign: SIGN_IDS[k], signName: SIGN_NAMES[k], area: SIGN_AREAS[k], mode: birth ? 'birth' : 'current' };
	});
}

/* ---- 虚实 ---- */

function weakSolidOf(poles, life){
	const pillars = poles.map((p, i)=>{
		const n = poleIndex(p), weak = n < 0 ? '' : BRANCHES[wrap(10 - 2 * Math.floor(n / 10) + (n % 2), 12)], solid = p[1] || '';
		return { pillar: PILLARS[i][1], stemBranch: p, weakZi: weak, solidZi: solid, weak, solid };
	});
	const houses = HOUSES.map((house, i)=>{
		const k = wrap(life + i, 12), zi = SIGN_ZI[k], at = (f)=>pillars.filter((p)=>p[f] === zi).map((p)=>p.pillar), weak = at('weak'), solid = at('solid');
		return {
			house, houseIndex: i + 1, zi, signName: SIGN_NAMES[k], area: SIGN_AREAS[k], weakPillars: weak, solidPillars: solid, weak: weak.length > 0, solid: solid.length > 0,
			label: [weak.length ? `虚${weak.join('')}` : '', solid.length ? `实${solid.join('')}` : ''].filter(Boolean).join('、'),
		};
	});
	return { pillars, houses };
}

/* ---- 神煞 ---- */

/** 一个神煞落在一支上;它在表里自己有一行,就把那几个一并带上(一层层找下去) */
function addGod(table, zi, god, seen = new Set()){
	if(!zi || !god){ return; }
	(table[zi] = table[zi] || new Set()).add(god);
	if(seen.has(god)){ return; }
	seen.add(god);
	const more = RAW[god];
	if(more && !/^[+-]|[:[]/.test(more)){ list(god).forEach((g)=>addGod(table, zi, g, seen)); }
}
/** 卦气:白天看日、夜里看月在哪一宫。昼夜照 Java 按钟表的 6 点、18 点分,不看日出 */
function addQi(table, stem, chartObj, params, lonFirst){
	const key = RAW.star_sky_qi_key, start = SIGN_ZI.indexOf(str(RAW[key + stem])[0]), hour = hourOf(params.time);
	const body = bodiesOf(chartObj).find((o)=>str(mapOf(o).id) === (hour >= 6 && hour < 18 ? 'Sun' : 'Moon'));
	if(start < 0 || !body){ return; }
	const value = str(RAW[key + STEMS[wrap(STEMS.indexOf(stem) + wrap(signOf(degreeOf(body, lonFirst)) - start, 12), 10)]]), at = value.indexOf(':');
	if(value.length >= 3 && at > 0){ addGod(table, value[at + 1], key); }
}
function godRows(poles, chartObj, params, now, life, lonFirst){
	const table = {}, [y, m, , t] = poles, add = (key)=>list(key).forEach((s)=>{ const i = s.indexOf(':'); if(i > 0){ addGod(table, s.slice(0, i).trim(), s.slice(i + 1).trim()); } });
	add(RAW.star_sky_earth_key + y);
	add(RAW.star_sky_key + (y[0] || ''));
	add(RAW.star_earth_key + (y[1] || ''));
	add(RAW.star_month_key + (m[1] || ''));
	add(RAW.star_month_hour_key + (m[1] || '') + (t[1] || ''));
	addQi(table, y[0] || '', chartObj, params, lonFirst);
	const order = list(now ? 'now_master_display_list' : 'birth_master_display_list');
	return HOUSES.map((house, i)=>{
		const k = wrap(life + i, 12), zi = SIGN_ZI[k], set = table[zi] || new Set(), gods = [...new Set([...order.filter((g)=>set.has(g)), ...set])];
		return { house, houseIndex: i + 1, zi, signName: SIGN_NAMES[k], area: SIGN_AREAS[k], gods, goodGods: gods, neutralGods: [], badGods: [], taisuiGods: now ? gods : [], source: 'moira_s.prop' };
	});
}

/* ---- 盘上的星 ---- */

const bodiesOf = (chartObj)=>listOf(mapOf(chartObj.chart).objects);
/** 这颗星在盘上的度数:黄仪取黄经,赤仪取赤经(chart.displayCoord 由排盘引擎按宿度制宣告) */
function degreeOf(o, lonFirst){
	if(!o){ return 0; }
	if(lonFirst && has(o, 'lon')){ return norm(num(o.lon)); }
	if(has(o, 'ra')){ return norm(num(o.ra)); }
	if(has(o, 'lon')){ return norm(num(o.lon)); }
	return norm(Math.max(0, SIGN_IDS.indexOf(str(o.sign))) * 30 + num(o.signlon));
}
function degreeText(lon){
	const inSign = lon - signOf(lon) * 30, deg = Math.floor(inSign);
	return `${deg}度${Math.floor((inSign - deg) * 60)}分`;
}
/** 庙旺(殿垣):按黄道上的星座,不跟宿度制走 */
function dignityOf(id, sign){
	const k = SIGN_IDS.indexOf(sign), hit = DIGNITY.find(([, own])=>own[k] === id);
	return hit ? hit[0] : '平';
}
function planetRows(byId, life, lonFirst){
	return PLANETS.filter((id)=>byId[id]).map((id)=>{
		const o = byId[id], lon = degreeOf(o, lonFirst), k = signOf(lon), h = wrap(k - life, 12), sign = str(o.sign, SIGN_IDS[k]);
		return {
			id, name: CN[id], longitude: round(lon, 1e4), degreeText: degreeText(lon), sign, signName: SIGN_NAMES[k], zi: SIGN_ZI[k], su28: str(o.su28),
			speed: round(num(o.lonspeed), 1e6), retrograde: num(o.lonspeed) < 0, moiraHouse: HOUSES[h], moiraHouseIndex: h + 1,
			dignity: dignityOf(id, sign), horosaHouse: str(o.house), kind: PLANETS.indexOf(id) < 7 ? '七政' : '四余',
		};
	});
}
/** 各星在本宫的「垣庙旺乐喜」(规则表里的「星辰」几行) */
function signStatusOf(chartObj, lonFirst){
	return PLANET_CN.map((star)=>[star, bodiesOf(chartObj).find((o)=>str(mapOf(o).id) === ID_OF[star])]).filter(([, o])=>o).map(([star, o])=>{
		const k = signOf(degreeOf(o, lonFirst)), zi = SIGN_ZI[k], statuses = list(RAW.sign_status_key + star).filter((s)=>s.startsWith(`${zi}:`)).map((s)=>s.slice(2));
		return { star, zi, signName: SIGN_NAMES[k], statuses, status: statuses.join('、') };
	});
}

/* ---- 命度、身度 ---- */

const lifeModeOf = (params)=>{ const raw = str(params.guolaoLifeMode, 'asc'); return raw === 'yumao' || raw === 'cotrans' || raw === 'gumao' || isZhi(raw) ? raw : 'asc'; };
function point(label, o, lon, k, life){
	return { label, sourceId: o ? str(o.id) : '', longitude: round(lon, 1e4), degreeText: degreeText(lon), sign: SIGN_IDS[k], signName: SIGN_NAMES[k], zi: SIGN_ZI[k], area: SIGN_AREAS[k], moiraHouse: HOUSES[wrap(k - life, 12)] };
}

/** 见文件头 */
export function moiraRules({ chartObj, params, transitChartObj, transitParams } = {}){
	if(!chartObj || typeof chartObj !== 'object'){ throw new Error('miss.qizheng.chartObj'); }
	const p = mapOf(params), tp = mapOf(transitParams), tChart = mapOf(transitChartObj), chart = mapOf(chartObj.chart), lonFirst = chart.displayCoord === 'ecliptic';
	const byId = {}, first = (...ids)=>byId[ids.find((id)=>byId[id])];
	listOf(chart.objects).forEach((o)=>{ const id = str(mapOf(o).id); if(id){ byId[id] = o; } });

	// 命度:占星上升取上升点,其余几种取法用服务层另算的 LifeMasterDeg74(盘上没有就退回上升点)
	const lifeMode = lifeModeOf(p), lifeObj = lifeMode === 'asc' ? first('Asc', 'LifeMasterDeg74', 'Sun') : first('LifeMasterDeg74', 'Asc', 'Sun');
	const lifeLon = degreeOf(lifeObj, lonFirst), life = signOf(lifeLon);
	// 身度:太阴所在(缺省);逢酉(琴堂)从太阴宫起生时数到酉;或手工指定一支
	const selfObj = first('Moon', 'LifeMasterDeg74', 'Asc'), body = str(p.guolaoBodyMode, 'taiyin');
	let selfLon = degreeOf(selfObj, lonFirst), self = signOf(selfLon);
	if(body === 'youjin'){ self = wrap(self + 9 - wrap(Math.trunc((hourOf(str(p.time, '12').trim()) + 1) / 2), 12), 12); selfLon = self * 30; }
	else if(isZhi(body)){ self = SIGN_ZI.indexOf(body); selfLon = self * 30; }

	const poles = polesOf(chartObj, p), tPoles = polesOf(Object.keys(tChart).length ? tChart : chartObj, tp);
	const lifeModeName = LIFE_NAMES[lifeMode] || `自定命宫·${lifeMode}`;
	return {
		engine: 'moira-prop-native', engineLabel: 'Moira原生规则层', version: 'qizheng-moira-prop-v1', isFallback: false, styleSource: 'moira_s.prop', styleWarning: '',
		lifeMode, lifeModeName, params: p, transitParams: tp,
		anchors: {
			life: point('命度', lifeObj, lifeLon, life, life), self: point('身度', selfObj, selfLon, self, life),
			lifeSignIndex: life, lifeSignName: SIGN_NAMES[life], lifeZi: SIGN_ZI[life], lifeMode, lifeModeName,
		},
		houses: HOUSES.map((name, i)=>{ const k = wrap(life + i, 12); return { index: i + 1, name, moiraStarHouse: STAR_HOUSES[wrap(k + 2, 12)], sign: SIGN_IDS[k], signName: SIGN_NAMES[k], zi: SIGN_ZI[k], area: SIGN_AREAS[k] }; }),
		planets: planetRows(byId, life, lonFirst),
		godHits: godRows(poles, chartObj, p, false, life, lonFirst),
		transitGodHits: godRows(tPoles, tChart, tp, true, life, lonFirst),
		weakSolid: weakSolidOf(poles, life),
		yearStars: {
			birth: yearStarsOf(poles, true, life), transit: yearStarsOf(tPoles, false, life),
			yearStarSeq: list('year_star_seq').slice(), yearStarMap: list('year_star_map').map(Number), tenGodListOrg: list('ten_god_list_org').slice(), tenGodListAlt: list('ten_god_list_alt').slice(),
		},
		natalYearStars: yearSignRows(poles, true, life),
		transitYearStars: yearSignRows(tPoles, false, life),
		signStatus: signStatusOf(chartObj, lonFirst),
	};
}

/** 给盘挂上四柱农历(不改原来那份)。与桌面版服务层挂的同一处:chart.nongli,四柱在 .bazi */
export function withNongli(chartObj, lite){
	const { nongli, fourColumns } = lite.bazi;
	return { ...chartObj, chart: { ...chartObj.chart, nongli: { ...nongli, bazi: fourColumns } } };
}
