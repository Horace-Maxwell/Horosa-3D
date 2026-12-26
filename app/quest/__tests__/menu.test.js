// 菜单:改版前点得到的,改版后都还点得到(三个模块、两种语言);每一页排得下、不重叠、字不截;按钮长什么样只看它是什么;首页的几颗按下去真的去办;返回总在一处、回到来的地方。
import { setLang, L } from '../questI18n';
import { loadCatalog } from './helpers/skyWorld';
import { paperPens } from './helpers/ballWorld';
import before from './helpers/menuBefore.json';
import { chartMenu, kindOf, pdMenu, poke, reach, skyMenu, walk } from './helpers/menuWorld';
import { cuts, faults } from './helpers/panelInk';
import { PLAY_SPEEDS } from '../panes/skyPanel';
import { runXrAction } from '../questXrBridge';
import { STAY_SECONDS } from '../xr/panelController';
import { hitPanel, layoutPanel, looksOf, pagesOf, PANEL_H, PANEL_W, textWidth } from '../xr/xrPanel';
import { STYLE_PLAIN } from '../../components/astro3d/astro3dMain/sceneConst';
import { HOUSE_SYSTEM_OPTIONS } from '../../constants/AstroConst';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);
	return Object.assign({}, m.exports, jest.requireActual('./helpers/fatLines').fatLines(m.exports));
});
jest.mock('../../services/planetarium', ()=>({ fetchPlanetariumState: jest.fn(()=>new Promise(()=>{})), fetchPlanetariumEphemeris: jest.fn(()=>new Promise(()=>{})) }));

let cat = null, lift = null;
beforeAll(async ()=>{ lift = paperPens(); cat = await loadCatalog(); });
afterAll(()=>{ if(lift){ lift(); } setLang('en'); });
beforeEach(()=>{ localStorage.clear(); });

const ROOMY = { environmentBlendMode: 'alpha-blend' };
const WORLDS = {
	sky: ()=>skyMenu(cat), 'sky-room': ()=>skyMenu(cat, { session: ROOMY }), ball: ()=>chartMenu(cat), 'ball-in': ()=>chartMenu(cat, { inside: true, session: ROOMY }), plain: ()=>chartMenu(cat, { look: STYLE_PLAIN }), pd: ()=>pdMenu({ session: ROOMY }),
};
const setOf = (v)=>new Set((Array.isArray(v) ? v : v.split(' ')).filter(Boolean));
// 写明了的合并:左边那颗没了,点右边这颗是同一件事
const MERGED = [
	[/^play:0$/, 'local:play'], [/^ball:play:stop$/, 'local:play'], [/^ball:spin$/, 'style:spin'], [/^profile:\*$/, 'chart:load:*'], [/^ball:pick:bodyColor:(\w+)$/, (m)=>`style:color:${m[1]}`], [/^tab:(looks|show|marks|circles|text|style)$/, 'tab:look'],
];
const heir = (id)=>{ const hit = MERGED.map(([re, to])=>{ const m = re.exec(id); return m ? (typeof to === 'function' ? to(m) : to) : null; }).find(Boolean); return hit || id; };

describe.each(['zh', 'en'])('%s', (lang)=>{
	beforeEach(()=>setLang(lang));
	test.each(Object.keys(WORLDS))('%s:改版前点得到的都还在', (name)=>{
		const m = WORLDS[name]();
		try{
			const seen = poke(m, walk(m)), kinds = new Set([...seen].map(kindOf)), lost = [...setOf(before[`${name}|${lang}`])].filter((id)=>!kinds.has(id) && !kinds.has(heir(id)));
			expect(lost).toEqual([]);
		}finally{ m.close(); }
	});
});

// 人起的、星表里的名字可长可短,一格写不下就截:这些不算毛病
const NAMED = (s, l)=>[...(s.profiles || []).map((p)=>p.label), (s.card || {}).name, s.summary, ...l.buttons.filter((b)=>/^(profile|chart:(load|hit|house|z)|sky-at:(hit|load)):|^chart:zodiac$/.test(b.id)).flatMap((b)=>[b.label, b.sub])].filter(Boolean);
const HAN = /[㐀-鿿]/;
// 坏消息都写在说明那一行上:星空没取到、盘算不出、正在算
const STATES = {
	sky: ()=>skyMenu(cat), 'sky 没取到': ()=>{ const m = skyMenu(cat, { state: 'failed' }); m.frame(72 * 6); return m; }, ball: ()=>chartMenu(cat), 'ball 站在球心': ()=>chartMenu(cat, { inside: true, session: ROOMY }), plain: ()=>chartMenu(cat, { look: STYLE_PLAIN }),
	'plain 算不出': ()=>{ const m = chartMenu(cat, { look: STYLE_PLAIN }); m.app.lost = L('计算引擎停了,过一会儿再试', 'The calculation engine stopped. Try again in a moment.'); return m; }, 'ball 正在算': ()=>{ const m = chartMenu(cat); m.app.busy = true; return m; }, pd: ()=>pdMenu({ session: ROOMY }),
};

