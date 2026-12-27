// 沉浸面板的「命盘」页:每个小页两种语言都排得下、不截字;敲日期、选地点、改时区与宫制、起盘、存、载入、删、改名。
import { freshChart, isEdited, reduceChart, chartRows, createChartPage, typeDigit, houseName, zodiacName, FIELDS } from '../xr/chartPage';
import { layoutPanel } from '../xr/xrPanel';
import { cuts, faults } from './helpers/panelInk';
import { validateProfile, zoneForPlace, profileDisplayName, isAutoName, stepProfileTime, TIME_STEPS } from '../questProfile';
import { HOUSE_SYSTEM_OPTIONS, buildZodiacOptions, zodiacSelectValue } from '../../constants/AstroConst';
import { MAX_PROFILES, draftShelf, removeProfile } from '../questStore';
import { setLang } from '../questI18n';

beforeEach(()=>{ setLang('zh'); });
afterAll(()=>{ setLang('en'); });

const BEIJING = { name: '北京', en: 'Beijing', region: '中国', lat: '39n54', lon: '116e24', gpsLat: 39.9042, gpsLon: 116.4074 };
const NEW_YORK = { name: '纽约', en: 'New York', region: '美国', lat: '40n43', lon: '74w00', gpsLat: 40.7128, gpsLon: -74.006 };
const SYDNEY = { name: '悉尼', en: 'Sydney', region: '澳大利亚', lat: '33s52', lon: '151e12', gpsLat: -33.8688, gpsLon: 151.2093 };
const ann = { id: 'a', name: '小安', date: '1990-06-15', time: '08:30:00', zone: '+09:00', zoneAuto: true, place: BEIJING };
const bob = { id: 'b', name: '1985-01-02 纽约', date: '1985-01-02', time: '12:00:00', zone: '-05:00', zoneAuto: true, place: NEW_YORK };
const sue = { id: 's', name: '小苏', date: '1990-01-15', time: '08:30:09', zone: '+11:00', zoneAuto: true, place: SYDNEY };
const NOW = Date.UTC(2026, 11, 22, 4, 5, 6);
const envOf = (o = {})=>({ profile: ann, profiles: [ann, bob], options: { hsys: 1, zodiacal: 0, siderealAyanamsa: '' }, computing: false, failure: '', now: NOW, ...o });
// 一串键走到底;fx 只留最后一下的
const press = (st, env, ...keys)=>keys.reduce((r, k)=>reduceChart(r.st, k, env), { st, fx: [] });
const digits = (text)=>Array.from(text).map((d)=>`n:${d}`);
const letters = (text)=>Array.from(text).map((c)=>`k:${c === ' ' ? 'space' : c}`);
const lay = (st, env = envOf())=>layoutPanel({ title: 'x', modules: [{ id: 'module:a', label: 'x' }], chart: { rows: chartRows(st, env) }, tab: 'chart' });
const mine = (l)=>l.buttons.filter((b)=>b.id.startsWith('chart:'));
const has = (st, id, env)=>mine(lay(st, env)).some((b)=>b.id === `chart:${id}`);
// 这一页说的那句话:头一页写在名字底下,小页写在最底下
const foot = (st, env)=>{ const { labels } = lay(st, env); return st.view === 'main' ? labels.find((l)=>l.size === 36 && (l.soft || l.bad)) : labels.filter((l)=>l.note).pop(); };
// 面板上写着的全部字(按钮上的也算)
const written = (st, env)=>{ const l = lay(st, env); return [...l.labels.map((x)=>x.text), ...l.buttons.flatMap((b)=>[b.label, b.sub])].filter(Boolean); };
const SUBPAGES = ['when', 'place', 'coords', 'zone', 'houses', 'zodiac', 'saved', 'rename'];
const HAN = /[㐀-鿿]/;

