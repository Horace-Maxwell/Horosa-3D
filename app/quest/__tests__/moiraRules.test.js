// 七政判读规则(神煞、化曜、虚实、庙旺)的移植:逐例逐项对桌面版的 Java。
// 标准答案 helpers/moiraAnswers.json.br:把桌面版的 QizhengMoiraRuleService 与 OnlyFourColumns 单独编译了跑出来的,81 例盘 + 209 组四柱
//   (公元 1300–2100;昼夜、闰月、节气前后、子时前后、日界两档、各宿度制、命度与身宫取法、没有流年盘)。
// 重跑的办法:用桌面版自带的 JDK,-sourcepath 指 astrostudysrv 下 astrostudycn、astrostudy、basecomm、boundless、image 五个 src/main/java,-cp 用它的 BOOT-INF/lib,
//   编 QizhengMoiraRuleService 与 OnlyFourColumns,再写个小 main 逐例调 analyze。规则不连别的服务;四柱要问排盘服务的 /jieqi/*、/jdn/date(环境变量 HOROSA_CHART_PORT)。
//   跑的时候把 HOME 指到临时目录、关掉 paramhash 缓存,别写进桌面版的日志与缓存里。
// 桌面版改了规则,这里会在「指纹」那条红:重新跑答案、对过了,再换指纹。
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import crypto from 'crypto';
import PROP from '../xr/flat/moiraProp.json';
import { moiraRules, withNongli } from '../xr/flat/moiraRules';
import { buildLocalNongliLite } from '../../utils/baziLunarLocal';
import { godsFromRuleHits, longLifeCharFor } from '../../components/guolao/moiraWheel/gods';
import { weakSolidRowForZi, signTooltip, objectTooltip } from '../../components/guolao/moiraWheel/stellar';

const PACK = JSON.parse(zlib.brotliDecompressSync(fs.readFileSync(path.join(__dirname, 'helpers/moiraAnswers.json.br'))).toString('utf8'));
const CN = path.resolve(__dirname, '../../../../astrostudysrv/astrostudycn/src/main'), HAVE = fs.existsSync(CN), onTree = HAVE ? test : test.skip;
const java = (name)=>fs.readFileSync(path.join(CN, 'java/spacex/astrostudycn/service', `${name}.java`), 'utf8');
const KEYS = ['year', 'month', 'day', 'time'];

const chartOf = ({ coord, objects }, pillars)=>({ chart: {
	displayCoord: coord,
	objects: objects.map(([k, sign, lon, ra, lonspeed, su28, house])=>({ id: PACK.ids[k], sign, lon, ra, lonspeed, su28, house })),
	nongli: { bazi: Object.fromEntries(KEYS.map((k, i)=>[k, { ganzi: pillars.substr(i * 2, 2), stem: { cell: pillars[i * 2] }, branch: { cell: pillars[i * 2 + 1] } }])) },
} });
const inputOf = (c)=>({ chartObj: chartOf(c.chart, c.pillars), params: c.params, transitChartObj: c.transitChart ? chartOf(c.transitChart, c.transitPillars) : null, transitParams: c.transitParams || null });
// 答案里去掉了重复的几列(goodGods 就是 gods,流年那圈的 taisuiGods 也是),补回来
const gods = (rows, now)=>rows.map((r)=>({ ...r, goodGods: r.gods, neutralGods: [], badGods: [], taisuiGods: now ? r.gods : [] }));
const wantOf = (i)=>{
	const c = PACK.cases[i], w = Object.fromEntries(Object.keys(PACK.want).map((k)=>[k, PACK.want[k][i]]));
	return { ...w, godHits: gods(w.godHits, false), transitGodHits: gods(w.transitGodHits, true), params: c.params, transitParams: c.transitParams || {} };
};
const pillarsOf = (lite)=>KEYS.map((k)=>lite.bazi.fourColumns[k].ganzi).join('');

test('81 例逐项与 Java 相同,一个键不多、一个键不少,也不动传进来的盘', ()=>{
	expect(PACK.cases.length).toBeGreaterThanOrEqual(60);
	PACK.cases.forEach((c, i)=>{
		const input = inputOf(c), was = JSON.stringify(input), got = moiraRules(input);
		expect({ id: c.id, ...got }).toStrictEqual({ id: c.id, ...wantOf(i) });
		expect(JSON.stringify(input)).toBe(was);
	});
});