describe.each(['zh', 'en'])('版面(%s)', (lang)=>{
	beforeEach(()=>setLang(lang));
	test.each(Object.keys(STATES))('%s:走遍每一页 —— 不出板、不重叠、字不截;返回总在一处;开关不当几选一;要紧的按钮至多一颗', (name)=>{
		const m = STATES[name](), bad = new Set(), backs = new Set();
		m.onLook = (l, s)=>{
			const at = `${l.tab}${l.back ? `/${l.back}` : ''}`, tall = ['home', 'time', 'looks', 'show', 'marks', 'circles', 'text'].includes(l.tab) && !l.back;
			faults(l, tall ? 96 : 84).concat(cuts(l, NAMED(s, l))).forEach((x)=>bad.add(`${at} ${x}`));
			const tabs = l.buttons.filter((b)=>/^tab:/.test(b.id) && (l.tabs || []).includes(b.id.slice(4)) && b.y < 100), back = l.buttons.filter((b)=>b.kind === 'back');
			if(l.back){
				if(back.length !== 1 || back[0].id !== l.back){ bad.add(`${at} 返回有 ${back.length} 颗`); }
				if(tabs.length){ bad.add(`${at} 点进去的页还画着页签`); }
				if(!l.title){ bad.add(`${at} 没写这是哪一页`); }
				back.forEach((b)=>backs.add(`${b.x},${b.y},${b.h}`));
			}else if(back.length || tabs.length !== 7){ bad.add(`${at} 返回 ${back.length} 颗,页签 ${tabs.length} 个`); }
			l.buttons.forEach((b)=>{
				if(/…$/.test(b.label || '') && !NAMED(s, l).includes(b.label)){ bad.add(`${at} ${b.id} 「${b.label}」看着像截了一半`); }      // 「还有下文」也不用省略号写:在头显里分不出来
				if(b.kind === 'toggle' && b.active){ bad.add(`${at} ${b.id} 是开关,却写成几选一`); }
				if(b.on && b.kind !== 'toggle'){ bad.add(`${at} ${b.id} 有开关,画法不是开关`); }
				if(lang === 'en' && HAN.test(`${b.label}${b.sub || ''}`) && !NAMED(s, l).some((x)=>x === b.label || x === b.sub) && b.id !== 'lang:zh'){ bad.add(`${at} ${b.id} 「${b.label}」有汉字`); }
			});
			if(l.buttons.filter((b)=>b.primary).length > 1){ bad.add(`${at} 要紧的按钮多于一颗:${l.buttons.filter((b)=>b.primary).map((b)=>b.id).join(' ')}`); }
		};
		try{ poke(m, walk(m)); expect([...bad]).toEqual([]); expect(backs.size).toBeLessThanOrEqual(1); }finally{ m.close(); }
	});
	test('七个页签:头两个、末两个三个模块一样;「显示」记着上回看的那一小页', ()=>{
		[WORLDS.sky, WORLDS.ball, WORLDS.pd].forEach((make)=>{
			const m = make(); m.ctl.setOpen(true);
			const { tabs } = m.ctl.layout; expect(tabs).toHaveLength(7); expect([tabs[0], tabs[1], tabs[5], tabs[6]]).toEqual(['home', 'time', 'look', 'more']);
			m.tap('tab:look'); const kids = looksOf(m.ctl.state), last = kids[kids.length - 1]; expect(kids.length).toBeGreaterThan(1); expect(m.ctl.tab).toBe(kids[0]);
			m.tap(`tab:${last}`); m.tap('tab:home'); m.tap('tab:look'); expect(m.ctl.tab).toBe(last);
			expect(m.find('tab:look').active).toBe(true);
			m.close();
		});
	});
});