describe('版面', ()=>{
	const LONG = { name: '彭水苗族土家族自治县', en: 'Santa Cruz de la Sierra', region: 'BO', gpsLat: -17.8, gpsLon: -163.1, area: { zh: '湘西土家族苗族自治州', en: 'Central African Republic' }, zone: '-04:00' };
	const views = ()=>{
		const e = envOf(), many = Array.from({ length: 9 }, (_, i)=>({ ...bob, id: `m${i}`, name: '' , place: { ...NEW_YORK, gpsLat: 40 + i } })), out = [];
		const put = (tag, st, env = e)=>out.push([tag, st, env]);
		put('main', freshChart());
		SUBPAGES.forEach((v)=>put(v, press(freshChart(), e, v).st));
		put('main 改到一半', press(freshChart(), e, 'when', 'step:1', 'back').st);
		put('main 没存过', freshChart(), envOf({ profiles: [] }));
		put('main 日期不对', press(freshChart(), e, 'when', 'f:month', ...digits('02'), ...digits('31'), 'back').st);
		put('main 西边的盘', freshChart(), envOf({ profile: { ...bob, zoneAuto: false }, options: { hsys: 8, zodiacal: 1, siderealAyanamsa: 'galcent_cochrane' } }));
		put('main 出错', freshChart(), envOf({ failure: 'x' })); put('main 在算', freshChart(), envOf({ computing: true }));
		put('when 敲到一半', press(freshChart(), e, 'when', ...digits('19')).st);
		put('when 敲不进', press(freshChart(), e, 'when', 'n:9').st);
		put('when 填好了', press(freshChart(), e, 'when', 'f:minute', ...digits('07')).st);
		put('when 秒', press(freshChart(), e, 'when', 'f:second', 'n:9').st);
		// 南纬的盘多一颗;写得最长的坐标、带秒的时刻也放得下
		const south = envOf({ profile: sue, profiles: [sue] }), bare = envOf({ profile: { ...sue, southchart: 1, place: { ...SYDNEY, name: '', en: undefined, lat: '33s52', lon: '178w58', gpsLat: -33.8688, gpsLon: -178.98 } }, options: { hsys: 8, zodiacal: 1, siderealAyanamsa: 'galcent_cochrane' } });
		put('main 南纬', freshChart(), south); put('main 南纬 坐标', freshChart(), bare); put('south', press(freshChart(), south, 'south').st, south); put('south 在算', press(freshChart(), bare, 'south').st, { ...bare, computing: true }); put('south 出错', press(freshChart(), bare, 'south').st, { ...bare, failure: 'x' });
		put('coords 敲到一半', press(freshChart(), bare, 'coords', 'f:lon', 'n:1').st, bare); put('coords 出界', press(freshChart(), bare, 'coords', 'n:9', 'n:0', 'n:5').st, bare); put('coords 敲不进', press(freshChart(), bare, 'coords', 'n:9', 'n:9').st, bare);
		put('place 坐标', press(freshChart(), bare, 'place').st, bare);
		const typed = press(freshChart(), e, 'place', ...letters('san')).st;
		put('place 正在找', typed); put('place 没找到', { ...typed, found: [], finding: false }); put('place 找到许多', { ...typed, finding: false, found: Array.from({ length: 14 }, (_, i)=>({ ...LONG, gpsLat: i })) });
		put('houses 二', press(freshChart(), e, 'houses', 'page:1').st);
		for(let c = 0; c < 6; c += 1){ [0, 1].forEach((p)=>put(`zodiac ${c}.${p}`, press(freshChart(), e, 'zodiac', `zcat:${c}`, ...(p ? ['page:1'] : [])).st)); }
		put('saved 空', press(freshChart(), e, 'saved').st, envOf({ profiles: [] }));
		put('saved 满', press(freshChart(), e, 'saved', 'drop:m0').st, envOf({ profiles: many }));
		return out;
	};
	test.each(['zh', 'en'])('%s:每个小页都在板内、互不重叠、按钮不小于 84;板高一样;字不截,英文里没有汉字', (lang)=>{
		setLang(lang);
		const bad = [], heights = new Set();
		views().forEach(([tag, st, env])=>{
			const l = lay(st, env), bs = mine(l);
			heights.add(l.height);
			// 找到的城市、存着的盘名是人家的字,可长可短;宫制与黄道的全名有几个特别长:这些截得
			const long = bs.filter((b)=>/^chart:(house|z|load|hit):|^chart:zodiac/.test(b.id)).flatMap((b)=>[b.label, b.sub]);
			faults(l).concat(cuts(l, long)).forEach((x)=>bad.push(`${tag} ${x}`));
			bs.forEach((b, i)=>{
				if(b.w < 84){ bad.push(`${tag} ${b.id} 太窄`); }
				if(lang === 'en' && HAN.test(b.label + (b.sub || '')) && !b.id.startsWith('chart:load:a')){ bad.push(`${tag} ${b.id} ${b.label} 汉字`); }
				if(bs.findIndex((o)=>o.id === b.id) !== i){ bad.push(`${tag} ${b.id} 两个`); }
			});
			l.labels.forEach((t)=>{ if(lang === 'en' && HAN.test(t.text) && !/小[安苏]/.test(t.text)){ bad.push(`${tag} 「${t.text}」汉字`); } });
			// 没有死路:每个小页都有「返回」
			if(st.view !== 'main' && !bs.some((b)=>b.id === 'chart:back')){ bad.push(`${tag} 没有返回`); }
		});
		expect(bad).toEqual([]);
		expect(heights.size).toBe(1);
	});
	test('宫制与黄道:选项与平面 3D 星盘页同一份(只少要先填数的「自定义」),英文写法没有汉字;正用着的那项点亮', ()=>{
		const e = envOf(), ids = new Set(), seen = (st, env = e)=>mine(lay(st, env)).forEach((b)=>ids.add(b.id));
		[0, 1].forEach((p)=>seen(press(freshChart(), e, 'houses', ...(p ? ['page:1'] : [])).st));
		for(let c = 0; c < 8; c += 1){ for(let p = 0; p < 4; p += 1){ seen(press(freshChart(), e, 'zodiac', `zcat:${c}`, `page:${p}`).st); } }
		HOUSE_SYSTEM_OPTIONS.forEach((o)=>expect(ids).toContain(`chart:house:${o.value}`));
		buildZodiacOptions().filter((o)=>o.value !== 'sidereal:user').forEach((o)=>expect(ids).toContain(`chart:z:${o.value}`));
		setLang('en');
		HOUSE_SYSTEM_OPTIONS.forEach((o)=>expect(houseName(o.value)).toMatch(/^[\x20-\x7e]+$/));
		buildZodiacOptions().filter((o)=>o.value !== 'tropical').forEach((o)=>expect(zodiacName({ zodiacal: 1, siderealAyanamsa: o.value.slice('sidereal:'.length) })).not.toMatch(HAN));
		const sid = buildZodiacOptions().find((o)=>/Raman/.test(o.label)), opts = { hsys: 3, zodiacal: 1, siderealAyanamsa: sid.value.slice('sidereal:'.length) };
		expect(zodiacSelectValue(opts.zodiacal, opts.siderealAyanamsa)).toBe(sid.value);
		const on = (st, env)=>mine(lay(st, env)).filter((b)=>b.active).map((b)=>b.id);
		expect(on(press(freshChart(), e, 'houses').st, envOf({ options: opts }))).toEqual(['chart:house:3']);
		expect(on(press(freshChart(), envOf({ options: opts }), 'zodiac').st, envOf({ options: opts }))).toEqual(['chart:zcat:1', `chart:z:${sid.value}`]);   // 开在正用着的那一类
	});
});

