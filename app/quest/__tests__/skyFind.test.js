// 「找星」的查找与天体清单、「今晚」的行星:从面板上按钮的编号一路按到天转过去(天空、星表、天象都是真的,只有引擎的服务是假的)
import * as THREE from 'three';
import { nightOf } from '../../components/planetarium/sky/tonight';
import { chartRow } from '../../components/planetarium/sky/info';
import { mansionStarts } from '../../components/planetarium/sky/astro';
import { computeScene, frameOf } from '../../components/planetarium/sky/scene';
import { dayStart } from '../../components/planetarium/sky/observer';
import { angleBetween, applyT, dot, fromSpherical, R2D } from '../../components/planetarium/sky/vec';
import { setLang } from '../questI18n';
import { planetariumClock } from '../xr/planetariumSky';
import { createGuiding } from '../xr/skyRigGuide';
import { skyGuide } from '../xr/skyGuide';
import { briefly, entryText } from '../xr/skySearchPage';
import { SPOT_TAG, bodyOfSpot, createSurface } from '../xr/surfaceSpot';
import { layoutPanel, noteLines, textWidth } from '../xr/xrPanel';
import { cuts } from './helpers/panelInk';
import { BEIJING, SPAN, jdOf, loadCatalog, skyWorld } from './helpers/skyWorld';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);      // 转换器把 .cjs 当成图片,只能自己读
	return m.exports;
});

const HAN = /[㐀-鿿]/;
const LANGS = ['zh', 'en'];
let cat;
beforeAll(async ()=>{ HTMLCanvasElement.prototype.getContext = ()=>({ measureText: (t)=>({ width: t.length * 12 }) }); cat = await loadCatalog(); });
beforeEach(()=>setLang('zh'));
afterAll(()=>setLang('en'));

const rest = (ms = 1)=>new Promise((r)=>setTimeout(r, ms));
const until = async (ok)=>{ for(let i = 0; i < 4000 && !ok(); i += 1){ await rest(); } expect(ok()).toBeTruthy(); };      // eslint-disable-line no-await-in-loop
// 面板 → skyRigGuide 的按键分发 → skyGuide,都是真的;faint = 暗一档的星怎么取
function start(o = {}, opts = {}){
	const w = skyWorld(THREE, cat, o), { sky } = w;
	sky.tags = jest.fn();
	if(opts.faint){ sky.loadTier = opts.faint; }
	const g = skyGuide(sky, { asterisms: { asterisms: cat.asterisms }, ...opts }), shown = [], turned = [];
	const svc = { unlock(){}, setLens(){}, lookAt: (at)=>{ if(at){ turned.push(at()); } }, show: (t)=>shown.push(t.key), closePanel(){}, setView(){}, ins: null };
	const rig = { svc, sky, sound(){}, comeBack: jest.fn(), stopTrace(){}, stopMeasure(){}, say(){}, panelOpen: ()=>true, lensOn: ()=>false, deepActive: ()=>false, view: ()=>'ground', placeOf: (h)=>h, enuOf: (h)=>h, host: (t)=>(t && t.target ? t.target : t) };
	const lead = createGuiding(rig, g);
	const tap = (id)=>{ expect(lead.owns(id)).toBe(true); lead.act(id); };
	// 这一页此刻的行(skyRigGuide 还没把 over 带过来时直接问 skyGuide)
	const state = (tab = 'find')=>{ const p = lead.pages(tab); return { ...p, over: p.over || g.pages(tab, p[tab]).over || {}, tab, title: 't', modules: [{ id: 'module:x', label: 'x' }] }; };
	const lay = (tab)=>layoutPanel(state(tab));
	const buttons = (tab)=>lay(tab).buttons;
	const btn = (id, tab)=>buttons(tab).find((b)=>b.id === id);
	const type = (t)=>Array.from(t).forEach((c)=>tap(`findcat:search:k:${c === ' ' ? 'space' : c}`));
	const hits = ()=>buttons().filter((b)=>b.id.startsWith('find:'));
	return { ...w, g, rig, lead, tap, state, lay, buttons, btn, type, hits, shown, turned, texts: (tab)=>lay(tab).labels.map((l)=>l.text) };
}
const found = (w, id)=>until(()=>w.hits().some((b)=>b.id === id));
const inside = (l)=>{
	expect(l.overflow).toBe(false);
	l.buttons.forEach((b, i)=>{
		expect([b.id, b.x >= 0 && b.x + b.w <= 1600 && b.y + b.h <= l.height && b.h >= 76]).toEqual([b.id, true]);
		l.buttons.slice(i + 1).forEach((c)=>expect(b.x < c.x + c.w && c.x < b.x + b.w && b.y < c.y + c.h && c.y < b.y + b.h ? `${b.id} × ${c.id}` : null).toBeNull());
	});
};
const loose = (t, size)=>textWidth(t, size) * (HAN.test(t) ? 1 : 0.87);      // 英文每个字母按 0.58 字高估是往宽里估的