describe('点哪儿算点着', ()=>{
	const lay = ()=>{ const m = WORLDS.ball(); m.ctl.setOpen(true); m.tap('tab:time'); m.tap('ball:drag'); const { layout } = m.ctl; m.close(); return layout; };
	const at = (l, x, y)=>{ const b = hitPanel(l, x / PANEL_W, 1 - y / PANEL_H); return b ? b.id : null; };
	test('差一点点也算(十个单位以内,取最近的);拖杆、退出、删除要正正点着;此刻不起作用的点不着', ()=>{
		const l = lay(), track = l.buttons.find((b)=>b.kind === 'track'), back = l.buttons.find((b)=>b.kind === 'back'), play = l.buttons.find((b)=>b.id === 'local:play');
		expect([at(l, back.x + back.w + 9, back.y + 40), at(l, back.x + back.w + 12, back.y + 40)]).toEqual([back.id, null]);
		expect(at(l, play.x + play.w / 2, play.y + play.h + 9)).toBe('local:play');
		const free = [[track.x - 5, track.y + track.h / 2], [track.x + track.w + 5, track.y + track.h / 2]].filter(([x, y])=>!l.buttons.some((b)=>b !== track && x > b.x - 12 && x < b.x + b.w + 12 && y > b.y - 12 && y < b.y + b.h + 12));
		expect(free.length).toBeGreaterThan(0); free.forEach((p)=>expect(at(l, ...p)).toBeNull());
		expect(at(l, track.x + track.w / 2, track.y + track.h / 2)).toBe(track.id);
		const one = (b)=>({ ...l, buttons: [{ id: 'x', kind: 'plain', x: 100, y: 300, w: 200, h: 90, label: 'x', ...b }] });
		expect(at(one({}), 95, 340)).toBe('x');
		[{ kind: 'danger' }, { armed: true }, { off: true }].forEach((b)=>expect([b, at(one(b), 95, 340)]).toEqual([b, null]));
		expect([at(one({ kind: 'danger' }), 150, 340), at(one({ off: true }), 150, 340)]).toEqual(['x', null]);
	});
});

describe('按下、开合', ()=>{
	test('捏下就亮(办不办由会话那边叫 click);手丢了就灭掉、不办', ()=>{
		const m = WORLDS.sky(); m.ctl.setOpen(true); m.did.length = 0; m.ctl.dirty.panel = false;
		const b = m.find('module:chart3d');
		expect(m.ctl.pressDown(m.at(b))).toBe('module:chart3d'); expect([m.ctl.pressed, m.ctl.dirty.panel, m.did]).toEqual(['module:chart3d', true, []]);
		m.ctl.tick(1); expect(m.ctl.pressed).toBe('module:chart3d');      // 捏着不放:一直亮着
		m.ctl.dirty.panel = false; m.ctl.pressCancel(); expect([m.ctl.pressed, m.ctl.dirty.panel, m.did]).toEqual([null, true, []]);
		m.ctl.pressDown(m.at(b)); m.tap('module:chart3d'); expect(m.did).toContainEqual(['module', 'chart3d']);
		m.close();
	});
	test('头一回打开是首页;一分钟里再开还在原来那一页,过了就回首页;生日录到一半、放回手里的星,多久都回原来那一页', ()=>{
		const m = WORLDS.ball(), wait = (s)=>{ m.ctl.setOpen(false); for(let i = 0; i < s; i += 1){ m.ctl.tick(1); } }, again = (keep)=>{ m.ctl.setOpen(true, keep); return m.ctl.tab; };
		expect(STAY_SECONDS).toBe(60);
		m.ctl.setOpen(true); expect(m.ctl.tab).toBe('home');
		m.tap('tab:find'); wait(59); expect(again()).toBe('find');
		wait(61); expect(again()).toBe('home');
		m.tap('tab:look'); const was = m.ctl.tab; wait(90); expect(again(true)).toBe(was);
		m.tap('tab:home'); m.tap('chart:new'); m.tap('chart:n:1'); m.tap('chart:n:9'); m.tap('chart:n:9'); m.tap('chart:n:0'); expect(m.ctl.tab).toBe('chart');
		wait(90); expect(again()).toBe('chart'); expect(m.ids()).toContain('chart:n:1');
		m.close();
	});
});