describe('敲日期与时间', ()=>{
	test('出界的不收;再敲一位必定出界的当场算填好', ()=>{
		const [year, month, day, hour, minute] = FIELDS;      // 秒与分同一种敲法
		expect(typeDigit('', '1', year)).toEqual({ text: '1', done: false }); expect(typeDigit('', '3', year)).toBe(null); expect(typeDigit('1', '1', year)).toBe(null);
		expect(typeDigit('199', '0', year)).toEqual({ text: '1990', done: true });
		expect(typeDigit('', '4', month)).toEqual({ text: '4', done: true }); expect(typeDigit('', '1', month)).toEqual({ text: '1', done: false }); expect(typeDigit('1', '3', month)).toBe(null); expect(typeDigit('0', '0', month)).toBe(null);
		expect(typeDigit('', '3', day)).toEqual({ text: '3', done: false }); expect(typeDigit('3', '2', day)).toBe(null); expect(typeDigit('', '7', day).done).toBe(true);
		expect(typeDigit('2', '4', hour)).toBe(null); expect(typeDigit('', '0', hour).done).toBe(false); expect(typeDigit('0', '0', hour)).toEqual({ text: '00', done: true });
		expect(typeDigit('', '7', minute)).toEqual({ text: '7', done: true });
		// 每一格:能敲出来的恰好是范围里的每个数
		FIELDS.forEach((f)=>{
			const got = new Set(), walk = (t)=>{ for(let d = 0; d < 10; d += 1){ const r = typeDigit(t, d, f); if(r){ if(r.done){ got.add(Number(r.text)); }else{ walk(r.text); } } } };
			walk('');
			expect([f.key, got.size, Math.min(...got), Math.max(...got)]).toEqual([f.key, f.max - f.min + 1, f.min, f.max]);
		});
	});
	test('一口气敲完:自动到下一格;时区跟着日期走(夏令时);时间写整分', ()=>{
		const st = press(freshChart(), envOf({ profile: { ...bob, time: '12:00:41' } }), 'when', ...digits('1990'), ...digits('07'), ...digits('04'), ...digits('09'), ...digits('05')).st;
		expect(st.draft).toEqual(expect.objectContaining({ id: 'b', date: '1990-07-04', time: '09:05:00', zone: '-04:00', place: NEW_YORK }));
		expect(st.field).toBe('second'); expect(foot(st).text).toBe('填好了。地点也对就点「起盘」');
		expect(mine(lay(st)).filter((b)=>b.primary).map((b)=>b.id)).toEqual(['chart:cast']);
		// 还没有地点的:起不了,先去选地点
		const bare = press(freshChart(), envOf({ profile: { ...bob, place: null } }), 'when', ...digits('199007040905')).st, env = envOf({ profile: { ...bob, place: null } });
		expect(foot(bare, env).text).toBe('填好了,接着选地点'); expect(mine(lay(bare, env)).filter((b)=>b.primary || b.off).map((b)=>[b.id, !!b.off])).toEqual([['chart:cast', true], ['chart:place', false]]);
		expect(validateProfile(st.draft).ok).toBe(true);
	});
	test('先敲月份再敲日:中间路过不存在的一天不报错;真停在不存在的一天才说,也不给起盘', ()=>{
		const jan31 = envOf({ profile: { ...ann, date: '1990-01-31' } });
		let st = press(freshChart(), jan31, 'when', 'f:month', 'n:2').st;
		expect(st.field).toBe('day'); expect(foot(st, jan31).text).toBe('');
		expect(press(st, jan31, 'n:9').st.draft.date).toBe('1990-02-09');
		st = press(st, jan31, 'next').st;
		expect(foot(st, jan31)).toEqual(expect.objectContaining({ text: '这一天不存在', bad: true }));
		const back = press(st, jan31, 'back').st;
		expect(foot(back, jan31)).toEqual(expect.objectContaining({ text: '这一天不存在', bad: true }));
		expect(has(back, 'cast', jan31)).toBe(false); expect(has(back, 'save', jan31)).toBe(false); expect(has(back, 'undo', jan31)).toBe(true);
		expect(press(back, jan31, 'cast').fx).toEqual([]);
		// 按 +1:从那个月的最后一天接着走
		expect(press(st, jan31, 'f:day', 'step:1').st.draft.date).toBe('1990-03-01');
		// 改历跳过的十天、平年的 2 月 29 日:与平面那边同一套说法
		const gap = press(freshChart(), envOf(), 'when', ...digits('1582'), ...digits('10'), ...digits('08'), 'next').st;
		expect(foot(gap).text).toBe(validateProfile({ ...ann, date: '1582-10-08' }).errors.date);
	});
	test('敲到一半就走开:两位的格子算数,年份不算;删除键一位一位退', ()=>{
		expect(press(freshChart(), envOf(), 'when', 'f:day', 'n:1', 'f:year').st.draft.date).toBe('1990-06-01');
		expect(press(freshChart(), envOf(), 'when', 'f:day', 'n:1', 'back').st).toEqual(expect.objectContaining({ view: 'main', typed: '', draft: expect.objectContaining({ date: '1990-06-01' }) }));
		expect(press(freshChart(), envOf(), 'when', ...digits('18'), 'f:month').st.draft).toBe(null);
		const st = press(freshChart(), envOf(), 'when', 'del').st;
		expect(st.typed).toBe('199'); expect(press(st, envOf(), 'n:2').st.draft.date).toBe('1992-06-15');
		expect(press(freshChart(), envOf(), 'when', 'del', 'del', 'del', 'del', 'del').st.typed).toBe('199');      // 退光了 = 放弃这次敲的,再退又从原来的数开始
	});
	test('−1 / +1 按日历走;到了可排年代的边上不动、说一声', ()=>{
		const step = (f, n, p = ann)=>press(freshChart(), envOf({ profile: p }), 'when', `f:${f}`, `step:${n}`).st;
		expect(step('month', 1, { ...ann, date: '1990-01-31' }).draft.date).toBe('1990-02-28');
		expect(step('year', -1).draft.date).toBe('1989-06-15'); expect(step('day', -15).draft.date).toBe('1990-05-31');
		expect(step('minute', -1, { ...ann, time: '00:00:00' }).draft).toEqual(expect.objectContaining({ date: '1990-06-14', time: '23:59:00' }));
		const edge = step('year', -1, { ...ann, date: '1200-03-01' });
		expect(edge.draft).toBe(null); expect(foot(edge)).toEqual(expect.objectContaining({ text: '可排 1200–2999 年', bad: true }));
	});
	test('填此刻:夏令时换的那两天也是同一刻 —— 钟面与时区来自同一个日期,不差一小时', ()=>{
		const at = (p, ms)=>{ const d = press(freshChart(), envOf({ profile: p, now: ms }), 'now').st.draft, m = /^([+-])(\d\d):(\d\d)$/.exec(d.zone); return [d, Date.parse(`${d.date}T${d.time}Z`) - (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) * 60000]; };
		const SYDNEY = { name: '悉尼', en: 'Sydney', region: '澳大利亚', lat: '33s52', lon: '151e13', gpsLat: -33.8688, gpsLon: 151.2093 }, bad = [];
		[[bob, Date.UTC(2026, 9, 31)], [bob, Date.UTC(2026, 2, 7)], [{ ...bob, place: SYDNEY }, Date.UTC(2026, 9, 3)], [{ ...bob, place: SYDNEY }, Date.UTC(2026, 3, 4)]].forEach(([p, from])=>{
			for(let h = 0; h < 60; h += 1){ const ms = from + h * 3600000, [d, got] = at(p, ms); if(got !== ms){ bad.push([p.place.en, new Date(ms).toISOString(), d.date, d.time, d.zone]); } }
		});
		expect(bad).toEqual([]);
		const [eve] = at(bob, Date.UTC(2026, 10, 1, 0, 0, 0));
		expect([eve.date, eve.time, eve.zone]).toEqual(['2026-10-31', '20:00:00', '-04:00']);
	});
	test('填此刻:按这一盘的地点换算;时区手动的照手动的', ()=>{
		expect(press(freshChart(), envOf({ profile: bob }), 'when', 'now').st.draft).toEqual(expect.objectContaining({ date: '2026-12-21', time: '23:05:06', zone: '-05:00', place: NEW_YORK }));
		expect(press(freshChart(), envOf({ profile: { ...bob, zone: '+00:00', zoneAuto: false } }), 'now').st.draft).toEqual(expect.objectContaining({ date: '2026-12-22', time: '04:05:06', zone: '+00:00', zoneAuto: false }));
	});
});

