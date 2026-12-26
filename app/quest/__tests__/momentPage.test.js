// 天文馆的「拨到某一刻」与「选地点」:两种语言都排得下;敲一个完整的时刻、改时区、选城市、写经纬度,交出去的就是敲的那些;没去成不丢。
import { MOMENT_ID, createMomentPage } from '../xr/momentPage';
import { layoutPanel, textWidth, PANEL_W } from '../xr/xrPanel';
import { skyProfile, profileToFields } from '../questProfile';
import { fieldsAtMoment } from '../stubs/skyMoment';
import { setLang } from '../questI18n';

beforeEach(()=>{ setLang('zh'); });
afterAll(()=>{ setLang('en'); });

const HAN = /[㐀-鿿]/;
const BEIJING = { name: '北京', en: 'Beijing', gpsLat: 39.9042, gpsLon: 116.4074 };
const SYDNEY = { name: '悉尼', en: 'Sydney', region: '澳大利亚', gpsLat: -33.8688, gpsLon: 151.2093, area: { zh: '澳大利亚', en: 'Australia' }, zone: '+11:00' };
const saved = [{ id: 'a', name: '小安', place: { ...BEIJING, region: '中国' } }, { id: 'b', name: '', place: { name: '纽约', en: 'New York', region: '美国', gpsLat: 40.7128, gpsLon: -74.006 } }, { id: 'c', name: '', place: { name: '', region: '', gpsLat: -67.6, gpsLon: 62.866667 } }];
const envOf = (o = {})=>({ now: Date.UTC(2026, 11, 22, 4, 5, 6), date: '2026-12-21', time: '20:15:33', zone: '+08:00', place: BEIJING, profiles: saved, goWhen: jest.fn(()=>true), goPlace: jest.fn(()=>true), ...o });
const later = (ms)=>new Promise((r)=>{ setTimeout(r, ms); });
const lay = (page, env, tab = 'time')=>layoutPanel({ tab, title: 'x', time: { current: '2026-12-21 20:15', own: true, steps: [] }, modules: [{ id: 'module:a', label: 'x' }], camera: [{ id: 'local:view:ground', label: 'x' }], chart: { rows: null }, over: { [tab]: page.rows(env) } });
const keysOf = (page, env, tab)=>lay(page, env, tab).buttons.filter((b)=>b.id.startsWith(MOMENT_ID));
// 只点得着面板上真有的键
const tap = (page, env, ...keys)=>keys.forEach((k)=>{ expect(keysOf(page, env).map((b)=>b.id)).toContain(`${MOMENT_ID}${k}`); page.act(k, env); });
const digits = (text)=>Array.from(text).map((d)=>`n:${d}`);
const foot = (page, env)=>lay(page, env).labels.filter((l)=>l.note).pop();
const make = (o = {})=>createMomentPage({ search: ()=>Promise.resolve([]), warm: ()=>Promise.resolve(), ...o });
const opened = (kind, env, o)=>{ const page = make(o); page.open(kind, env); return page; };

test('收着的时候没有东西;打开、返回、收起', ()=>{
	const page = make(), env = envOf();
	expect([page.view, page.rows(env)]).toEqual([null, null]);
	page.act('go', env); expect(env.goWhen).not.toHaveBeenCalled();
	page.open('when', env); expect(page.view).toBe('when');
	tap(page, env, 'zone'); expect(page.view).toBe('zone');
	tap(page, env, 'back'); expect(page.view).toBe('when');
	tap(page, env, 'back'); expect(page.view).toBe(null);
	page.open('place', env); expect(page.view).toBe('place');
	tap(page, env, 'coords', 'back', 'back'); expect(page.view).toBe(null);
	page.open('when', env); page.close(); expect(page.view).toBe(null);
	expect(env.goWhen).not.toHaveBeenCalled(); expect(env.goPlace).not.toHaveBeenCalled();
});