describe('首页的几颗', ()=>{
	beforeEach(()=>setLang('zh'));
	test('没进过「天象」就点「带我看今晚」:先备单子、收起菜单,等单子来了再走', ()=>{
		const m = WORLDS.sky(); m.ctl.setOpen(true); m.tap('tour');
		expect(m.ctl.open).toBe(false); m.frame(72 * 3);
		m.ctl.setOpen(true); expect(m.find('tour')).toMatchObject({ label: '停下' }); m.tap('tour'); expect(m.find('tour').label).toBe('带我看今晚');
		m.close();
	});
	test('化成盘:天文馆首页三颗、3D 星盘首页一颗;点了菜单收起,开着时亮着 / 换成「回去」', ()=>{
		const m = WORLDS.sky(); m.ctl.setOpen(true); expect(m.ids().filter((x)=>/^flat:/.test(x))).toEqual(['flat:astro', 'flat:guolao', 'flat:india']);
		expect(m.svc.flat.warmed).toBeGreaterThan(0);      // 首页一开就悄悄备着
		m.tap('flat:guolao'); expect([m.ctl.open, m.svc.flat.asked]).toEqual([false, ['guolao']]); m.ctl.setOpen(true); expect(m.ids().filter((x)=>/^flat:/.test(x))).toEqual(['flat:astro', 'flat:guolao', 'flat:india', 'flat:back']); expect(m.ids().filter((x)=>/^flat:/.test(x) && m.find(x).active)).toEqual(['flat:guolao']);
		m.tap('flat:back'); expect([m.ctl.open, m.svc.flat.on]).toEqual([false, false]); m.close();
		['ball', 'plain'].forEach((k)=>{ const b = WORLDS[k](), { flat } = b.w.services; b.ctl.setOpen(true); b.tap('flat:open'); expect([b.ctl.open, flat.asked]).toEqual([false, ['astro']]); b.ctl.setOpen(true); b.tap('flat:back'); expect([b.ctl.open, flat.on]).toEqual([false, false]); b.close(); });
	});
	test('「拖动时间」「今天前后」点进去就是那一页,「返回」回到首页', ()=>{
		const m = WORLDS.ball(); m.w.services.flat = null; m.ctl.setOpen(true); m.tap('ball:drag');      // 化不成平面盘的场合,首页那一格是它
		expect([m.ctl.tab, m.ctl.layout.back, m.ids().includes('ball:track:time')]).toEqual(['time', 'ball:back', true]);
		m.tap('ball:back'); expect([m.ctl.tab, m.ctl.layout.back || null]).toEqual(['home', null]);
		m.tap('tab:time'); m.tap('ball:drag'); m.tap('ball:back'); expect(m.ctl.tab).toBe('time');      // 从「时间」页点进来的,回「时间」页
		m.close();
		const p = pdMenu(); p.ctl.setOpen(true); p.tap('tab:events'); const rowsOf = ()=>p.ids().filter((x)=>/^pd:row/.test(x)); p.tap('pd:age:-10'); p.tap('pd:age:-10'); const old = rowsOf(); p.tap('tab:home');
		p.tap('pd:today'); expect(p.ctl.tab).toBe('events'); const near = rowsOf(); expect(near).not.toEqual(old); expect(near).not.toContain('pd:row:0');
		p.ctl.refresh(); expect(rowsOf()).toEqual(near); p.close();      // 换页时没把刚翻到的那一页又翻回头
	});
	test('点进去再点进去:一层一层退,最后回到首页', ()=>{
		const m = WORLDS.sky(); m.ctl.setOpen(true); m.tap('tab:view'); expect([m.ctl.tab, m.ctl.layout.back]).toEqual(['view', 'back']);
		m.tap('sky-at:place'); expect(m.ctl.layout.back).toBe('sky-at:back'); m.tap('sky-at:back'); expect([m.ctl.tab, m.ctl.layout.back]).toEqual(['view', 'back']);
		m.tap('back'); expect(m.ctl.tab).toBe('home'); m.close();
	});
	test('一天一秒地走着,停下再走:还是那么快', ()=>{
		const m = WORLDS.sky(); m.ctl.setOpen(true); m.tap('tab:time'); m.tap('play:86400'); expect(m.speed()).toBe(86400);
		m.tap('tab:home'); m.tap('local:play'); expect(m.speed()).toBe(0); expect(m.find('local:play').sub).toBe('每秒走 1 天');      // 第二行写的是会以多快走
		m.tap('local:play'); expect(m.speed()).toBe(86400); m.close();
		const b = WORLDS.ball(); b.ctl.setOpen(true); b.tap('tab:time'); b.tap('ball:play:day'); b.tap('local:play'); expect(b.e.playing).toBe(false); b.tap('local:play'); expect([b.e.playing, b.e.set.speed]).toEqual([true, 'day']); b.close();
	});
	test('每一档快慢,正着走、倒着走,播放那一颗都写得全', ()=>{
		['zh', 'en'].forEach((lang)=>{
			setLang(lang); const bad = [], say = (m, at)=>['tab:home', 'tab:time'].forEach((id)=>{ m.tap(id); const b = m.find('local:play'), room = b.w - 92 - 18; if(textWidth(b.sub, 28) * 0.92 > room){ bad.push(`${at} ${id} ${b.sub}`); } });
			const m = WORLDS.sky(); m.ctl.setOpen(true); [false, true].forEach((back)=>{ if(back){ m.page.play('back'); } [...PLAY_SPEEDS.slice(1), 360, 1000].forEach((v)=>{ m.page.play(v); m.ctl.refresh(); say(m, `${v} ${back}`); }); }); m.close();
			const b = WORLDS.ball(); b.ctl.setOpen(true); [1, -1].forEach((way)=>{ b.e.back = way; ['real', 'minute', 'six', 'half', 'two', 'day', 'week', 'month', 'year'].forEach((k)=>{ b.e.set = { ...b.e.set, speed: k }; b.ctl.refresh(); say(b, `${k} ${way}`); }); }); b.close();
			expect(bad).toEqual([]);
		});
	});
	test('面板上的快慢都是真有的那几档', ()=>{
		const m = WORLDS.sky(), ids = [...walk(m)].filter((id)=>/^play:-?\d/.test(id)).map((id)=>Number(id.slice(5)));
		expect(ids.length).toBeGreaterThan(8); ids.forEach((v)=>expect(PLAY_SPEEDS).toContain(v)); m.close();
	});
	test('简洁画法没有自己的时钟:首页没有播放、没有拨天的加减,写明是出生时间', ()=>{
		const m = WORLDS.plain(); m.ctl.setOpen(true);
		expect(m.ids().filter((id)=>/^(local:play|time:[+-]ball:|ball:(play|drag))/.test(id))).toEqual([]);
		expect(m.ids()).toEqual(expect.arrayContaining(['time:+1h', 'time:-1d', 'chart:when'])); expect(m.ctl.layout.labels.map((l)=>l.text).join()).toMatch(/出生时间/); expect(m.find('now').label).toBe('起此刻的盘'); m.close();
	});
	test('每一页都走得到;没有应用那一面时也有「更多」,退得出去', ()=>{
		Object.values(WORLDS).forEach((make)=>{ const m = make(); m.ctl.setOpen(true); pagesOf(m.ctl.state).forEach((k)=>{ const lay = layoutPanel({ ...m.ctl.state, tab: k }); expect([k, lay.tab]).toEqual([k, k]); }); m.close(); });
		const lay = layoutPanel({ tab: 'more' }); expect(lay.buttons.map((b)=>b.id)).toContain('exit');
	});
});