describe('秒与经纬度', ()=>{
	const main = written;
	test('秒:写得进、看得见;不写就是整分,重敲分钟也归零;加减一秒照样进位', ()=>{
		const st = press(freshChart(), envOf(), 'when', 'f:minute', ...digits('31'), ...digits('45')).st;
		expect(st.draft.time).toBe('08:31:45'); expect(st.field).toBe('second'); expect(foot(st).text).toBe('填好了。地点也对就点「起盘」');
		expect(main(press(st, envOf(), 'back').st)).toContain('1990-06-15 08:31:45');
		expect(press(st, envOf(), 'f:hour', ...digits('07')).st.draft.time).toBe('07:31:45');
		expect(press(st, envOf(), 'f:minute', ...digits('07')).st.draft.time).toBe('08:07:00');
		expect(press(st, envOf(), 'f:second', 'step:15').st.draft.time).toBe('08:32:00');
		expect(main(freshChart())).toContain('1990-06-15 08:30');      // 整分的不写「:00」
		expect(press(freshChart(), envOf(), 'when', 'f:second', 'n:4', 'back').st.draft.time).toBe('08:30:04');
	});
	test('经纬度:几度几分敲进去,就是排盘用的那一个;时区跟着走;地名不再是原来那座城', ()=>{
		let st = press(freshChart(), envOf(), 'coords').st;
		expect(st.geo).toEqual({ lat: 39, latm: 54, south: false, lon: 116, lonm: 24, west: false });      // 从现在的地点开始改
		st = press(st, envOf(), ...digits('33'), ...digits('52'), ...digits('151'), ...digits('12'), 'half:s').st;
		expect(foot(st).text).toBe('33°52′S 151°12′E');
		const done = press(st, envOf(), 'coords-ok').st;
		expect(done.view).toBe('main');
		expect(done.draft).toEqual(expect.objectContaining({ zone: '+10:00', zoneAuto: true, place: expect.objectContaining({ name: '', lat: '33s52', lon: '151e12', gpsLat: -33.866667, gpsLon: 151.2 }) }));
		expect(done.draft.place).not.toHaveProperty('en');
		expect(main(done)).toContain('33°52′S 151°12′E'); expect(validateProfile(done.draft).ok).toBe(true);
		// 西经三位数、一位数的度不用补零;敲到一半点别的格子也算
		const west = press(freshChart(), envOf(), 'coords', 'n:5', 'f:latm', 'n:0', 'f:lon', ...digits('7'), 'f:lonm', 'n:3', 'half:w', 'coords-ok').st;
		expect(west.draft.place).toEqual(expect.objectContaining({ lat: '5n00', lon: '7w03', gpsLat: 5, gpsLon: -7.05 }));
	});
	test('出界的敲不进;90 度、180 度再带分就不给用,说清楚;一个字没改 = 还是那座城', ()=>{
		const at = (...keys)=>press(freshChart(), envOf(), 'coords', ...keys).st;
		expect(foot(at('n:9', 'n:5'))).toEqual(expect.objectContaining({ text: '「纬度 · 度」只能是 0–90', bad: true }));
		const pole = at('n:9', 'n:0');
		expect(foot(pole)).toEqual(expect.objectContaining({ text: '纬度最多 90 度', bad: true })); expect(has(pole, 'coords-ok')).toBe(false); expect(has(pole, 'back')).toBe(true);
		expect(press(pole, envOf(), 'coords-ok').st.view).toBe('coords');
		expect(press(pole, envOf(), 'n:0', 'f:lon', 'coords-ok').st.draft.place.lat).toBe('90n00');
		expect(foot(at('f:lon', ...digits('180'))).text).toBe('经度最多 180 度');
		expect(at('coords-ok')).toEqual(expect.objectContaining({ view: 'main', draft: null }));
		expect(at('n:3', 'n:9', 'back').view).toBe('place');
	});
	test('每一对度分:写进去、再打开,还是那几度几分', ()=>{
		for(let i = 0; i < 400; i += 1){
			const lat = (i * 7) % 90, latm = (i * 13) % 60, lon = (i * 11) % 180, lonm = (i * 17) % 60, geo = { lat, latm, south: !!(i % 2) && !!(lat || latm), lon, lonm, west: !!(i % 3) && !!(lon || lonm) };
			const { draft } = reduceChart({ ...freshChart(), view: 'coords', geo }, 'coords-ok', envOf()).st;
			expect(press({ ...freshChart(), draft }, envOf(), 'coords').st.geo).toEqual(geo);
		}
	});
	test('「写经纬度」:还没敲字、或没找到时才占地方;选地点里亮着的是眼下这一处,手写过的坐标也列得出来', ()=>{
		const bare = { ...ann, id: 'c', name: '山里', place: { name: '', region: '', lat: '28n10', lon: '85e20', gpsLat: 28.166667, gpsLon: 85.333333 } }, env = envOf({ profiles: [ann, bare] });
		const st = press(freshChart(), env, 'place').st;
		expect(has(st, 'coords', env)).toBe(true);
		const hits = mine(lay(st, env)).filter((b)=>b.id.startsWith('chart:hit:'));
		expect(hits.map((b)=>[b.label, !!b.active])).toEqual([['北京', true], ['28°10′N 85°20′E', false]]);
		expect(press(st, env, hits[1].id.slice('chart:'.length)).st.draft.place).toEqual(expect.objectContaining({ lat: '28n10', lon: '85e20', name: '' }));
		const typed = press(st, env, 'k:q').st;
		expect(has(typed, 'coords', env)).toBe(false); expect(has({ ...typed, found: [], finding: false }, 'coords', env)).toBe(true);
	});
});