test('敲年月日时分秒,拨过去:交出去的就是敲的;先收起再去办', ()=>{
	const seen = [], page = make(), env = envOf({ goWhen: jest.fn(()=>{ seen.push(page.view); return true; }) });
	page.open('when', env);
	tap(page, env, ...digits('1987'), ...digits('02'), ...digits('23'), ...digits('07'), ...digits('35'));
	expect(foot(page, env).text).toBe('填好了,点「拨过去」');
	tap(page, env, ...digits('41'), 'go');
	expect(env.goWhen).toHaveBeenCalledWith({ date: '1987-02-23', time: '07:35:41', zone: '+08:00' });
	expect(seen).toEqual([null]); expect(page.view).toBe(null);
});
test('只改一格:别的照打开那一刻的,秒也在;打开以后天空接着走,敲的不跟着变', ()=>{
	const env = envOf(), page = opened('when', env), on = { ...env, date: '2026-12-22', time: '03:00:00' };
	tap(page, on, 'f:hour', 'n:5', 'go');
	expect(env.goWhen).toHaveBeenCalledWith({ date: '2026-12-21', time: '05:15:33', zone: '+08:00' });
});
test('时区:本来就是当地那一天的,改了日期跟着换夏令时;别的(钟面用着外地的时区)不动;在这一页改过的照改的', ()=>{
	const ny = { name: '纽约', en: 'New York', gpsLat: 40.7128, gpsLon: -74.006 }, go = (env, ...keys)=>{ const page = opened('when', env); tap(page, env, ...keys, 'go'); return env.goWhen.mock.calls[0][0].zone; };
	expect(go(envOf({ place: ny, zone: '-05:00' }), 'f:month', ...digits('07'))).toBe('-04:00');
	expect(go(envOf({ place: ny, zone: '+08:00' }), 'f:month', ...digits('07'))).toBe('+08:00');
	expect(go(envOf({ place: ny, zone: '-05:00' }), 'zone', 'zhour:9', 'zminute:30', 'back', 'f:month', ...digits('07'))).toBe('+09:30');
	expect(go(envOf({ place: ny, zone: '+08:00' }), 'zone', 'zauto', 'back')).toBe('-05:00');
});
test('填此刻:真正的现在,照用着的时区写;填了还没去,点「拨过去」才去', ()=>{
	const env = envOf(), page = opened('when', env);
	tap(page, env, 'now'); expect(env.goWhen).not.toHaveBeenCalled();
	tap(page, env, 'go'); expect(env.goWhen).toHaveBeenCalledWith({ date: '2026-12-22', time: '12:05:06', zone: '+08:00' });
	const far = envOf({ zone: '-03:30' }), there = opened('when', far);      // 钟面用着外地的时区:照它写
	tap(there, far, 'now', 'go'); expect(far.goWhen).toHaveBeenCalledWith({ date: '2026-12-22', time: '00:35:06', zone: '-03:30' });
});
test('可看 1200–2999 年:敲不进、加不过去都说一声;不存在的一天不去;应用说去不成,敲过的都还在', ()=>{
	const env = envOf(), page = opened('when', env), wrong = (text)=>expect(foot(page, env)).toEqual(expect.objectContaining({ text, bad: true }));
	tap(page, env, 'n:9'); wrong('可看 1200–2999 年');
	tap(page, env, ...digits('2999'), 'f:year', 'step:1'); wrong('可看 1200–2999 年');
	tap(page, env, ...digits('1582'), ...digits('10'), ...digits('08'), 'go');
	expect(env.goWhen).not.toHaveBeenCalled(); expect(foot(page, env).text).toMatch('改历'); expect(page.view).toBe('when');
	tap(page, env, 'f:year', ...digits('1200'), ...digits('01'), ...digits('01'), 'go'); expect(foot(page, env).text).toMatch('1200 年 1 月 2 日');
	const no = envOf({ goWhen: jest.fn(()=>false) }), kept = opened('when', no);
	tap(kept, no, ...digits('1999'), 'go');
	expect(kept.view).toBe('when'); expect(kept.state.draft.date).toBe('1999-12-21'); expect(foot(kept, no)).toEqual(expect.objectContaining({ text: '头显版可看 1200–2999 年', bad: true }));
	tap(kept, no, 'f:month', 'n:5'); expect(foot(kept, no).bad).toBeFalsy();
});