describe('查找', ()=>{
	test('打开键盘、打拼音、点一条:天转过去、开它的信息卡,键盘收起,留在「查找」那一页上', async ()=>{
		const w = start();
		w.tap('findcat:search');
		expect(w.texts()).toContain('敲拼音、英文名或编号');
		w.type('huoxing');
		expect(w.texts()).toContain('huoxing_');
		await found(w, 'find:body:Mars');
		expect(w.hits()[0]).toMatchObject({ id: 'find:body:Mars', label: '火星', sub: '太阳系' });
		w.tap('find:body:Mars');
		w.lead.stepFace(0.01);
		expect(w.shown).toEqual(['b:Mars']);
		expect(w.turned[0]).toEqual(w.sky.scn.bodies.Mars.seen);
		expect(w.btn('findcat:search:k:a')).toBeUndefined();
		expect(w.btn('findcat:search')).toMatchObject({ active: true });
		expect(w.btn('find:body:Mars')).toMatchObject({ active: true, label: '火星' });
		expect(w.texts().join()).toMatch(/火星:/);
		// 再开:还没敲字,右边是找过的
		w.tap('findcat:search');
		expect(w.hits().map((b)=>b.id)).toEqual(['find:body:Mars']);
		w.tap('findcat:search:back');
		expect(w.btn('find:body:Mars')).toBeTruthy();
		w.g.dispose();
	});
	test('各样东西都找得到、转得过去:星、星云、星座、星官、宿、小行星、木卫、交点、月面', async ()=>{
		const w = start(), dso = cat.dso.find((o)=>o.ids.includes('M 42')), moon = ()=>cat.features.moon.findIndex((x)=>x[0] === 'Tycho');
		const want = [['tianlang', 'find:star:32349', 's:32349'], ['m42', `find:deep:${dso.ids[0]}`, `n:${dso.i}`], ['lyr', 'find:con:Lyr', 'c:Lyr'], ['sirius', 'find:star:32349', 's:32349'], ['hip 11767', 'find:star:11767', 's:11767'], ['ceres', 'find:body:Ceres', 'b:Ceres'], ['muweisan', 'find:body:Ganymede', 'b:Ganymede'], ['beijiaodian', 'find:body:Node', 'b:Node'], ['jiaoxiu', 'find:mansion:角', 'm:角']];
		for(const [q, id, key] of want){      // eslint-disable-line no-restricted-syntax
			w.tap('findcat:search'); w.type(q);
			await found(w, id);      // eslint-disable-line no-await-in-loop
			w.tap(id); w.lead.stepFace(0.01);
			expect([q, w.shown.pop()]).toEqual([q, key]);
			expect(w.turned.pop()).toHaveLength(3);
			expect(w.texts().join()).not.toMatch(/undefined|NaN/);
		}
		w.tap('findcat:search'); w.type('tycho');
		await until(()=>w.hits().some((b)=>/^find:feature:moon/.test(b.id)));
		const id = `find:feature:moon.${moon()}`;
		expect(w.btn(id)).toMatchObject({ label: '第谷', sub: '月面 · Tycho' });
		w.tap(id); w.lead.stepFace(0.01);
		expect(w.shown.pop()).toBe('b:Moon');
		w.g.dispose();
	});
	test('删、清空、翻页、返回;没有就说没找到;敲得再长也不撑破', async ()=>{
		const w = start();
		w.tap('findcat:stars');
		w.tap('findcat:search'); w.type('m');
		await until(()=>w.hits().length === 5 && w.btn('findcat:search:page:1'));
		const first = w.hits().map((b)=>b.id);
		w.tap('findcat:search:page:1');
		expect(w.hits().map((b)=>b.id).some((x)=>first.includes(x))).toBe(false);
		w.type('zzq');
		await until(()=>/没找到/.test(w.texts().join()));
		expect(w.lay().labels.find((l)=>/没找到/.test(l.text)).bad).toBe(true);
		w.tap('findcat:search:del'); expect(w.texts()).toContain('mzz_');
		w.tap('findcat:search:k:NGC'); expect(w.texts()).toContain('mzzNGC_');
		for(let i = 0; i < 40; i += 1){ w.type('w'); }
		inside(w.lay());
		w.tap('findcat:search:clear'); expect(w.texts()).toContain('敲拼音、英文名或编号');
		w.tap('findcat:search:back');
		expect(w.btn('findcat:stars')).toMatchObject({ active: true });      // 什么也没找:回到原来那一类
		w.g.dispose();
	});
	test('暗一档的有名字的星:那一份没到手先等着,到了天才转;取不来就算了,不卡住', async ()=>{
		const w = start({}, { faint: (t)=>cat.loadTier(t) });
		const dim = [...cat.names.values()].find((n)=>n.names.length && !cat.starByHip(n.hip));
		if(dim){      // 别的测试可能已经取来了这一档
			w.tap(`find:star:${dim.hip}`);
			expect(w.g.settled()).toBe(false);
			expect(w.texts().join()).toMatch(/正在取它的资料/);
			await until(()=>w.g.settled());
			w.lead.stepFace(0.01);
			expect(w.shown).toEqual([`s:${dim.hip}`]);
		}
		// 还在取的时候改点了天象:不等那颗星
		const busy = start({ at: '2026-12-21 21:00:00' }, { faint: ()=>new Promise(()=>{}) });
		busy.tap('find:star:999999'); expect(busy.g.settled()).toBe(false);
		busy.lead.shown('events'); busy.tap('event:0'); busy.engine.setTime(busy.engine.jd);
		expect(busy.g.settled()).toBe(true);
		busy.g.dispose();
		const lost = start({}, { faint: ()=>Promise.reject(new Error('x')) });
		lost.tap('find:star:999999');
		expect(lost.g.settled()).toBe(false);
		await until(()=>lost.g.settled());
		lost.lead.stepFace(0.01);
		expect(lost.shown).toEqual([]);
		w.g.dispose(); lost.g.dispose();
	});
	test('一样都没找过时右边是几个怎么敲的例子:点一下替人敲上,头一条就是说的那一样;找过以后换成找过的', async ()=>{
		await cat.loadFeatures();
		const aim = ['find:star:11767', /^find:deep:/, 'find:con:Cas', 'find:star:91262', `find:feature:moon.${cat.features.moon.findIndex((x)=>x[0] === 'Tycho')}`];
		for(const lang of LANGS){      // eslint-disable-line no-restricted-syntax
			setLang(lang);
			const w = start(), tries = ()=>w.buttons().filter((b)=>b.id.startsWith('findcat:search:try:'));
			w.tap('findcat:search');
			expect(tries()).toHaveLength(5);
			tries().forEach((b)=>expect([b.label, loose(b.label, 38) <= b.w - 48, loose(b.sub, 32) <= b.w - 48, HAN.test(b.label + b.sub)]).toEqual([b.label, true, true, lang === 'zh']));
			inside(w.lay());
			for(let i = 0; i < 5; i += 1){      // eslint-disable-line no-restricted-syntax
				const { id } = tries()[i];
				w.tap(id);
				expect([w.texts().includes(`${id.slice(19)}_`), tries().length]).toEqual([true, 0]);
				await until(()=>w.hits().length && !/^(正在|Loading)/.test(w.texts().join()));      // eslint-disable-line no-await-in-loop
				await until(()=>(aim[i].test ? w.hits().some((b)=>aim[i].test(b.id)) : w.hits().some((b)=>b.id === aim[i])));      // eslint-disable-line no-await-in-loop
				w.tap('findcat:search:clear');
			}
			w.tap('find:body:Mars'); w.tap('findcat:search');
			expect(tries()).toHaveLength(0);
			w.g.dispose();
		}
	});
	test('结果那一格比键盘让出来的窄:查得到的上万条里,名字与旁注写不全的只剩零星几条', async ()=>{
		const w = start(); w.tap('findcat:search'); const room = w.lay().buttons.find((b)=>b.id.startsWith('findcat:search:try:')).w - 40;
		const all = [...cat.names.keys()].map((id)=>({ kind: 'star', id })).concat(cat.dso.map((o, id)=>({ kind: 'dso', id })), cat.asterisms.map((a, id)=>({ kind: 'asterism', id })));
		const wide = (t)=>Array.from(t).reduce((n, c)=>n + (/[\u2E80-\uFFFF]/.test(c) ? 28 : 14), 0);      // 收到最小的二十八号还有多宽
		LANGS.forEach((lang)=>{ setLang(lang); const cut = all.map((e)=>entryText(e, cat)).filter((t)=>wide(t.name) > room || wide(briefly(t.about)) > room); expect(all.length).toBeGreaterThan(5000); expect([lang, cut.length < 40]).toEqual([lang, true]); });
	});
	test('版面:两种语言、空着、正在找、满五条、没找到,都不越界、键够高;键上的字写得全', async ()=>{
		for(const lang of LANGS){      // eslint-disable-line no-restricted-syntax
			setLang(lang);
			const w = start();
			w.tap('findcat:search');
			inside(w.lay());
			w.type('a'); await until(()=>w.hits().length === 5);      // eslint-disable-line no-await-in-loop
			inside(w.lay());
			expect(w.lay().buttons.filter((b)=>/^find/.test(b.id)).every((b)=>b.h >= 84)).toBe(true);
			expect(cuts(w.lay())).toEqual([]);
			const head = w.lay().labels.find((l)=>l.text === 'a_');
			expect(head.w).toBeGreaterThan(500);
			w.type('zzzzzzzzzzzzzz'); await until(()=>/没找到|no match/.test(w.texts().join()));      // eslint-disable-line no-await-in-loop
			const lost = w.lay().labels.find((l)=>/没找到|no match/.test(l.text));
			expect(textWidth(lost.text, 46)).toBeLessThanOrEqual(lost.w);
			expect(HAN.test(JSON.stringify(w.state().over))).toBe(lang === 'zh');
			w.g.dispose();
		}
	});
	test('结果写什么:英文界面没有汉字;中文界面写中文名,旁边写西名或编号', async ()=>{
		await cat.loadFeatures();
		const list = [{ kind: 'star', id: 32349 }, { kind: 'star', id: 1547 }, { kind: 'asterism', id: 0 }, { kind: 'constellation', id: 'Ori' }, { kind: 'feature', id: 'mars.0' }, { kind: 'body', id: 'SouthNode' }, { kind: 'dso', id: cat.dso.findIndex((o)=>o.ids[0] === 'M 31') }];
		expect(list.map((e)=>entryText(e, cat)).slice(0, 2)).toEqual([{ name: '天狼', about: '恒星 · Sirius' }, { name: entryText(list[1], cat).name, about: expect.stringMatching(/^恒星/) }]);
		setLang('en');
		list.map((e)=>entryText(e, cat)).forEach((t)=>expect([t.name, HAN.test(t.name + t.about), !!t.about]).toEqual([t.name, false, true]));
		expect(entryText(list[0], cat)).toEqual({ name: 'Sirius', about: 'Star · α CMa' });
		expect(entryText(list[4], cat)).toEqual({ name: 'Terra Cimmeria', about: 'On Mars' });
		// 整张星表过一遍:有没有写不出名字的
		[...cat.names.keys()].slice(0, 6000).forEach((hip)=>{ const t = entryText({ kind: 'star', id: hip }, cat); if(!t.name || HAN.test(t.name + t.about)){ throw new Error(`${hip} ${t.name} ${t.about}`); } });
	});
});