describe('南半球星座', ()=>{
	const south = envOf({ profile: sue, profiles: [ann, sue] });
	test('只有南纬的盘才有这一项;两种读法照桌面版的名字', ()=>{
		expect(has(freshChart(), 'south')).toBe(false); expect(has(freshChart(), 'south', south)).toBe(true);
		const st = press(freshChart(), south, 'south').st, two = (env)=>mine(lay(st, env)).filter((b)=>/^chart:s:/.test(b.id)).map((b)=>[b.id, b.label, !!b.active]);
		expect(two(south)).toEqual([['chart:s:0', '天文星座', true], ['chart:s:1', '涵义星座', false]]);
		expect(two(envOf({ profile: { ...sue, southchart: 1 } })).map((x)=>x[2])).toEqual([false, true]);
		setLang('en'); expect(two(south).map((x)=>x[1])).toEqual(['Astronomical Signs', 'Symbolic Signs']);
	});
	test('选了当场重算;北纬的盘按不出来', ()=>{
		expect(press(freshChart(), south, 'south', 's:1').fx).toEqual([{ do: 'options', values: { southchart: 1 } }]);
		expect(press(freshChart(), south, 'south', 's:0').fx).toEqual([{ do: 'options', values: { southchart: 0 } }]);
		expect(press(freshChart(), envOf(), 's:1')).toEqual({ st: freshChart(), fx: [] });
	});
	test('改到一半的盘也带着走;换到北半球就没有这一项了;换回南边从天文星座开始', ()=>{
		const env = envOf({ profile: { ...sue, southchart: 1 } });
		const moved = press(freshChart(), env, 'when', 'step:1').st;
		expect(moved.draft.southchart).toBe(1);
		const drafted = press(moved, env, 'back', 'south', 's:0');
		expect(drafted.st.draft).not.toHaveProperty('southchart'); expect(drafted.fx).toHaveLength(1);
		const north = press(moved, envOf({ ...env, profiles: [ann, sue] }), 'place', `hit:${BEIJING.gpsLat},${BEIJING.gpsLon}`).st;
		expect(north.draft).not.toHaveProperty('southchart'); expect(has(north, 'south', env)).toBe(false);
		// 正看着北边的盘、改成南边的地点:只记在改到一半的那份上,不去动正看着的
		const made = press(freshChart(), envOf(), 'coords', ...digits('33'), ...digits('52'), 'half:s', 'coords-ok', 'south', 's:1');
		expect(made.st.draft.southchart).toBe(1); expect(made.fx).toEqual([]);
		expect(press(made.st, envOf(), 'cast').fx[0].p).toEqual(expect.objectContaining({ southchart: 1 }));
	});
	test('存着的那份和正看着的读法不一样:算改过;覆盖了才变', ()=>{
		const env = envOf({ profile: { ...sue, southchart: 1 }, profiles: [sue] }), st = freshChart();
		expect(has(st, 'save-new', env)).toBe(true); expect(has(st, 'save', env)).toBe(true);
		expect(press(st, env, 'save').fx).toEqual([{ do: 'save', p: expect.objectContaining({ id: 's', southchart: 1 }), recalc: false }]);
		expect(press(st, env, 'rename', 'k:a', 'name-ok').fx[0]).toEqual(expect.objectContaining({ p: expect.not.objectContaining({ southchart: 1 }), shown: expect.objectContaining({ southchart: 1 }) }));
	});
});

describe('时区', ()=>{
	test('改了就算手动;换地点或点「按地点自动」回到自动', ()=>{
		const st = press(freshChart(), envOf(), 'zone', 'zhour:-3', 'zminute:30').st;
		expect(st.draft).toEqual(expect.objectContaining({ zone: '-03:30', zoneAuto: false }));
		expect(press(st, envOf(), 'zstep:1').st.draft.zone).toBe('-03:29');
		expect(press(st, envOf(), 'when', 'step:1').st.draft.zone).toBe('-03:30');      // 手动的不随日期变
		expect(press(st, envOf(), 'zauto').st.draft).toEqual(expect.objectContaining({ zone: zoneForPlace(BEIJING, '1990-06-15'), zoneAuto: true }));
		const spot = `hit:${NEW_YORK.gpsLat},${NEW_YORK.gpsLon}`;
		expect(press(st, envOf(), 'place', spot).st).toEqual(expect.objectContaining({ view: 'main', draft: expect.objectContaining({ zone: '-04:00', zoneAuto: true, place: expect.objectContaining({ en: 'New York' }) }) }));
	});
	test('每一档都写成认得的样子;按到头就停住', ()=>{
		const e = envOf();
		for(let h = -12; h <= 14; h += 1){ [0, 15, 30, 45].forEach((m)=>{ const p = press(freshChart(), e, 'zone', `zminute:${m}`, `zhour:${h}`).st.draft; expect(validateProfile(p).errors.zone).toBeUndefined(); expect(p.zone).toBe(`${h < 0 ? '-' : '+'}${`${Math.abs(h)}`.padStart(2, '0')}:${`${m}`.padStart(2, '0')}`); }); }
		let st = press(freshChart(), e, 'zone', 'zhour:14', 'zminute:45').st;
		for(let i = 0; i < 90; i += 1){ st = press(st, e, 'zstep:1').st; }
		expect(st.draft.zone).toBe('+15:59'); expect(validateProfile(st.draft).ok).toBe(true);
		st = press(st, e, 'zhour:0', 'zminute:0', 'zstep:-1').st;
		expect(st.draft.zone).toBe('-00:01'); expect(press(st, e, 'zminute:30').st.draft.zone).toBe('-00:30');
	});
});

test('老地方的当地平太阳时差到将近十六小时也排得了;时区真不对时说的是这一页上做得到的事', ()=>{
	const MANILA = { name: '马尼拉', en: 'Manila', region: '菲律宾', lat: '14n36', lon: '120e59', gpsLat: 14.5995, gpsLon: 120.9842 }, env = envOf({ profile: { ...ann, place: MANILA } });
	const old = press(freshChart(), env, 'when', ...digits('1840'), 'back').st;
	expect(old.draft.zone).toBe('-15:56'); expect(has(old, 'cast', env) && has(old, 'save', env)).toBe(true);
	const broken = envOf({ profile: { ...ann, zone: '+99:00' } });
	expect(foot(freshChart(), broken)).toEqual(expect.objectContaining({ text: '这个时区算不了,点「时区」另选', bad: true })); expect(has(freshChart(), 'zone', broken)).toBe(true);
});