test('选城市:敲着才查一次,点了当场就去、自己收起;时区是那里正看着的那一天的', async ()=>{
	const search = jest.fn(()=>Promise.resolve([SYDNEY])), env = envOf(), page = opened('place', env, { search });
	tap(page, env, 'k:s', 'k:y', 'k:d'); await later(200);
	expect(search).toHaveBeenCalledTimes(1); expect(search.mock.calls[0]).toEqual(['syd', expect.objectContaining({ date: '2026-12-21' })]);
	tap(page, env, `hit:${SYDNEY.gpsLat},${SYDNEY.gpsLon}`);
	expect(env.goPlace).toHaveBeenCalledWith({ name: '悉尼', en: 'Sydney', gpsLat: -33.8688, gpsLon: 151.2093, zone: '+11:00' });      // 南半球十二月是夏令时
	expect(page.view).toBe(null);
	// 收起以后旧的查找不再作数
	page.open('place', env); page.act('k:s', env); page.close(); await later(200);
	expect(search).toHaveBeenCalledTimes(1);
});
test('换地方看的还是这一刻:时区按那里那一刻算,夏令时换的那天、跨日都对', ()=>{
	const zone = (date, time, from, place)=>{ const env = envOf({ date, time, zone: from }), page = opened('place', env); page.state.found = [place]; page.act(`hit:${place.gpsLat},${place.gpsLon}`, env); return env.goPlace.mock.calls[0][0].zone; }, NY = saved[1].place;
	expect(zone('2026-03-08', '12:00:00', '+08:00', NY)).toBe('-05:00');      // 北京 3 月 8 日中午,纽约还是 7 日夜里,没换
	expect(zone('2026-03-09', '14:00:00', '+08:00', NY)).toBe('-04:00');
	expect(zone('2026-11-02', '10:00:00', '+08:00', NY)).toBe('-05:00');
	expect(zone('2026-11-01', '10:00:00', '+08:00', NY)).toBe('-04:00');      // 纽约还是 10 月 31 日
	expect(zone('1200-01-02', '03:00:00', '+08:00', NY)).toMatch(/^-0[45]:\d\d$/);
});
test('存过的盘用过的地方当场列着,手写过的坐标也在;点眼下这一处 = 不用去', ()=>{
	const env = envOf(), page = opened('place', env), hits = ()=>keysOf(page, env, 'view').filter((b)=>b.id.startsWith(`${MOMENT_ID}hit:`));
	expect(hits().map((b)=>[b.label, !!b.active])).toEqual([['北京', true], ['纽约', false], ['67°36′S 62°52′E', false]]);
	tap(page, env, 'hit:40.7128,-74.006');
	expect(env.goPlace).toHaveBeenCalledWith({ name: '纽约', en: 'New York', gpsLat: 40.7128, gpsLon: -74.006, zone: '-05:00' });
	page.open('place', env); tap(page, env, 'hit:39.9042,116.4074');
	expect(page.view).toBe(null); expect(env.goPlace).toHaveBeenCalledTimes(1);
});
test('写经纬度:从眼下这一处改起;改了就去,没有地名;一个字没改不去', ()=>{
	const env = envOf(), page = opened('place', env);
	tap(page, env, 'coords', ...digits('54'), ...digits('48'), ...digits('68'), ...digits('18'), 'half:s', 'half:w');
	expect(foot(page, env).text).toBe('54°48′S 68°18′W');
	tap(page, env, 'coords-ok');
	expect(env.goPlace).toHaveBeenCalledWith({ name: '', en: '', gpsLat: -54.8, gpsLon: -68.3, zone: '-03:00' }); expect(page.view).toBe(null);
	page.open('place', env); tap(page, env, 'coords', 'coords-ok');
	expect(page.view).toBe(null); expect(env.goPlace).toHaveBeenCalledTimes(1);
	const no = envOf({ goPlace: jest.fn(()=>false) }), kept = opened('place', no);
	tap(kept, no, 'coords', 'half:s', 'coords-ok'); expect(kept.view).toBe('coords'); expect(foot(kept, no)).toEqual(expect.objectContaining({ text: '头显版可看 1200–2999 年', bad: true }));
});
test('经纬度正好写成 0°、0°:那里查不出时区,留着正用的,不换成北京的;差一分的照查到的', ()=>{
	const ny = { name: '纽约', en: 'New York', gpsLat: 40.7128, gpsLon: -74.006 }, go = (...keys)=>{ const env = envOf({ place: ny, zone: '-05:00' }), page = opened('place', env); tap(page, env, 'coords', ...keys, 'coords-ok'); expect(page.view).toBe(null); return env.goPlace.mock.calls[0][0]; }, zero = [...digits('00'), ...digits('00'), ...digits('000')];
	expect(go(...zero, ...digits('00'))).toEqual(expect.objectContaining({ gpsLat: 0, gpsLon: 0, zone: '-05:00' }));
	expect(go(...zero, ...digits('01'), 'half:e').zone).toBe('+00:00');
});
test('在这里选过的城市拿去起盘:两种语言的名字、所在地都还在;手写的坐标没有地名', ()=>{
	const env = envOf(), page = opened('place', env), base = profileToFields({ id: 'x', name: 'x', date: '2026-12-21', time: '20:15:33', zone: '+08:00', place: { ...BEIJING, region: '中国', lat: '39n54', lon: '116e24' } });
	page.state.found = [SYDNEY]; page.act(`hit:${SYDNEY.gpsLat},${SYDNEY.gpsLon}`, env);
	const t = base.time.value, cast = (lat, lon, place)=>skyProfile(fieldsAtMoment(base, { time: t, lat, lon, place }), 'new', null);
	expect(cast(-33.8688, 151.2093, 'Sydney').place).toEqual(expect.objectContaining({ name: '悉尼', en: 'Sydney', lat: '33s52', lon: '151e12' }));
	expect(cast(-54.8, -68.3, '').place).toEqual(expect.objectContaining({ name: '', gpsLat: -54.8 }));
});