// 复查找出来的:每一条都先照原样重现过
describe('录到一半、留着没收的', ()=>{
	beforeEach(()=>setLang('zh'));
	const away = (m, s = 100)=>{ m.ctl.setOpen(false); for(let i = 0; i < s; i += 1){ m.ctl.tick(1); } m.ctl.setOpen(true); }, type = (m, text, id = 'chart:n:')=>Array.from(text).forEach((d)=>m.tap(`${id}${d}`)), applied = (m)=>m.did.filter((x)=>x[0] === 'apply');
	test.each([['ball', 'tab:home'], ['plain', 'tab:home'], ['plain', 'tab:time'], ['pd', 'tab:home'], ['pd', 'tab:time']])('%s 从 %s 敲了时间再「返回」:落在「命盘」页,「起盘」亮着;点它才换过去', (name, door)=>{
		const m = WORLDS[name](); m.ctl.setOpen(true); if(door !== 'tab:home'){ m.tap(door); }
		m.tap(m.find('chart:when') ? 'chart:when' : 'chart:new'); type(m, '1991'); m.tap('chart:back');
		expect([m.ctl.tab, m.ctl.layout.back, applied(m)]).toEqual(['chart', null, []]); expect(m.find('chart:cast')).toMatchObject({ primary: true });
		m.tap('chart:cast'); expect(applied(m).map((x)=>x.slice(2))).toEqual([['1991-06-15', '08:30:00']]); m.close();
	});
	test('「改时间」那一页上就能起盘:右下角;没改 = 点不着,改了就亮,点了当场换过去', ()=>{
		const m = WORLDS.plain(); m.ctl.setOpen(true); m.tap('chart:when');
		expect(m.find('chart:cast')).toMatchObject({ off: true }); expect(m.ctl.click('panel', m.at(m.find('chart:cast')))).toBeNull();
		const right = (l)=>Math.max(...l.buttons.filter((b)=>b.y === l.buttons.find((x)=>x.id === 'chart:cast').y).map((b)=>b.x)); expect(m.find('chart:cast').x).toBe(right(m.ctl.layout));
		type(m, '1991'); expect(m.find('chart:cast').off).toBeUndefined(); expect(m.ctl.layout.buttons.filter((b)=>b.primary).map((b)=>b.id)).toEqual(['chart:cast']);
		m.tap('chart:cast'); expect(applied(m)).toEqual([['apply', 'a', '1991-06-15', '08:30:00']]); expect([m.ctl.tab, m.ctl.layout.back, m.ctl.state.chart.draft]).toEqual(['chart', null, false]); m.close();
		// 月份只敲了一位就来点:那一位也算数
		const n = WORLDS.plain(); n.ctl.setOpen(true); n.tap('chart:when'); n.tap('chart:f:month'); n.tap('chart:n:1'); expect(n.find('chart:cast')).toMatchObject({ primary: true }); n.tap('chart:cast'); expect(applied(n)).toEqual([['apply', 'a', '1990-01-15', '08:30:00']]); n.close();
	});
	test('一格都没改就「返回」:回到来的地方,什么也不留;只看了看「存过的」也一样', ()=>{
		['chart:new', 'chart:saved'].forEach((id)=>{
			const m = WORLDS.ball(); m.ctl.setOpen(true); m.tap(id); m.tap('chart:back'); expect([id, m.ctl.tab, m.ctl.state.chart.draft]).toEqual([id, 'home', false]);
			m.tap('tab:find'); away(m); expect([id, m.ctl.tab]).toEqual([id, 'home']); m.tap('tab:chart'); expect(m.ids()).not.toContain('chart:undo'); m.close();
		});
		const m = WORLDS.ball(); m.ctl.setOpen(true); m.tap('chart:new'); m.tap('chart:place'); m.tap('chart:back'); expect([m.ctl.tab, m.ctl.state.chart.draft]).toEqual(['home', false]); m.close();
		// 点了「新建」就走开、一格没敲:不为它留着
		const n = WORLDS.ball(); n.ctl.setOpen(true); n.tap('chart:new'); away(n); expect(n.ctl.tab).toBe('home'); n.tap('tab:chart'); expect(n.ids()).toEqual(expect.arrayContaining(['chart:cast', 'chart:new'])); expect(n.ids()).not.toContain('chart:undo'); n.close();
	});
	// 点进去的路,最后一颗是那张小页上才有的
	test.each([
		['关于', 'sky', ['tab:more', 'about:open'], 'tab:more', 'exit'], ['关于(3D 星盘)', 'ball', ['tab:more', 'about:open'], 'tab:more', 'exit'], ['细调里的颜色', 'ball', ['tab:look', 'tab:style', 'style:go:colors'], 'tab:look', 'style:go:colors'],
		['打字找星的键盘', 'sky', ['findcat:search', 'findcat:search:k:v'], 'tab:find', 'findcat:bodies'], ['存过的命盘', 'ball', ['chart:saved'], 'tab:chart', 'chart:cast'], ['改名', 'pd', ['tab:chart', 'chart:rename'], 'tab:chart', 'chart:cast'],
		['拨到某一刻(一个数也没敲)', 'sky', ['tab:time', 'sky-at:when'], 'tab:time', 'sky-at:when'], ['天空读数', 'sky', ['tab:time', 'sky-read'], 'tab:time', 'sky-read'], ['敲度数', 'pd', ['tab:find', 'pd:cat:key', 'pd:turn:1', 'pd:turn:1', 'pd:turn:1', 'pd:set:key:User', 'pd:pad:open'], 'tab:find', 'pd:cat:key'],
	])('收起久了回到首页:%s 也收好,点到那一页是它头一张', (_, name, path, tab, want)=>{
		const m = WORLDS[name](); m.ctl.setOpen(true); path.forEach((id)=>m.tap(id)); expect(m.ctl.layout.back).toBeTruthy();
		away(m); expect(m.ctl.tab).toBe('home'); m.tap(tab); expect([m.ctl.layout.back, m.ids().includes(want)]).toEqual([null, true]); m.close();
	});
	test('真改过的草稿不丢:回了首页、换了模块,「命盘」页上还在,「起盘」亮着;小页都收起', ()=>{
		const m = WORLDS.ball(); m.ctl.setOpen(true); m.tap('chart:new'); type(m, '1991'); m.tap('chart:back'); m.tap('tab:find');
		away(m); expect(m.ctl.tab).toBe('home'); m.tap('tab:chart'); expect(m.find('chart:cast')).toMatchObject({ primary: true }); expect(m.ids()).toContain('chart:undo');
		m.tap('chart:saved'); m.app.aboutPage.act('open'); m.tap('chart:back'); m.tap('chart:zone'); m.tap('chart:back'); m.app.chartPage.act('saved', { profile: m.app.profile, profiles: m.app.profiles, options: m.app.options, now: 0 });
		runXrAction('module:pdsphere', { module: 'chart3d', switchModule: ()=>{}, chartPage: m.app.chartPage, aboutPage: m.app.aboutPage });
		expect([m.app.chartPage.state.view, m.app.chartPage.state.draft.date, m.app.aboutPage.page]).toEqual(['main', '1991-06-15', null]); m.close();
	});
	test('敲到一半的时刻、度数:板收一下再回来还在', ()=>{
		const m = WORLDS.sky(); m.ctl.setOpen(true); m.tap('tab:time'); m.tap('sky-at:when'); type(m, '203', 'sky-at:n:'); const typed = m.find('sky-at:f:year').label;
		m.frame(3); m.ctl.setOpen(false); m.frame(72 * 5); m.ctl.setOpen(true, true); expect([typed, m.find('sky-at:f:year').label]).toEqual(['203_', '203_']);
		m.ctl.setOpen(false); m.frame(72 * 5); m.ctl.setOpen(true); expect(m.find('sky-at:f:year').label).toBe('203_'); m.close();
		const p = pdMenu(); p.ctl.setOpen(true); ['tab:find', 'pd:cat:key', 'pd:turn:1', 'pd:turn:1', 'pd:turn:1', 'pd:set:key:User', 'pd:pad:open', 'pd:pad:n:1'].forEach((id)=>p.tap(id)); const was = p.ctl.layout.labels.map((l)=>l.text);
		p.ctl.setOpen(false); p.ctl.tick(1); p.ctl.setOpen(true); expect(p.ctl.layout.labels.map((l)=>l.text)).toEqual(was); p.close();
	});
});