describe('月面与行星面上的一处', ()=>{
	const at = (body, name)=>`feature:${body}.${cat.features[body].findIndex((x)=>x[0] === name)}`;
	beforeAll(()=>cat.loadFeatures());
	test('说在哪颗星上、朝不朝着我们、是白天还是夜里(按自转与太阳算);给它最高时、放大看的都是那颗星', ()=>{
		const w = start({ at: '2026-12-21 21:00:00' }), id = at('moon', 'Tycho');
		w.tap('findcat:bodies'); w.tap(`find:${id}`);
		const { scn } = w.sky, b = scn.bodies.Moon, f = cat.features.moon.find((x)=>x[0] === 'Tycho');
		const up = applyT(frameOf(scn, 'Moon'), fromSpherical(f[4], f[3]));
		expect(-dot(up, b.dir)).toBeGreaterThan(0.24);
		expect(w.g.find.note()).toMatch(/^第谷在月亮上,正朝着我们,那里是(白天|夜里) · 月亮:在.+方,高 \d+°$/);
		expect(w.g.target(id).key).toBe('b:Moon');
		expect(w.g.position(id)).toEqual(b.seen);
		setLang('en');
		expect(w.g.find.note()).toMatch(/^Tycho on the Moon, facing us, in (daylight|the dark) · Moon: /);
		expect(bodyOfSpot('feature:venus.3')).toBe('Venus');
		expect(bodyOfSpot('body:Venus')).toBeNull();
		w.g.dispose();
	});
	test('正面、背面、边上都分得清:月球背面的写背着我们;哪些朝着我们与桌面版写不写地名是同一条线', ()=>{
		const w = start(), s = createSurface(w.sky), { scn } = w.sky, count = { front: 0, edge: 0, back: 0 };
		cat.features.moon.forEach((f, i)=>{ count[s.look(`feature:moon.${i}`).side] += 1; });
		expect(count.front).toBeGreaterThan(300); expect(count.back).toBeGreaterThan(200); expect(count.edge).toBeGreaterThan(20);
		const far = at('moon', 'Mare Moscoviense');
		expect(s.look(far).side).toBe('back');
		expect(s.text(far)).toMatch(/此刻背着我们$/);
		const near = s.look(at('moon', 'Tycho'));
		expect(angleBetween(near.dir, scn.bodies.Moon.dir)).toBeLessThan(scn.bodies.Moon.radius);
		expect(s.look('feature:moon.99999')).toBeNull();
	});
	test('名字贴在圆面上那一处,跟着走;背着我们的不贴;看别的、退出就揭掉', ()=>{
		const w = start({ at: '2026-12-21 21:00:00' }), jobs = [], s = createSurface(w.sky, { wait: (f)=>{ jobs.push(f); return jobs.length; }, stop: ()=>{} }), last = ()=>w.sky.tags.mock.calls[w.sky.tags.mock.calls.length - 1];
		s.show(at('moon', 'Tycho'));
		expect(last()).toEqual([SPOT_TAG, [expect.objectContaining({ text: '第谷' })]]);
		const n = w.sky.tags.mock.calls.length;
		w.engine.selected = { kind: 'body', id: 'Moon' };
		jobs.pop()(); expect(w.sky.tags.mock.calls.length).toBe(n);      // 没挪:不重贴
		w.engine.setTime(w.engine.jd + 1 / 24); jobs.pop()();
		expect(w.sky.tags.mock.calls.length).toBe(n + 1);
		w.engine.selected = { kind: 'body', id: 'Mars' };
		const left = jobs.length; jobs.pop()();
		expect(last()).toEqual([SPOT_TAG, null]);
		expect(jobs.length).toBe(left - 1);      // 不再看着
		// 卡片一直没开成:过一阵自己揭掉
		w.engine.selected = null; jobs.length = 0;
		s.show(at('moon', 'Tycho'));
		for(let i = 0; i < 60 && jobs.length; i += 1){ jobs.pop()(); }
		expect([last(), jobs.length]).toEqual([[SPOT_TAG, null], 0]);
		w.sky.tags.mockClear();
		s.show(at('moon', 'Mare Moscoviense'));
		expect(w.sky.tags).not.toHaveBeenCalled();
		s.clear();
		// 换一类、找别的、退出沉浸:都揭掉
		[()=>w.tap('findcat:stars'), ()=>w.tap('find:body:Mars'), ()=>w.g.dispose()].forEach((off)=>{ w.engine.selected = null; w.tap(`find:${at('moon', 'Tycho')}`); expect(last()[1]).toBeTruthy(); off(); expect(last()).toEqual([SPOT_TAG, null]); });
	});
});