test.each(['zh', 'en'])('%s:每一页都排得下、不截字、不重叠,板高一样;在「时间」页与「视角」页都一样', (lang)=>{
	setLang(lang);
	const k = lang === 'en' ? 0.88 : 1, bad = [], heights = {}, env = envOf(), bare = envOf({ place: { name: '', en: '', gpsLat: -67.6, gpsLon: -178.98 }, zone: '-12:00' });
	const go = (kind, e, ...keys)=>{ const page = opened(kind, e); keys.forEach((x)=>page.act(x, e)); return [`${kind} ${keys.join(' ')}`, page, e, kind === 'when' ? 'time' : 'view']; };
	const typing = go('place', env, 'k:s'), lost = go('place', env, 'k:s'), many = go('place', env, 'k:s');
	Object.assign(lost[1].state, { found: [], finding: false });
	Object.assign(many[1].state, { finding: false, found: Array.from({ length: 14 }, (_, i)=>({ name: '彭水苗族土家族自治县', en: 'Santa Cruz de la Sierra', gpsLat: i, gpsLon: -163.1, area: { zh: '湘西土家族苗族自治州', en: 'Central African Republic' } })) });
	[
		go('when', env), go('when', env, 'n:1'), go('when', env, 'n:9'), go('when', env, 'f:minute', 'n:0', 'n:7'), go('when', env, 'f:month', 'n:2', 'n:3', 'n:1', 'go'), go('when', bare), go('when', env, 'f:year', 'n:1', 'n:2', 'n:0', 'n:0', 'n:0', 'n:1', 'n:0', 'n:1', 'go'),
		go('when', env, 'zone'), go('when', bare, 'zone', 'zstep:-1'), go('place', env), go('place', bare), typing, lost, many,
		go('place', env, 'coords'), go('place', bare, 'coords', 'f:lon', 'n:1'), go('place', bare, 'coords', 'n:9', 'n:0'), go('place', bare, 'coords', 'n:9', 'n:9'),
	].forEach(([tag, page, e, tab])=>{
		const l = lay(page, e, tab), bs = l.buttons.filter((b)=>b.id.startsWith(MOMENT_ID));
		(heights[tab] = heights[tab] || new Set()).add(l.height);
		if(l.overflow){ bad.push(`${tag} 太高`); }
		if(!bs.some((b)=>b.id === `${MOMENT_ID}back`)){ bad.push(`${tag} 没有返回`); }
		bs.forEach((b, i)=>{
			if(b.h < 84 || b.w < 84 || b.x < 40 || b.x + b.w > PANEL_W - 40 || b.y + b.h > l.height){ bad.push(`${tag} ${b.id} 大小或位置`); }
			if(textWidth(b.label, 38) * k > b.w - 20){ bad.push(`${tag} ${b.id} ${b.label} 截字`); }
			if(b.sub && !/hit:/.test(b.id) && textWidth(b.sub, 32) * k > b.w - 20){ bad.push(`${tag} ${b.id} ${b.sub} 截字`); }
			if(lang === 'en' && HAN.test(b.label + (b.sub || ''))){ bad.push(`${tag} ${b.id} ${b.label} 汉字`); }
			if(bs.findIndex((o)=>o.id === b.id) !== i){ bad.push(`${tag} ${b.id} 两个`); }
			l.buttons.forEach((o)=>{ if(o !== b && b.x < o.x + o.w && o.x < b.x + b.w && b.y < o.y + o.h && o.y < b.y + b.h){ bad.push(`${tag} ${b.id} × ${o.id}`); } });
		});
		l.labels.forEach((t)=>{
			if(lang === 'en' && HAN.test(t.text)){ bad.push(`${tag} 「${t.text}」汉字`); }
			const px = t.big ? 46 : (t.note ? 32 : t.size || 34);
			if(t.w && textWidth(t.text, px) * k > t.w * (t.note ? 2 : 1)){ bad.push(`${tag} 「${t.text}」写不下`); }
		});
	});
	expect(bad).toEqual([]);
	expect(Object.values(heights).map((x)=>x.size)).toEqual([1, 1]);
});