describe('首页写的与做的对得上', ()=>{
	beforeEach(()=>setLang('zh'));
	test('平面上选的快慢(360、1000 倍)不在头显的单子里:照样写「暂停」、写明多快,一点就停,再点接着原来的快慢', ()=>{
		[[360, '每秒走 6 分钟', '6 minutes per second'], [1000, '每秒走约 17 分钟', 'About 17 min per second']].forEach(([v, zh, en])=>{
			const m = WORLDS.sky(); m.page.play(v); m.ctl.setOpen(true);
			expect([m.ctl.running, m.find('local:play').label, m.find('local:play').sub]).toEqual([true, '暂停', zh]);
			setLang('en'); m.ctl.refresh(); expect(m.find('local:play').sub).toBe(en); setLang('zh'); m.ctl.refresh();
			m.tap('local:play'); expect([m.speed(), m.ctl.running, m.find('local:play').label, m.find('local:play').sub]).toEqual([0, false, '播放', zh]);
			m.tap('local:play'); expect(m.speed()).toBe(v);
			m.tap('tab:time'); m.tap('play:back'); expect(m.find('local:play').sub).toBe(zh.replace('走', '倒走'));
			setLang('en'); ['tab:home', 'tab:time'].forEach((id)=>{ m.tap(id); expect(cuts(m.ctl.layout)).toEqual([]); }); setLang('zh'); m.close();
		});
	});
	test('3D 星盘正换画法:首页与「时间」页还是原来那几颗,可都点不着;换好了才是新的', ()=>{
		const frozen = /^(now$|time:|local:play$|ball:|chart:(when|place)$)/, look = (m)=>m.ctl.layout.buttons.map((b)=>[b.id, b.x, b.y]);
		['tab:home', 'tab:time'].forEach((tab)=>{
			const m = WORLDS.ball(); m.ctl.setOpen(true); if(tab !== 'tab:home'){ m.tap(tab); }
			const was = look(m), { chart } = m.w, [engine, form] = [chart.engine, chart.look]; m.did.length = 0;
			chart.engine = ()=>null; chart.swapping = ()=>true; chart.look = ()=>STYLE_PLAIN; m.ctl.refresh();
			expect(look(m)).toEqual(was); const mine = m.ctl.layout.buttons.filter((b)=>frozen.test(b.id)); expect(mine.length).toBeGreaterThan(5); expect(mine.filter((b)=>!b.off)).toEqual([]);
			mine.forEach((b)=>expect(m.ctl.click('panel', m.at(b))).toBeNull()); expect(m.did).toEqual([]);
			chart.engine = engine; chart.look = form; chart.swapping = ()=>false; m.ctl.refresh(); expect(m.find('local:play').off).toBeUndefined(); m.close();
		});
		// 刚进来、头一种画法还没装好:也不拿改出生时间的那几颗顶上
		const m = WORLDS.ball(), { chart } = m.w, { engine } = chart; chart.engine = ()=>null; m.ctl.setOpen(true); expect(m.ctl.layout.buttons.filter((b)=>/^(now$|time:|chart:when$)/.test(b.id) && !b.off)).toEqual([]);
		chart.engine = engine; m.ctl.refresh(); expect(m.find('local:play').off).toBeUndefined(); m.close();
	});
	test('「更多」里点「描二十八宿」:板收起来(不然挡着要描的那片天);再点一下关掉,板不动', ()=>{
		const m = WORLDS.sky(); m.ctl.setOpen(true); m.tap('tab:more'); m.tap('local:trace'); expect(m.ctl.open).toBe(false);
		m.ctl.setOpen(true); expect(m.find('local:trace').on).toBe(true); m.tap('local:trace'); expect([m.ctl.open, m.find('local:trace').on]).toEqual([true, undefined]); m.close();
	});
	test('3D 星盘首页名字底下那一行:哪种宫制、哪种黄道、多长的地名都写得全', ()=>{
		const long = { name: '克拉斯诺亚尔斯克', en: 'San Fernando del Valle', gpsLat: -28.47, gpsLon: -65.78 }, bad = [];
		['zh', 'en'].forEach((lang)=>{ setLang(lang); HOUSE_SYSTEM_OPTIONS.forEach((o)=>['', 'lahiri', 'fagan_bradley'].forEach((aya)=>['ball', 'plain'].forEach((name)=>{
			const m = WORLDS[name](); m.app.options = { hsys: o.value, zodiacal: aya ? 1 : 0, siderealAyanamsa: aya }; m.app.profile = { ...m.app.profile, place: long }; m.ctl.setOpen(true);
			const l = m.ctl.layout; faults(l).concat(cuts(l, ['示例甲'])).forEach((x)=>bad.push(`${lang} ${name} ${o.value} ${aya} ${x}`)); m.close();
		}))); });
		expect(bad).toEqual([]);
	}, 60000);
	test('天文馆首页的钟面写明时区;放着走、停下来,底下的按钮一颗也不挪', ()=>{
		['zh', 'en'].forEach((lang)=>{
			setLang(lang); const m = WORLDS.sky(); m.ctl.setOpen(true); expect(m.ctl.layout.labels.map((l)=>l.text).join('|')).toMatch(/UTC\+08:00/);
			const at = ()=>m.ctl.layout.buttons.map((b)=>[b.id, b.x, b.y]), was = at(); m.page.play('back'); m.page.play(2592000); m.ctl.refresh(); expect(at()).toEqual(was); m.close();
		});
	});
	test('白天进来那句「想看星星」说的几处真有:「显示」的「天空」里有「大气与天光」,「天象」里有「今晚」', ()=>{
		[['zh', '显示', '天空', '大气与天光', '天象', '今晚'], ['en', 'Display', 'Sky', 'Atmosphere', 'Events', 'Tonight']].forEach(([lang, look, sky, air, events, tonight])=>{
			setLang(lang); const m = WORLDS.sky(); m.ctl.setOpen(true); expect([m.find('tab:look').label, m.find('tab:events').label]).toEqual([look, events]);
			m.tap('tab:look'); m.tap('tab:show'); expect([m.find('tab:show').label, m.find('toggle:atmosphere').label]).toEqual([sky, air]); m.tap('tab:events'); expect(m.find('evcat:tonight').label).toBe(tonight); m.close();
		});
	});
	test('主限天球首页的「看法」:站在哪儿写哪儿(观测者也认得)', ()=>{
		const p = pdMenu(); p.ctl.setOpen(true); expect(p.find('tab:view').sub).toBe('站在球心');
		p.tap('tab:view'); p.tap('view:observer'); p.tap('back'); expect(p.find('tab:view').sub).toBe('观测者'); p.close();
	});
	test('画到八等再加半等没有了:那一颗点不着', ()=>{
		const m = WORLDS.sky(); m.ctl.setOpen(true); m.tap('tab:look'); m.tap('mag:8'); const half = m.find('mag:8.0'); expect(half).toMatchObject({ label: '+0.5', off: true }); expect(m.ctl.click('panel', m.at(half))).toBeNull(); m.close();
	});
});