describe('起盘、保存、存过的', ()=>{
	test('没改过:照着正在看的那一盘显示,外头挪了时刻也跟着;改到一半:外头换了盘不丢', ()=>{
		expect(written(freshChart())).toContain('1990-06-15 08:30');
		expect(written(freshChart(), envOf({ profile: bob }))).toContain('1985-01-02 12:00');
		const st = press(freshChart(), envOf(), 'when', 'step:1', 'back').st, moved = envOf({ profile: bob });
		expect(written(st, moved)).toContain('1991-06-15 08:30');
		expect(foot(st, moved).text).toBe('点「起盘」就换成这一盘');
		expect(press(st, moved, 'undo').st.draft).toBe(null);
	});
	test('起盘 = 换上但不存;新建的给新编号、自动起名(日期 + 地点)', ()=>{
		const env = envOf({ profile: { ...ann, id: 'now', name: '此刻' }, profiles: [] }), r = press(freshChart(), env, 'new', 'step:1', 'back', 'cast');
		expect(r.fx).toHaveLength(1); expect(r.fx[0].do).toBe('apply');
		expect(r.fx[0].p).toEqual(expect.objectContaining({ name: '1991-06-15 北京', date: '1991-06-15' }));
		expect(r.fx[0].p.id).toMatch(/^p/); expect(validateProfile(r.fx[0].p).ok).toBe(true);
		expect(r.st).toEqual(expect.objectContaining({ view: 'main', draft: null }));
		const after = envOf({ profile: r.fx[0].p, profiles: [] });
		expect(foot(r.st, after).text).toBe('起好了。想留着就存下来'); expect(has(r.st, 'save', after)).toBe(true);
	});
	test('保存:没改日期地点的不重算;改了的连带起盘;存过又改了的分「存成新的 / 覆盖原来的」,另存的不同名', ()=>{
		const fresh = envOf({ profiles: [bob] });
		expect(press(freshChart(), fresh, 'save').fx).toEqual([{ do: 'save', p: ann, recalc: false }]);
		expect(has(freshChart(), 'save')).toBe(false); expect(foot(freshChart()).text).toBe('这一盘存着');      // 已经存着、没改
		const st = press(freshChart(), envOf(), 'when', 'step:1', 'back').st;
		expect(has(st, 'save') && has(st, 'save-new')).toBe(true);
		expect(press(st, envOf(), 'save').fx).toEqual([{ do: 'save', p: { ...ann, date: '1991-06-15', zone: zoneForPlace(BEIJING, '1991-06-15') }, recalc: true }]);
		const copy = press(st, envOf(), 'save-new').fx[0].p;
		expect(copy.id).not.toBe('a'); expect(copy.name).toBe('1991-06-15 北京');
	});
	test('存满了:说一声,不挤掉最早的那张;覆盖已有的照常', ()=>{
		const full = Array.from({ length: MAX_PROFILES }, (_, i)=>({ ...bob, id: `f${i}` })), env = envOf({ profiles: full }), r = press(freshChart(), env, 'save');
		expect(r.fx).toEqual([]); expect(foot(r.st, env)).toEqual(expect.objectContaining({ text: `最多存 ${MAX_PROFILES} 个,先删掉几个`, bad: true }));
		const own = envOf({ profile: { ...bob, id: 'f3', date: '1985-01-03' }, profiles: full });
		expect(press(freshChart(), own, 'save').fx[0].p.id).toBe('f3');
	});
	test('载入:换成那一盘,改到一半的作罢;删除要点两下,隔久了重新算', ()=>{
		expect(press(freshChart(), envOf(), 'saved', 'load:b')).toEqual({ st: expect.objectContaining({ view: 'main', draft: null }), fx: [{ do: 'apply', p: bob }] });
		const one = press(freshChart(), envOf(), 'saved', 'drop:b');
		expect(one.fx).toEqual([]);
		const b = mine(lay(one.st)).find((x)=>x.id === 'chart:drop:b');
		expect(b).toEqual(expect.objectContaining({ armed: true, label: '再点一下' })); expect(foot(one.st).bad).toBe(true);
		expect(press(one.st, envOf(), 'drop:a').fx).toEqual([]);      // 换了一张:重新算第一下
		expect(press(one.st, envOf(), 'drop:b').fx).toEqual([{ do: 'remove', id: 'b' }]);
		expect(press(one.st, envOf({ now: NOW + 7000 }), 'drop:b').fx).toEqual([]);
		// 最后一页删空了:自己退回有东西的那一页
		const nine = Array.from({ length: 9 }, (_, i)=>({ ...bob, id: `m${i}` })), last = press(freshChart(), envOf({ profiles: nine }), 'saved', 'page:1').st;
		expect(has(last, 'page:0', envOf({ profiles: nine })) && has(last, 'page:1', envOf({ profiles: nine }))).toBe(true);      // 翻到头了:「›」指着自己这一页,多点几下不会越攒越远
		expect(has(last, 'load:m8', envOf({ profiles: nine }))).toBe(true); expect(has(last, 'load:m0', envOf({ profiles: nine.slice(0, 8) }))).toBe(true);
	});
	test('自动起的名字跟着日期地点与界面语言走;自己起的不动;改名:存过的当场存,没存的先记着', ()=>{
		expect(isAutoName(bob)).toBe(true); expect(isAutoName(ann)).toBe(false);
		setLang('en'); expect(profileDisplayName(bob)).toBe('1985-01-02 New York'); expect(profileDisplayName(ann)).toBe('小安'); setLang('zh');
		const moved = press(freshChart(), envOf({ profile: bob }), 'when', 'step:1', 'back', 'save').fx[0].p;
		expect(moved.name).toBe('1986-01-02 纽约');
		const named = press(freshChart(), envOf(), 'rename', 'clear', ...letters('mary ann'), 'k:dash', 'n:2', 'name-ok');
		expect(named.fx).toEqual([{ do: 'save', p: { ...ann, name: 'Mary Ann-2' }, recalc: false }]);
		const held = press(freshChart(), envOf(), 'new', ...digits('1991'), 'back', 'rename', ...letters('mum'), 'name-ok');
		expect(held.fx).toEqual([]); expect(held.st.draft).toEqual(expect.objectContaining({ name: 'Mum', id: null }));
		expect(press(freshChart(), envOf(), 'rename', 'clear', 'name-ok').fx[0].p.name).toBe('1990-06-15 北京');      // 清空 = 用自动的名字
		expect(press(freshChart(), envOf(), 'rename', ...letters('x'.repeat(80))).st.text).toHaveLength(40);
	});
	test('草稿一格没改就退回来:不留;敲回了原来的数也不留;真改过的留着,「起盘」亮着。中途再点「新建」不把改过的当成没动过', ()=>{
		const env = envOf(), after = (...keys)=>press(freshChart(), env, ...keys).st;
		[['new', 'back'], ['new', 'place', 'back'], ['new', ...digits('1990'), 'back'], ['when', ...digits('1990'), 'back']].forEach((keys)=>expect([keys.join(), after(...keys).draft]).toEqual([keys.join(), null]));
		expect([after('new'), after('new', ...digits('1990')), after('when', ...digits('1991')), after('new', 'back')].map(isEdited)).toEqual([false, true, true, false]);
		const kept = after('new', ...digits('1991'), 'back'); expect(kept.draft).toMatchObject({ id: null, date: '1991-06-15' }); expect(mine(lay(kept)).find((b)=>b.id === 'chart:cast').primary).toBe(true);
		expect(after('when', ...digits('1991'), 'back', 'new', 'back').draft).toMatchObject({ id: null, date: '1991-06-15' });
	});
	test('挪过时刻再改名:存着的日期时间地点一个字不动,正看着的也停在挪到的那一刻,只换名字', ()=>{
		const moved = { ...ann, date: '1987-06-15', time: '09:30:00' }, env = envOf({ profile: moved });
		expect(press(freshChart(), env, 'rename', 'k:b', 'name-ok').fx).toEqual([{ do: 'save', p: { ...ann, name: '小安b' }, recalc: false, shown: { ...moved, name: '小安b' } }]);
		const typed = press(freshChart(), env, 'rename', 'clear').st;
		expect(foot(typed, env).text).toBe('不写就叫「1990-06-15 北京」');      // 存着的是哪一天就写哪一天
		const auto = press(typed, env, 'name-ok').fx[0];
		expect([auto.p.name, auto.p.date, auto.shown.name, auto.shown.date]).toEqual(['1990-06-15 北京', '1990-06-15', '1987-06-15 北京', '1987-06-15']);
	});
	test('随便按面板上看得见的键:存着的日期时间地点只有「保存」「覆盖原来的」与删除动得了', ()=>{
		let seed = 20261223;
		const roll = (n)=>{ seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; };
		const born = (list)=>list.map((p)=>[p.id, p.date, p.time, p.zone, p.place.gpsLat, p.place.gpsLon].join(' ')).sort().join('\n');
		const other = { ...bob, id: 'c', name: '小鲍', place: { ...NEW_YORK, gpsLat: 41 } }, asked = new Set(['save', 'save-new', 'drop']), bad = [], used = new Set();
		for(let round = 0; round < 12; round += 1){
			let profile = ann, profiles = [ann, bob, other], st = freshChart(), now = NOW;
			for(let i = 0; i < 150; i += 1){
				if(!roll(4)){ profile = stepProfileTime(profile, TIME_STEPS[roll(TIME_STEPS.length)]); }      // 「时间」页上挪一步
				now += 500;
				const env = envOf({ profile, profiles, now }), keys = mine(lay(st, env)).map((b)=>b.id.slice('chart:'.length)), key = keys[roll(keys.length)], was = born(profiles), r = reduceChart(st, key, env);
				st = r.st;
				if(st.view === 'place' && st.query){ st = { ...st, finding: false, found: [{ ...BEIJING, area: { zh: '中国', en: 'China' } }] }; }
				r.fx.forEach((f)=>{
					if(f.do === 'apply'){ profile = f.p; }
					if(f.do === 'remove'){ profiles = profiles.filter((p)=>p.id !== f.id); }
					if(f.do === 'save'){ profiles = [f.p, ...profiles.filter((p)=>p.id !== f.p.id)]; profile = f.shown || f.p; used.add(key.split(':')[0]); }
				});
				if(born(profiles) !== was && !asked.has(key.split(':')[0])){ bad.push([round, i, key]); }
			}
		}
		expect(bad).toEqual([]);
		expect(used.has('name-ok') && used.has('save')).toBe(true);      // 真的按到过改名与保存
	});
	test('同名又同在一带的写上经纬度,分得开;分得开的不写', ()=>{
		const at = (lat, area, name = 'Springfield')=>({ name, en: name, region: 'US', gpsLat: lat, gpsLon: -89.6, area }), us = { zh: '美国', en: 'United States' };
		const st = { ...press(freshChart(), envOf(), 'place', ...letters('sp')).st, finding: false, found: [at(39.8, us), at(37.2, us), at(48.8, { zh: '法国', en: 'France' }), at(1, us, 'Spokane')] };
		expect(mine(lay(st)).filter((b)=>b.id.startsWith('chart:hit:')).map((b)=>b.sub)).toEqual(['40°N 90°W · 美国', '37°N 90°W · 美国', '法国', '美国']);
	});
	test('宫制与黄道:选了当场交给应用', ()=>{
		expect(press(freshChart(), envOf(), 'houses', 'house:3').fx).toEqual([{ do: 'options', values: { hsys: 3 } }]);
		expect(press(freshChart(), envOf(), 'zodiac', 'z:tropical').fx[0].values.zodiacal).toBe(0);
		expect(press(freshChart(), envOf(), 'zodiac', 'z:sidereal:raman').fx[0].values).toEqual({ zodiacal: 1, siderealAyanamsa: 'raman' });
	});
	test('不认得的键、过了时的键:什么都不做', ()=>{
		['zzz', 'hit:1,2', 'load:nope', 'n:3', 'k:a', ''].forEach((k)=>{ const r = press(freshChart(), envOf(), k); expect([k, r.fx.filter((f)=>f.do !== 'find'), r.st.draft]).toEqual([k, [], null]); });
	});
});