describe('天体清单', ()=>{
	const cusps = Array.from({ length: 12 }, (_, i)=>(i * 30 + 12) % 360);
	test('十二颗一页,数与桌面版那张表一样;宫头没到就不写宫位;第二页是小行星与木卫', ()=>{
		const w = start(), { scn } = w.sky, starts = mansionStarts(cat, scn);
		w.page.houses = cusps;
		w.tap('findcat:bodies');
		const cells = w.buttons().filter((b)=>/^find:body:/.test(b.id));
		expect(cells.map((b)=>b.id.slice(10))).toEqual(['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto', 'Node', 'SouthNode']);
		cells.forEach((b)=>{
			const r = chartRow(scn, b.id.slice(10), { cusps, starts });
			expect(b.label).toContain(r.sign);
			expect(b.label.endsWith(' 逆')).toBe(!!r.retro);
			expect(b.sub).toContain(`${r.house}宫 ${r.mansion.replace(' ', '')}`);
			expect(b.sub).toContain(`高${r.alt < 0 ? '−' : ''}${Math.round(Math.abs(r.alt))}°`);
			expect(!!b.dim).toBe(r.alt < 0);
		});
		expect(cells.some((b)=>b.label.endsWith(' 逆'))).toBe(true);
		expect(cells.find((b)=>b.id === 'find:body:Node').label).not.toMatch(/逆/);      // 交点总在退:桌面版也不标
		w.page.houses = null;
		expect(w.btn('find:body:Sun').sub).not.toMatch(/\d+宫/);
		w.tap('findcat:bodies:1');
		const more = w.buttons().filter((b)=>/^find:body:/.test(b.id));
		expect(more.map((b)=>b.id.slice(10))).toEqual(['Ceres', 'Pallas', 'Juno', 'Vesta', 'Io', 'Europa', 'Ganymede', 'Callisto', 'Mimas', 'Enceladus', 'Tethys', 'Dione']);
		expect(more[4].sub).toMatch(/^(在木星背后|.+ 高−?\d+° · \d\.\d 等)$/);
		w.tap('find:body:Callisto'); w.lead.stepFace(0.01);
		expect(w.shown).toEqual(['b:Callisto']);
		w.g.dispose();
	});
	test('木星背后的卫星照实说;南半球、球外、播着都排得出来', ()=>{
		const w = start();
		let hid = false;
		for(let jd = SPAN[0]; jd < SPAN[1] && !hid; jd += 1 / 48){ const s = w.store.at(jd); hid = s && computeScene(s, BEIJING).bodies.Io.hidden ? jd : false; }
		expect(hid).toBeTruthy();
		w.engine.setTime(hid);
		w.tap('findcat:bodies:1');
		expect(w.btn('find:body:Io')).toMatchObject({ sub: '在木星背后', dim: true });
		w.tap('find:body:Io');
		expect(w.g.find.note()).toBe('木卫一:正躲在木星背后');
		w.engine.setObserver({ lat: -35, lon: 149 }); w.engine.rate = 1;
		w.tap('findcat:bodies');
		expect(w.buttons().filter((b)=>/^find:body:/.test(b.id))).toHaveLength(12);
		inside(w.lay());
		w.engine.scene = null;
		expect(w.buttons().filter((b)=>/^find:body:/.test(b.id)).every((b)=>b.label && b.dim)).toBe(true);
		w.g.dispose();
	});
	test('版面:两页、两种语言、各个时刻,字都写得下;点了一颗以后说明也写得全', ()=>{
		LANGS.forEach((lang)=>{
			setLang(lang);
			const w = start({}, { makePath: ()=>({ body: null, toggle(id){ this.body = this.body ? null : id; }, next: ()=>'', check: ()=>({}), dispose(){} }) }), g = { measureText: (t)=>({ width: loose(t, 32) }) };
			w.page.houses = cusps;
			for(let k = 0; k < 5; k += 1){
				w.engine.setTime(SPAN[0] + 0.3 + k * 0.9);
				['findcat:bodies', 'findcat:bodies:1'].forEach((id)=>{
					w.tap(id);
					const l = w.lay();
					inside(l);
					l.buttons.filter((b)=>/^find:/.test(b.id)).forEach((b)=>{ expect([b.label, textWidth(b.label, 38) <= b.w - 48]).toEqual([b.label, true]); expect([b.sub, textWidth(b.sub, 32) <= b.w - 48]).toEqual([b.sub, true]); expect(HAN.test(b.label + b.sub)).toBe(lang === 'zh'); });
				});
			}
			['find:body:Mars', 'find:body:Saturn', 'find:body:SouthNode'].forEach((id)=>{
				w.tap('findcat:bodies'); w.tap(id);
				[0, 1].forEach((n)=>{
					if(n && w.btn('find-path')){ w.tap('find-path'); }
					const l = w.lay(), note = l.labels.find((x)=>x.note), lines = noteLines(g, note.text, note.w);
					inside(l);
					expect([note.text, lines.length <= 2 && !lines.join('').includes('…')]).toEqual([note.text, true]);
				});
			});
			w.g.dispose();
		});
	});
	const ahead = (w)=>w.buttons().find((b)=>/^(Next|下一页) /.test(b.label));      // 四方各一页,翻到下一方
	test('分类那一排:查找在头一个,两种语言都写得下;二十八宿合成一颗,翻页换一方', ()=>{
		const w = start();
		expect(w.buttons().filter((b)=>/^findcat:[a-z]+$/.test(b.id)).map((b)=>b.label)).toEqual(['打字找', '日月行星', '亮星', '星座', '星云星系', '二十八宿']);
		LANGS.forEach((lang)=>{ setLang(lang); expect(cuts(w.lay())).toEqual([]); });
		w.tap('findcat:east');
		const seen = [w.btn('find:mansion:角').label];
		expect(w.btn('findcat:east')).toMatchObject({ label: 'Mansions', active: true });
		['north', 'west', 'south'].forEach((q)=>{ expect(w.texts().join()).toMatch(/mansions\./); w.tap(ahead(w).id); expect(w.btn('findcat:east').active).toBe(true); seen.push(w.hits()[0].label); expect(w.g.find.items()).toHaveLength(7); expect(q).toBeTruthy(); });
		expect(new Set(seen).size).toBe(4);
		expect(ahead(w).off).toBe(true);
		w.g.dispose();
	});
});