test('题目铺得够开:十个年干、十二个月支、昼夜、两种仪制都有', ()=>{
	const set = (f)=>new Set(PACK.cases.map(f)).size;
	expect([set((c)=>c.pillars[0]), set((c)=>c.pillars[3]), set((c)=>c.chart.coord)]).toEqual([10, 12, 2]);
	const hours = PACK.cases.map((c)=>Number(c.params.time.slice(0, 2)));
	expect(hours.some((h)=>h >= 6 && h < 18) && hours.some((h)=>h < 6) && hours.some((h)=>h >= 18)).toBe(true);
	const years = PACK.cases.map((c)=>Number(c.params.date.slice(0, 4)));
	expect([Math.min(...years), Math.max(...years)]).toEqual([1300, 2100]);
});

test('本地四柱(真太阳时)与 Java 的 OnlyFourColumns 相同:闰月、交节、子时、日界两档、各时区', ()=>{
	const bad = PACK.pillars.filter(([date, time, zone, lat, lon, after23NewDay, lateZiHourUseNextDay, want])=>pillarsOf(buildLocalNongliLite({ date, time, zone, lat, lon, ad: 1, after23NewDay, lateZiHourUseNextDay, timeAlg: 0 })) !== want);
	expect(PACK.pillars.length).toBeGreaterThan(200);
	expect(bad).toEqual([]);
});

test('不给 timeAlg: 0 就是按钟表时起时柱 —— 乌鲁木齐正午,差一个时辰', ()=>{
	const at = { date: '2001/01/01', time: '12:10:00', zone: '+08:00', lat: '43n48', lon: '87e36', ad: 1, after23NewDay: 1, lateZiHourUseNextDay: 1 };
	expect(pillarsOf(buildLocalNongliLite({ ...at, timeAlg: 0 })).slice(-1)).toBe('巳');
	expect(pillarsOf(buildLocalNongliLite(at)).slice(-1)).toBe('午');
});

test('挂四柱不改原来那份盘;挂上本地四柱,结果与挂 Java 四柱的一样', ()=>{
	const i = PACK.cases.findIndex((c)=>c.id.startsWith('bare')), c = PACK.cases[i], raw = inputOf(c).chartObj;
	delete raw.chart.nongli;
	const was = JSON.stringify(raw), root = withNongli(raw, buildLocalNongliLite({ ...c.params, timeAlg: 0 }));
	expect(JSON.stringify(raw)).toBe(was);
	expect(root.chart.nongli.birth).toMatch(/^1990-05-17 /);
	expect(moiraRules({ chartObj: root, params: c.params })).toStrictEqual(wantOf(i));
});

test('圆盘组件照原来的读法读得通:两圈神煞、十二长生、虚实、悬浮文字', ()=>{
	const c = PACK.cases.find((x)=>x.transitChart), { chartObj, ...rest } = inputOf(c), rules = moiraRules({ chartObj, ...rest });
	['子', '午'].forEach((zi)=>{
		expect(godsFromRuleHits(rules, zi, 'birth').length).toBeGreaterThan(3);
		expect(godsFromRuleHits(rules, zi, 'transit').length).toBeGreaterThan(3);
		expect(longLifeCharFor(rules, zi, 'birth')).toMatch(/^.{1,2}$/);
		expect(longLifeCharFor(rules, zi, 'transit')).toMatch(/^.{1,2}$/);
		expect(weakSolidRowForZi(rules, zi).zi).toBe(zi);
		expect(signTooltip(zi, '命宫', '', rules, [])).toMatch(/命曜：.+\n虚实：/);
	});
	const sun = chartObj.chart.objects.find((o)=>o.id === 'Sun');
	expect(objectTooltip({ id: 'Sun', label: '日', degree: sun.ra, obj: sun }, 'birth', rules, null)).toMatch(/化曜：[\s\S]+庙旺：/);
});

test('缺东西时不出错:没有四柱按年份顶年柱;没有盘就报', ()=>{
	const chartObj = { chart: { objects: [{ id: 'Asc', lon: 5, ra: 5, sign: 'Aries' }] } };
	const r = moiraRules({ chartObj, params: { date: '1984/06/01', time: '12:00:00' } });
	expect(r.yearStars.birth.yearPole).toBe('甲子');
	expect(r.planets).toEqual([]);
	expect(moiraRules({ chartObj, params: { date: '-7040/01/01' } }).yearStars.birth.yearPole).toBe('庚子');
	expect(()=>moiraRules({})).toThrow('miss.qizheng.chartObj');
});