describe('接上查找', ()=>{
	const later = (ms)=>new Promise((r)=>{ setTimeout(r, ms); });
	test('敲着敲着才查一次;换了词,旧的结果不作数;离开这一页就不查了;查不成按没找到说', async ()=>{
		const jobs = [], search = jest.fn((q, o)=>new Promise((res, rej)=>jobs.push({ q, o, res, rej }))), warm = jest.fn(()=>Promise.reject(new Error('没网')));
		const page = createChartPage({ search, warm }), env = envOf();
		page.act('place', env); expect(warm).toHaveBeenCalledTimes(1);
		['k:b', 'k:e', 'k:i'].forEach((k)=>page.act(k, env));
		expect(page.state.finding).toBe(true); expect(search).not.toHaveBeenCalled();
		await later(200); expect(search.mock.calls.map((c)=>c[0])).toEqual(['bei']); expect(jobs[0].o.date).toBe('1990-06-15');
		page.act('k:j', env); expect(jobs[0].o.gone()).toBe(true);
		await later(200); jobs[0].res([NEW_YORK]); jobs[1].res([{ ...BEIJING, area: { zh: '中国', en: 'China' }, zone: '+08:00' }]); await later(0);
		expect(page.state).toEqual(expect.objectContaining({ query: 'beij', finding: false })); expect(page.state.found.map((c)=>c.name)).toEqual(['北京']);
		page.act(`hit:${BEIJING.gpsLat},${BEIJING.gpsLon}`, env);
		expect(page.state.draft.place).toEqual(expect.objectContaining({ name: '北京', en: 'Beijing' })); expect(page.state.draft.place).not.toHaveProperty('area'); expect(page.state.draft.place).not.toHaveProperty('zone');
		page.act('place', env); page.act('k:q', env); page.act('back', env); await later(200);
		expect(search).toHaveBeenCalledTimes(2);
		page.act('place', env); page.act('k:q', env); await later(200); jobs[2].rej(new Error('坏')); await later(0);
		expect(page.state.found).toEqual([]);
	});
	test('改到一半退出应用:再打开还在,照样起得了盘;起了盘、撤掉、一格没动过的都不留;坏掉的当没有', ()=>{
		window.localStorage.clear();
		const env = envOf({ apply: jest.fn(), save: ()=>true, remove(){}, setOptions(){} }), open = ()=>createChartPage({ search: ()=>Promise.resolve([]), shelf: draftShelf }), KEY = 'horosa.quest.draft.v1', left = ()=>window.localStorage.getItem(KEY);
		const a = open(); a.act('new', env); expect(left()).toBeNull();                       // 刚点「新建」,一格没动
		digits('1988').forEach((k)=>a.act(k, env)); expect(left()).toContain('1988-');
		const b = open(); expect(isEdited(b.state)).toBe(true); expect(b.state.draft.date).toBe(a.state.draft.date); expect(b.state.view).toBe('main');
		expect(has(b.state, 'cast', env)).toBe(true);
		b.act('cast', env); expect(env.apply.mock.calls[0][0].date).toMatch(/^1988-/); expect(left()).toBeNull(); expect(open().state.draft).toBeNull();
		const c = open(); c.act('when', env); c.act('step:1', env); expect(left()).not.toBeNull(); c.act('back', env); c.act('undo', env); expect(left()).toBeNull();
		['{', '5', '{"date":"1990-01-01"}', '{"date":"1990-01-01","time":"1:0:0","zone":"+08:00","place":{"gpsLat":null,"gpsLon":1}}'].forEach((x)=>{ window.localStorage.setItem(KEY, x); expect(open().state.draft).toBeNull(); });
		window.localStorage.clear();
		// 改了又改回去:不算改过;没存成:手里那份还在,本机的也还在
		const e = open(); e.act('when', env); e.act('step:1', env); expect(left()).not.toBeNull(); e.act('step:-1', env); expect(left()).toBeNull();
		const full = envOf({ ...env, save: ()=>false }); e.act('step:1', full); e.act('back', full); const mid = e.state.draft; e.act('save-new', full); expect(e.state.draft).toBe(mid); expect(left()).toContain(mid.date); expect(foot(e.state, full).bad).toBe(true);
		e.forget('b'); expect(left()).not.toBeNull();
		// 应用已经换到没存成的那一盘上:再点别的、收起面板,那份还留着;存进去了才放手
		const g = open(), bad = (p)=>{ bad.now = p; return false; }; g.act('new', env); digits('1988').forEach((k)=>g.act(k, env)); g.act('back', env); g.act('save', envOf({ ...env, save: bad }));
		const after = envOf({ ...env, profile: bad.now, save: ()=>false }); ['saved', 'back', 'when', 'back'].forEach((k)=>g.act(k, after)); g.fresh(); expect(isEdited(g.state)).toBe(true); expect(left()).toContain('1988-');
		g.act('save', envOf({ ...env, profile: bad.now, save: ()=>true })); expect([left(), g.state.draft, g.state.held]).toEqual([null, null, false]);
		e.act('step:1', full); e.forget('a'); expect([left(), e.state.draft]).toEqual([null, null]);
		// 删掉一个命盘:照着它改到一半的那份也不留;别的盘改到一半的留着
		const d = open(); d.act('when', env); d.act('step:1', env); d.act('back', env); d.act('saved', env); d.act('drop:b', env); d.act('drop:b', env); expect(left()).toContain('"id":"a"');
		d.act('drop:a', env); d.act('drop:a', env); expect(left()).toBeNull(); expect(d.state.draft).toBeNull();
		draftShelf.write({ ...ann, date: '1990-06-16' }); removeProfile('b'); expect(left()).not.toBeNull(); removeProfile('a'); expect(left()).toBeNull();
	});
	test('先记下状态再叫应用去办;没存进去要说', ()=>{
		const page = createChartPage({ search: ()=>Promise.resolve([]) }), seen = [];
		const env = envOf({ apply: ()=>seen.push(page.state.draft), save: ()=>false, remove(){}, setOptions(){} });
		page.act('when', env); page.act('step:1', env); page.act('back', env); page.act('cast', env);
		expect(seen).toEqual([null]);      // 应用当场重画、又来读面板:读到的已经是起过盘的
		const fresh = envOf({ ...env, profiles: [] });
		page.act('save', fresh); expect(foot(page.state, fresh)).toEqual(expect.objectContaining({ text: '没能存下来', bad: true }));
	});
});