describe('今晚的行星', ()=>{
	const open = async (w)=>{ w.lead.shown('events'); w.tap('evcat:tonight'); w.tap('event-ahead'); await until(()=>!/正在推算|Computing/.test(w.g.events.note())); return w.buttons('events').filter((b)=>/^event:\d/.test(b.id)); };
	const places = [['北京', BEIJING, '2026-12-21 14:00:00'], ['北京后半夜', BEIJING, '2026-12-22 03:30:00'], ['南半球', { lat: -35, lon: 116.4, height: 0 }, '2026-12-21 14:00:00'], ['高纬', { lat: 66, lon: 116.4, height: 0 }, '2026-12-21 14:00:00'], ['上午打开', BEIJING, '2026-12-21 09:00:00'], ['去了墨西哥、钟面还是北京的', { lat: 25.3, lon: -104.1, height: 0 }, '2026-12-22 05:00:00', -7]];
	test('一夜里看得见的都在,几点到几点、哪一方、多高、去哪一刻,与桌面版那一夜逐条相同', async ()=>{
		for(const [name, place, when, zone = 8] of places){      // eslint-disable-line no-restricted-syntax
			const w = start({ at: when, place }), rows = await open(w), noon = dayStart(jdOf(when.replace('09:00', '14:00')) - 0.5, zone / 24) + 0.5;      // eslint-disable-line no-await-in-loop -- 上午说的「今晚」是接下来那一夜,与头一页同一夜
			const want = nightOf(w.store.at, place, noon).planets, hm = (jd)=>planetariumClock(w.sky).clock.text(jd, 'HH:mm');
			expect([name, rows.map((b)=>b.sub)]).toEqual([name, want.map((p)=>`${hm(p.from)} – ${hm(p.to)} · ${p.side}方,最高 ${Math.round(p.top)}°`)]);
			expect(want.length).toBeGreaterThan(1);
			want.forEach((p, i)=>{ w.tap(`event:${i}`); expect(w.engine.jd).toBeCloseTo(p.best, 8); w.lead.stepFace(0.01); expect(w.shown.pop()).toBe(`b:${p.id}`); expect(Math.asin(w.g.position(`body:${p.id}`)[2]) * R2D).toBeCloseTo(p.top, 6); });
			w.lead.pages('events');
			expect(w.buttons('events').filter((b)=>/^event:\d/.test(b.id))).toHaveLength(want.length);      // 跳去了后半夜:单子不重排
			w.g.dispose();
		}
	});
	test('翻得过去翻得回来;带着看仍从头一页起;说明写天全黑的那一段;两种语言都写得下', async ()=>{
		for(const lang of LANGS){      // eslint-disable-line no-restricted-syntax
			setLang(lang);
			const w = start({ at: '2026-12-21 14:00:00' }), g = { measureText: (t)=>({ width: loose(t, 32) }) }, fits = ()=>{ const l = w.lay('events'), note = l.labels.find((x)=>x.note), lines = noteLines(g, note.text, note.w); inside(l); expect([note.text, lines.length <= 2 && !lines.join('').includes('…')]).toEqual([note.text, true]); l.buttons.filter((b)=>b.sub).forEach((b)=>expect([b.sub, textWidth(b.sub, 32) <= b.w - 48]).toEqual([b.sub, true])); };
			w.lead.shown('events'); fits();
			const rows = await open(w);      // eslint-disable-line no-await-in-loop
			expect(rows.length).toBeGreaterThan(2);
			fits();
			expect(w.g.events.note()).toMatch(lang === 'zh' ? /天全黑 \d\d:\d\d – \d\d:\d\d$/ : /fully dark \d\d:\d\d – \d\d:\d\d$/);
			expect(w.btn('event-ahead', 'events').off).toBeFalsy();
			w.tap('event-ahead'); fits();
			expect(w.btn('event-ahead', 'events').off).toBe(true);
			w.tap('event-ahead'); w.tap('event-back');
			expect(w.buttons('events').filter((b)=>/^event:\d/.test(b.id)).map((b)=>b.sub)).toEqual(rows.map((b)=>b.sub));
			w.tap('event-back');
			expect(w.btn('event-back', 'events').off).toBe(true);
			w.tap('event-ahead'); w.tap('event:0');
			expect(w.g.events.note().length).toBeGreaterThan(6); fits();
			w.g.events.tour(true); expect(w.g.events.next().id).toBeTruthy();
			expect(w.g.events.items()[0].sub).toMatch(lang === 'zh' ? /方,高/ : /° up/);
			w.g.dispose();
		}
	});
	test('整夜不黑的地方翻得到行星页;一颗也看不见时照实说', async ()=>{
		const w = start({ at: '2026-12-21 14:00:00', place: { lat: -80, lon: 116.4, height: 0 } }), rows = await open(w);
		expect(rows).toHaveLength(0);
		expect(w.g.events.note()).toBe('这一夜没有肉眼行星');
		w.tap('event-back');
		expect(w.g.events.note()).toMatch(/整夜不黑/);
		w.g.dispose();
	});
	test('星历差一截:去要,到了自己接着算;取不来就说没算出来;半路退出不留活', async ()=>{
		const w = start({ at: '2026-12-21 14:00:00' }), real = w.store.at;
		let short = true;
		w.lead.shown('events');
		w.store.at = (jd)=>(short && jd > w.engine.jd + 0.6 ? null : real(jd));
		w.store.ensure = jest.fn(()=>{ w.store.pending = {}; });
		w.tap('event-ahead');
		await until(()=>w.store.ensure.mock.calls.length === 1);
		await rest(5);
		w.lead.pages('events'); await rest(20);
		expect(w.store.ensure).toHaveBeenCalledTimes(1);        // 还在路上:不反复要
		expect(w.g.events.note()).toBe('正在推算…');
		w.store.pending = null; w.store.failed = new Error('x');
		expect(w.g.events.note()).toMatch(/没算出来/);
		w.store.failed = null; short = false;
		w.lead.pages('events');
		await until(()=>w.g.events.items().length > 1);
		w.g.dispose();
		const v = start({ at: '2026-12-21 14:00:00' }), at = jest.spyOn(v.store, 'at');
		v.lead.shown('events'); v.tap('event-ahead'); v.g.dispose();
		await rest(10);
		const n = at.mock.calls.length; await rest(20);
		expect(at.mock.calls.length).toBe(n);
	});
});