test('单次几毫秒以内(头一次要把规则表拆开,不算)', ()=>{
	const input = inputOf(PACK.cases[0]), ms = [];
	for(let i = 0; i < 40; i++){ const t = performance.now(); moiraRules(input); ms.push(performance.now() - t); }
	expect(ms.sort((a, b)=>a - b)[20]).toBeLessThan(5);
});

/* ---- 桌面版那边改了没有 ---- */

test('规则表写明出处与许可', ()=>{
	expect(PROP.source).toMatch(/Moira.+Copyright \(C\) 2004-2015 At Home Projects/);
	expect(PROP.license).toBe('GPL-2.0-or-later');
	expect(PROP.changes).toMatch(/make_moira_prop/);
});

onTree('规则表与桌面版的 moira_s.prop 逐条相同,该有的一条不缺(不同就重跑 scripts/make_moira_prop.mjs)', ()=>{
	const bytes = fs.readFileSync(path.join(CN, 'resources/moira/moira_s.prop')), raw = {};
	for(let i = 0; i + 1 < bytes.length; i += 2){ const b = bytes[i]; bytes[i] = bytes[i + 1]; bytes[i + 1] = b; }
	bytes.toString('utf16le').split(/\r?\n/).forEach((l)=>{ const s = l.trim(), i = s.indexOf('='); if(i > 0 && s[0] !== '#'){ raw[s.slice(0, i).trim()] = s.slice(i + 1).trim().replace(/^"(.*)"$/, '$1'); } });
	const same = (s)=>s.replace(/,\s+/g, ',');
	expect(Object.keys(PROP.rules).filter((k)=>same(PROP.rules[k]) !== same(raw[k] || '')) ).toEqual([]);
	const G = PROP.rules.birth_year_names.split(','), stems = '甲乙丙丁戊己庚辛壬癸'.split(''), zhi = '子丑寅卯辰巳午未申酉戌亥'.split('');
	const need = [...G, ...G.map((g)=>`干支${g}`), ...stems.flatMap((s)=>['天干', '卦气', '职元', '局主', '天经', '天元', '地元', '人元'].map((k)=>k + s)),
		...zhi.flatMap((b)=>[`地支${b}`, `月支${b}`, ...zhi.map((h)=>`月时${b}${h}`)]), ...'日月金木水火土计罗炁孛'.split('').map((p)=>`星辰${p}`)].filter((k)=>raw[k] !== undefined);
	expect(need.filter((k)=>!(k in PROP.rules))).toEqual([]);
	// 神煞带出来的神煞:名字在原表里另有一行「逗号隔开的名字」的,都得带上
	const names = need.filter((k)=>/^(干支|天干|地支|月支|月时)/.test(k)).flatMap((k)=>raw[k].split(',').map((s)=>s.trim().slice(2)));
	for(let i = 0; i < names.length; i++){ const v = raw[names[i]]; if(v && !/^[+-]|[:[]/.test(v)){ expect(PROP.rules).toHaveProperty([names[i]]); v.split(',').forEach((s)=>{ if(!names.includes(s.trim())){ names.push(s.trim()); } }); } }
});

onTree('Java 那边的规则没有变(指纹不看注释与空白)。红了:重跑标准答案、对过,再换这里的指纹', ()=>{
	const bare = (s)=>s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '').replace(/\s+/g, ''), sha = (s)=>crypto.createHash('sha1').update(bare(s)).digest('hex').slice(0, 12);
	const service = java('QizhengMoiraRuleService'), body = (name)=>{ const at = service.search(new RegExp(`(private|public)[^\\n;=]* ${name}\\(`)), end = service.indexOf('\n\t}\n', at); expect(at).toBeGreaterThan(0); return service.slice(at, end); };
	const used = ['analyzeInner', 'yearStars', 'buildMoiraHouses', 'buildPlanetRows', 'point', 'dignity', 'firstPresent', 'lifeMode', 'lifeModeName', 'bodyMode', 'guolaoHourBranch', 'position', 'moiraHouseIndex', 'houseLabel', 'degreeText', 'signIndex', 'round', 'num', 'str'];
	expect({ engine: sha(java('MoiraPropRuleEngine')), tables: sha(service.slice(service.indexOf('SIGN_IDS ='), service.indexOf('GOOD_GODS.addAll'))), service: sha(used.map(body).join('\n')) }).toEqual({ engine: 'e728a6f2de70', tables: 'ff25bb010273', service: '3d7c173b0416' });
});