describe('收起再打开', ()=>{
	const hide = (m, s, keep)=>{ m.ctl.setOpen(false); for(let t = 0; t < s; t += 0.5){ m.ctl.tick(0.5); } m.ctl.setOpen(true, keep); m.ctl.refresh(); }, ink = (m)=>JSON.stringify(m.ctl.layout);
	test('名字、日期:敲过字还没办的,收起多久都还在;没敲过的过一分钟回首页', ()=>{
		const a = chartMenu(cat); a.ctl.setOpen(true); a.tap('tab:chart'); a.tap('chart:rename'); hide(a, 61); expect(a.ctl.tab).toBe('home');
		a.tap('tab:chart'); a.tap('chart:rename'); [...'maria'].forEach((c)=>a.tap(`chart:k:${c}`)); hide(a, 61); expect(ink(a)).toContain('maria'); a.close();
		const b = skyMenu(cat); b.ctl.setOpen(true); b.tap('tab:time'); b.tap('sky-at:when'); hide(b, 61); expect(b.ctl.tab).toBe('home');
		b.tap('tab:time'); b.tap('sky-at:when'); [...'1984'].forEach((d)=>b.tap(`sky-at:n:${d}`)); hide(b, 61); expect(ink(b)).toContain('1984'); b.close();
	});
	test('3D 星盘的「拖动时间」「俯角与经度」:手里拿起一颗星、放回去,还在那一张小页上', ()=>{
		const m = chartMenu(cat); m.ctl.setOpen(true); reach(m, 'ball:drag'); const was = ink(m); expect(m.ctl.layout.back).toBeTruthy(); hide(m, 2, true); expect(ink(m)).toBe(was); m.close();
	});
	test('出了岔子:写在最上面那一行,过几秒换回原来的', ()=>{
		const m = chartMenu(cat); m.ctl.setOpen(true); m.tap('tab:more'); const top = ()=>m.ctl.layout.labels.find((l)=>l.follow), was = top().text;
		m.ctl.tell('没能打开', 3); expect(top()).toMatchObject({ text: '没能打开', bad: true }); m.ctl.tick(2); expect(top().text).toBe('没能打开'); m.ctl.tick(1.1); expect(top()).toMatchObject({ text: was, bad: false }); m.close();
	});
});
