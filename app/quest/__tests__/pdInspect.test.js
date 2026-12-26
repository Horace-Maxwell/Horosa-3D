// 主限法天球交给头显的字与动作:点位与推运的写法、播放(停在此刻、快慢、一条条走)、显示开关、面板两页、指向与查看。
// 宿主用的是桌面版组件的真实例与真引擎(见 helpers/pdBench):桌面版改了方法名、字段或选项,这里会先红。
import fs from 'fs';
import path from 'path';
import {
	pdPointEnglish, pdDirectionEnglish, pdPointName, pdStoryOf, pdStoryLines, pdStatus, ROW_FILTERS, rowsByAge, PD_SPEEDS, PLAY, createPdPlayer,
	PD_AGES, CIRCLE_INK, toggleHelp, pdSurface, methodLabel, noteText, createPdPages, pdSphereInspect,
} from '../xr/pdInspect';
import { STRIP_ID, isMajor } from '../xr/pdStrip';
import { layoutPanel, textWidth, PANEL_W, PANEL_H } from '../xr/xrPanel';
import { cuts, faults } from './helpers/panelInk';
import { createPanelController } from '../xr/panelController';
import { layoutCard } from '../xr/holo';
import { setLang } from '../questI18n';
import { isConverseRow, rowAgeYears, nearestRowIndexByAge } from '../../components/astro3d/pdSphereMath';
import { SPHERE_CIRCLES } from '../../components/astro3d/PdSphereDisplay';
import { PD_EXTRA_SETTING_SPECS, PD_SIGNIFICATOR_OPTIONS } from '../../utils/primaryDirectionSync';
import { PD_FIELD_HELP } from '../../components/astro/pdMethodConfig';
import * as AstroText from '../../constants/AstroText';
import * as AstroConst from '../../constants/AstroConst';
import { pdBench, fakeCanvas, fakeTime, FIXTURE } from './helpers/pdBench';

// 测试环境把 three 换成了万能空壳;这里要真的
jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);      // 转换器把 .cjs 当成图片,只能自己读
	return m.exports;
});

const HAN = /[㐀-鿿]/;
let undo = null;
let time = null;
let open = [];
const bench = (opt)=>{ const b = pdBench(opt); b.player = createPdPlayer(b.inst); open.push(b); return b; };
beforeAll(()=>{ undo = fakeCanvas(); });
afterAll(()=>undo());
beforeEach(()=>{ localStorage.clear(); setLang('zh'); time = fakeTime(); });
afterEach(()=>{ open.forEach((b)=>b.engine.dispose()); open = []; time.restore(); setLang('zh'); });

describe('点位与推运的写法', ()=>{
	test('各类点位 id 的英文', ()=>{
		expect(pdPointEnglish('N_Neptune_0')).toBe('Neptune');
		expect(pdPointEnglish('N_Mars_120')).toBe('Mars 120°');
		expect(pdPointEnglish('D_Uranus_60')).toBe('Uranus 60° dexter');
		expect(pdPointEnglish('S_Pluto_60')).toBe('Pluto 60° sinister');
		expect(pdPointEnglish('A_Venus')).toBe('Venus antiscion');
		expect(pdPointEnglish('C_Venus')).toBe('Venus contra-antiscion');
		expect(pdPointEnglish('N_Pars Fortuna_0')).toBe('Part of Fortune');
		expect(pdPointEnglish('T_Mars_Aries')).toBe('Mars term of Aries');
		expect(pdPointEnglish('MP_Sun_90')).toBe('Sun mundane parallel · ASC');
		expect(pdPointEnglish('RP_Sun_180')).toBe('Sun rapt parallel · IC');
		expect(pdPointEnglish('HC_Cusp10')).toBe('Cusp 10');
		expect(pdPointEnglish('House3')).toBe('House 3');
	});
	test('实测应期表里出现过的每个点位都有英文名,两种语言都不露下划线', ()=>{
		const ids = [...new Set(FIXTURE.rows.reduce((a, r)=>a.concat(r.prom, r.sig), []))];
		expect(ids.length).toBeGreaterThan(40);
		ids.forEach((id)=>{ expect(pdPointEnglish(id)).not.toMatch(/[㐀-鿿_]/); expect(pdPointName(id)).not.toMatch(/_/); });
	});
	test('方向摘要:顺逆 + 度分 + 迫星 → 应星;进位不写成 60 分', ()=>{
		expect(pdDirectionEnglish({ converse: true, arc: -0.7833, prom: 'D_Uranus_60', sig: 'N_Neptune_0' })).toBe('Converse 0°47′ Uranus 60° dexter → Neptune');
		expect(pdDirectionEnglish({ converse: false, arc: 5.9999, prom: 'N_Sun_0', sig: 'Asc' })).toBe('Direct 6°00′ Sun → Ascendant');
	});
	test('说明牌:年龄、日期、谁推到谁、相位、顺逆与弧;停在此刻也写上', ()=>{
		const { inst, rowAt } = bench();
		const row = inst.shownRows()[rowAt(/^[DSN]_Mars_90/)];
		const zh = pdStoryLines(row, inst.getBirthMs(), { held: true });
		expect(zh.main).toMatch(/^\d+ 岁.* · \d{4}-\d\d-\d\d · 火星 推到 .+ · 四分相$/);
		expect(zh.sub).toMatch(/^[顺逆]推 · 弧 \d+°\d\d′ · 停在此刻$/);
		expect(zh.more).toBe('');
		setLang('en');
		const en = pdStoryLines(row, inst.getBirthMs(), { held: true });
		expect(en.main).toMatch(/^Age \d+ y.* · \d{4}-\d\d-\d\d · Mars → .+ · square$/);
		expect(en.sub).toMatch(/^(Direct|Converse) · arc \d+°\d\d′ · paused$/);
		expect(pdStoryLines(null, 0)).toBe(null);
	});
	test('每一条推运的英文说明都不露中文', ()=>{
		setLang('en');
		const { inst } = bench();
		inst.shownRows().forEach((r)=>{ const s = pdStoryLines(r, inst.getBirthMs()); expect(`${s.main}${s.sub}`).not.toMatch(HAN); });
	});
	test('落定后写历时与走得最多的几颗;一行写不下就少写一颗,不截半截', ()=>{
		const { inst, rowAt } = bench();
		const row = inst.shownRows()[rowAt(/^[DSN]_Mars_90/)];
		const info = { days: -0.1131, drifts: [{ pid: 'N_Sun_0', dLon: -0.11 }, { pid: 'N_Moon_0', dLon: -1.49 }, { pid: 'N_Mercury_0', dLon: -0.1 }, { pid: 'D_Mars_90', dLon: -0.06 }, { pid: 'N_Saturn_0', dLon: 0.001 }] };
		const zh = pdStoryLines(row, inst.getBirthMs(), { info });
		expect(zh.sub).toMatch(/出生前 2 小时 43 分/);
		expect(zh.more).toMatch(/月亮 -1\.49°.*太阳 -0\.11°.*水星 -0\.10°/);
		expect(zh.more).not.toMatch(/土/);
		setLang('en');
		const en = pdStoryLines(row, inst.getBirthMs(), { info });
		expect(en.sub).toMatch(/2 h 43 min before birth$/);
		expect(en.more).toMatch(/^Meanwhile the bodies moved {2}Moon -1\.49° {3}Sun -0\.11°/);
		[zh, en].forEach((s)=>expect(textWidth(s.more, 28)).toBeLessThanOrEqual(1300));
	});
	test('此刻的情形:出错 / 在算 / 没有 / 平常', ()=>{
		const { inst } = bench();
		expect(pdStatus(inst)).toBe(null);
		inst.setState({ loading: true });
		expect(pdStatus(inst)).toEqual({ kind: 'busy', text: '正在按新设置重算' });
		inst.setState({ loading: false, err: '主限天球数据获取失败：本地排盘服务未就绪。' });
		expect(pdStatus(inst).kind).toBe('err');
		setLang('en');
		expect(pdStatus(inst).text).not.toMatch(HAN);
		inst.setState({ err: '', rows: [] });
		expect(pdStatus(inst)).toEqual({ kind: 'none', text: 'No directions in these ages' });
	});
});

describe('播放', ()=>{
	test('按年龄排好,一条不少;六类各取各的', ()=>{
		const { inst } = bench();
		const rows = inst.shownRows();
		const birth = inst.getBirthMs();
		const all = rowsByAge(rows, birth);
		expect(all.length).toBe(rows.length);
		all.forEach((x, i)=>{ if(i){ expect(x.age).toBeGreaterThanOrEqual(all[i - 1].age); } expect(x.age).toBeCloseTo(rowAgeYears(rows[x.idx], birth), 9); });
		const of = (id)=>rowsByAge(rows, birth, ROW_FILTERS.find((f)=>f.id === id).keep).map((x)=>rows[x.idx]);
		expect(of('direct').length + of('converse').length).toBe(rows.length);
		expect(of('converse').every(isConverseRow)).toBe(true);
		expect(of('lights').every((r)=>/Sun|Moon/.test(`${r.prom} ${r.sig}`))).toBe(true);
		expect(of('angles').every((r)=>/Asc|MC|Desc|IC/.test(`${r.prom} ${r.sig}`))).toBe(true);
	});
	test('没选过:从今天之后最近的一条播起;再点停在此刻,再点从那儿接着走,走到头', ()=>{
		const { inst, engine, player } = bench();
		expect(player.toggle()).toBe(true);
		expect(player.playing).toBe(true);
		const age = rowAgeYears(inst.shownRows()[inst.state.selIdx], inst.getBirthMs());
		expect(age).toBeGreaterThanOrEqual(player.nowAge() - 0.01);
		time.run(1000);
		const at = engine.poseFraction();
		expect(at).toBeGreaterThan(0);
		player.toggle();
		expect([player.playing, player.held]).toEqual([false, true]);
		time.run(3000);
		expect(engine.poseFraction()).toBe(at);
		expect(inst.state.playing).toBe(true);      // 宿主那边还算在播:停的是快慢,不是这一段
		player.toggle();
		expect([player.playing, player.held]).toEqual([true, false]);
		time.run(20000);
		expect(engine.poseFraction()).toBeCloseTo(1, 9);
		expect(player.playing).toBe(false);
	});
	test('快慢:二倍速同样的时间走得多;停着时改快慢不会自己走起来', ()=>{
		const run = (v)=>{ const { inst, engine, player, rowAt } = bench(); player.setSpeed(v); inst.selectAndPlay(rowAt(/^[DSN]_Mars_90/)); time.run(1200); return engine.poseFraction(); };
		const [slow, plain, fast] = [50, 100, 200].map(run);
		expect(slow).toBeLessThan(plain);
		expect(plain).toBeLessThan(fast);
		const { engine, player } = bench();
		player.toggle(); time.run(500); player.toggle();
		const at = engine.poseFraction();
		player.setSpeed(400);
		time.run(500);
		expect(engine.poseFraction()).toBe(at);
		expect(player.speed).toBe(400);
		player.setSpeed(123);
		expect(player.speed).toBe(400);
	});
	test('上一条 / 下一条:按年龄走,只转过去停住;到头不动', ()=>{
		const { inst, engine, player } = bench();
		const list = player.order();
		inst.selectOnly(list[5].idx); time.run(2000);
		expect(player.step(1)).toBe(true);
		expect(inst.state.selIdx).toBe(list[6].idx);
		time.run(2000);
		expect(engine.poseFraction()).toBeCloseTo(1, 6);
		expect(inst.state.playing).toBe(false);
		player.step(-1); player.step(-1);
		expect(inst.state.selIdx).toBe(list[4].idx);
		inst.selectOnly(list[0].idx);
		expect(player.step(-1)).toBe(false);
		inst.selectOnly(list[list.length - 1].idx);
		expect(player.step(1)).toBe(false);
	});
	test('复位:第一下转回本命,第二下不看这条了(满天的点都回来)', ()=>{
		const { inst, engine, player } = bench();
		inst.selectOnly(player.order()[3].idx); time.run(2000);
		expect(player.turned()).toBe(true);
		player.reset(); time.run(3000);
		expect(player.turned()).toBe(false);
		expect(inst.state.selIdx).toBe(player.order()[3].idx);
		player.reset();
		expect(inst.state.selIdx).toBe(-1);
		expect(engine._selection).toBe(null);
	});
	test('停着时宿主换了数据:停住的标记作废;离开头显后引擎照桌面版的快慢走', ()=>{
		const { inst, engine, player } = bench();
		player.setSpeed(200); player.toggle(); player.toggle();
		expect(engine.playRate).toBe(0);
		inst.setState({ playing: false });
		player.settle();
		expect(engine.playRate).toBe(2);
		player.leave();
		expect(engine.playRate).toBe(undefined);
	});
	test('面板那一排:播放 / 暂停 / 接着走、上一条、下一条、复位 / 看全天、四档快慢;出错时多一颗重试,空表只剩重试', ()=>{
		const { inst, player } = bench();
		const labels = ()=>player.options().map((o)=>o.label);
		expect(labels()).toEqual(['播放', '上一条', '下一条', '复位', '0.5×', '1×', '2×', '4×']);
		player.set(PLAY.toggle); expect(labels()[0]).toBe('暂停');
		player.set(PLAY.toggle); expect(labels()[0]).toBe('接着走');
		player.set(PLAY.toggle); time.run(20000);
		expect(labels()[0]).toBe('播放');
		player.set(PLAY.reset); time.run(3000);
		expect(labels()[3]).toBe('看全天');
		inst.setState({ err: 'x' });
		expect(labels().slice(-1)).toEqual(['重试']);
		const retry = jest.spyOn(inst, 'handleRetry').mockImplementation(()=>{});
		player.set(PLAY.retry); expect(retry).toHaveBeenCalledTimes(1);
		inst.setState({ rows: [] });
		expect(labels()).toEqual(['重试']);
		expect(player.toggle()).toBe(false);
		expect(PD_SPEEDS.every((v)=>!Object.values(PLAY).includes(v))).toBe(true);      // 两套编号不许撞
	});
});

describe('显示开关:与桌面版走同一条路,引擎、组件、记住的偏好三处一致', ()=>{
	const mk = ()=>{ const b = bench(); return { ...b, s: pdSurface(b.inst, b.player), on: (k)=>pdSurface(b.inst, b.player).toggles.list().filter((x)=>x.id === `toggle:${k}`).map((x)=>(x.on === undefined ? x.active : x.on))[0] }; };      // 几选一的写 active,自己开关的写 on
	test('每个圈、标注、相位点、宫位、复合运动都能开能关,引擎跟着变', ()=>{
		const { engine, s, on } = mk();
		[...SPHERE_CIRCLES.map((c)=>c.key), 'labels'].forEach((k)=>{
			const was = on(k);
			s.toggles.toggle(k);
			expect(on(k)).toBe(!was);
			expect(engine.frameLayers[k]).toBe(!was);
			s.toggles.toggle(k);
			expect(engine.frameLayers[k]).toBe(was);
		});
		s.toggles.toggle('aspect');
		expect([on('aspect'), engine.virtualToggles.aspect]).toEqual([false, false]);
		s.toggles.toggle('houses');
		expect(on('houses')).toBe(true);
		expect(engine._houseGroup.visible).toBe(true);
		expect(localStorage.getItem('horosa.pdsphere.showHouses')).toBe('1');
		s.toggles.toggle('trueMotion');
		expect(on('trueMotion')).toBe(false);
		s.toggles.toggle('autoReset');
		expect([on('autoReset'), localStorage.getItem('horosa.pdsphere.autoResetAfterPlay')]).toEqual([true, '1']);
	});
	test('聚焦 / 全显二选一;正播着时先停下(换显隐要按当前姿态重摆)', ()=>{
		const { inst, engine, player, s, on } = mk();
		expect([on('focus'), on('all')]).toEqual([true, false]);
		player.toggle(); time.run(200); player.toggle();
		s.toggles.toggle('all');
		expect([on('focus'), on('all'), engine.focusMode]).toEqual([false, true, false]);
		expect(inst.state.playing).toBe(false);
		expect([player.held, engine.playRate]).toEqual([false, 1]);
		s.toggles.toggle('all');
		expect(engine.focusMode).toBe(false);
	});
	test('年龄上限:换一档就按新的重取;点当前那档不重取', ()=>{
		const { inst, s, on } = mk();
		const fetch = jest.spyOn(inst, 'fetchData').mockImplementation(()=>{});
		s.toggles.toggle('age100');
		expect(fetch).not.toHaveBeenCalled();
		s.toggles.toggle('age150');
		expect(fetch).toHaveBeenCalledTimes(1);
		expect([on('age150'), on('age100'), inst.getAxisYears()]).toEqual([true, false, 150]);
		s.toggles.toggle('age7');
		expect(fetch).toHaveBeenCalledTimes(1);
		expect(PD_AGES).toContain(100);
	});
});

describe('面板:推运 / 方法两页', ()=>{
	const mk = (opt)=>{ const b = bench(opt); return { ...b, pages: createPdPages(b.inst, b.player) }; };
	const CATS = ['school', 'arc', 'key', 'frame', 'way', 'more', 'fine'];
	// 一类的每一页都翻一遍
	const every = (pages, cat)=>{
		pages.act(`pd:cat:${cat}`);
		for(let i = 0; i < 9; i += 1){ pages.act('pd:turn:-1'); }
		const out = [];
		for(let i = 0; i < 30; i += 1){
			const f = pages.pages('find').find;
			out.push(...f.items);
			const more = f.actions.find((a)=>a.id === 'pd:turn:1');
			if(!more || more.off){ return out; }
			pages.act('pd:turn:1');
		}
		throw new Error(`${cat} 翻不到头`);
	};
	test('推运页:四条一页(上面让给时间带),一开始翻在今天;点一条就播它,点到的亮着', ()=>{
		const { inst, player, pages } = mk();
		const ev = ()=>pages.pages('events').events;
		const first = ev();
		expect(first.items).toHaveLength(4);
		const ages = first.items.map((x)=>rowAgeYears(inst.shownRows()[Number(x.id.slice(7))], inst.getBirthMs()));
		expect(ages[0]).toBeLessThan(player.nowAge() + 1.5);
		expect(ages[3]).toBeGreaterThan(player.nowAge() - 1.5);
		expect(first.items[0].label).toMatch(/→/);
		expect(first.items[0].sub).toMatch(/^\d{4}-\d\d-\d\d · .*岁.* · [顺逆]推$/);
		pages.act(first.items[3].id);
		expect(`pd:row:${inst.state.selIdx}`).toBe(first.items[3].id);
		expect(inst.state.playing).toBe(true);
		expect(ev().items.filter((x)=>x.active).map((x)=>x.id)).toEqual([first.items[3].id]);
	});
	test('推运页:翻得到每一条,到头不再翻;±10 岁、今天、分类', ()=>{
		const { inst, pages } = mk();
		const ev = ()=>pages.pages('events').events;
		const act = (id)=>ev().actions.find((a)=>a.id === id);
		for(let i = 0; i < 200 && !act('pd:page:-1').off; i += 1){ pages.act('pd:page:-1'); }
		const seen = new Set(), most = Math.ceil(inst.shownRows().length / 4);
		for(let i = 0; i < most; i += 1){ ev().items.forEach((x)=>seen.add(x.id)); if(act('pd:page:1').off){ break; } pages.act('pd:page:1'); }
		expect(act('pd:page:1').off).toBe(true);
		expect(seen.size).toBe(inst.shownRows().length);
		const age0 = ()=>rowAgeYears(inst.shownRows()[Number(ev().items[0].id.slice(7))], inst.getBirthMs());
		pages.act('pd:today');
		const today = age0();
		pages.act('pd:age:10');
		expect(age0() - today).toBeGreaterThan(8);
		pages.act('pd:age:-10'); pages.act('pd:age:-10');
		expect(age0()).toBeLessThan(today);
		pages.act('pd:list:converse');
		expect(ev().items.every((x)=>/逆推$/.test(x.sub))).toBe(true);
		expect(ev().cats.find((c)=>c.active).id).toBe('pd:list:converse');
	});
	test('没在看的页只报个名,不白排一遍', ()=>{
		const { player, pages } = mk();
		const order = jest.spyOn(player, 'order');
		const p = pages.pages('time');
		expect(order).not.toHaveBeenCalled();
		expect([p.events.items, p.find.items]).toEqual([[], []]);
		expect([p.events.tab, p.find.tab]).toEqual(['推运', '方法']);
		expect(p.events.cats.length && p.find.cats.length).toBeTruthy();
	});
	// 一格里字的地方宽 469(见 xrPanel 的 drawPanel);textWidth 估拉丁字母偏宽约半成,最长的 Regiomontanus improved 实量 462
	test('方法页:每一类里每一项都有名字、互不重名、一格写得下;英文界面不露中文', ()=>{
		['zh', 'en'].forEach((lang)=>{
			setLang(lang);
			const { pages } = mk();
			CATS.forEach((cat)=>{
				const items = every(pages, cat);
				const names = items.map((x)=>x.label);
				expect(items.length).toBeGreaterThan(5);
				expect(new Set(names).size).toBe(names.length);
				names.forEach((n)=>{ expect(n).toBeTruthy(); expect([n, textWidth(n, 38) <= (lang === 'en' ? 490 : 469)]).toEqual([n, true]); if(lang === 'en'){ expect(n).not.toMatch(HAN); } });
			});
		});
	});
	test('方法页:桌面版小表里的每个细项这里都有', ()=>{
		const { pages } = mk();
		const have = every(pages, 'fine').map((x)=>x.id.slice('pd:set:fine:'.length));
		expect(have).toEqual(PD_EXTRA_SETTING_SPECS.filter((s)=>!s.inProjection).map((s)=>s.key));
	});
	// 整块面板按真的那样拼一遍排一遍:不出框、按钮上的字写得下、说明折两行写得下、英文不露中文
	const board = ({ inst, player, pages }, tab)=>{
		const sur = pdSurface(inst, player);
		return layoutPanel({ title: 'Primary directions', module: 'pdsphere', tab, play: sur.play.options(), toggleGroups: sur.toggles.groups(), toggles: [], view: [{ id: 'view:inside', label: 'x' }], modules: [{ id: 'module:x', label: 'x' }], ...pages.pages(tab) });
	};
	const fits = (l, lang, what)=>{
		expect([what, ...faults(l), ...cuts(l)]).toEqual([what]);
		if(lang === 'en'){ [...l.labels.map((t)=>t.text), ...l.buttons.map((b)=>`${b.label}${b.sub || ''}`)].forEach((t)=>expect(t).not.toMatch(HAN)); }
	};
	test('面板装得下:两种语言、每一页每一类都不出框,字都写得下;翻来翻去板不跳', ()=>{
		['zh', 'en'].forEach((lang)=>{
			setLang(lang);
			const m = mk(), tall = new Set();
			['time', 'events', 'show', 'circles'].forEach((tab)=>{ m.pages.shown(tab); const l = board(m, tab); expect(l.tab).toBe(tab); fits(l, lang, tab); tall.add(l.height); });
			CATS.forEach((c)=>{ m.pages.act(`pd:cat:${c}`); const l = board(m, 'find'); fits(l, lang, c); tall.add(l.height); });
			expect(tall.size).toBe(1);
		});
	});
	test('改一项:走桌面版落库那条路,面板立刻亮在新选的上', ()=>{
		const { inst, applied, pages } = mk();
		const lit = ()=>pages.pages('find').find.items.filter((x)=>x.active).map((x)=>x.id);
		const pick = (cat, id)=>{ pages.act(`pd:cat:${cat}`); const n = applied.length; pages.act(id); expect(applied.length).toBe(n + 1); };
		pick('key', 'pd:set:key:Naibod');
		expect(inst.currentConfig().pdTimeKey).toBe('Naibod');
		expect(lit()).toEqual(['pd:set:key:Naibod']);
		const frame = every(pages, 'frame').find((x)=>!x.active);
		pick('frame', frame.id);
		expect(`pd:set:frame:${inst.currentConfig().pdFrame}`).toBe(frame.id);
		const arc = every(pages, 'arc').find((x)=>!x.active && !x.dim);
		const before = JSON.stringify(inst.currentConfig());
		pick('arc', arc.id);
		expect(JSON.stringify(inst.currentConfig())).not.toBe(before);
		pick('more', 'pd:set:pdSignificators:Cusps');
		expect(inst.currentConfig().pdSignificators).toContain('Cusps');
		pick('more', 'pd:set:none:pdSignificators');
		expect(inst.currentConfig().pdSignificators).toEqual([]);
		const school = every(pages, 'school').find((x)=>!x.active);
		pick('school', school.id);
		expect(lit()).toEqual([school.id]);
	});
	test('顺推、逆推至少留一个,说明里写清楚', ()=>{
		const { inst, applied, pages } = mk();
		const on = ()=>['pdDirect', 'pdConverse'].filter((k)=>inst.currentConfig()[k] === 1);
		pages.act('pd:cat:way');
		for(let i = 0; i < 3 && on().length > 1; i += 1){ pages.act(`pd:set:${on()[0]}`); }
		const n = applied.length;
		pages.act(`pd:set:${on()[0]}`);
		expect(on()).toHaveLength(1);
		expect(applied.length).toBe(n);
		expect(pages.pages('find').find.note).toBe('顺推、逆推至少留一个');
		pages.act('pd:cat:key');
		expect(pages.pages('find').find.note).not.toMatch(/至少/);
	});
	test('此刻不起作用的:暗着,点了只说为什么、不改设置;起作用的点了说是什么意思', ()=>{
		const { applied, pages } = mk();
		pages.act('pd:cat:fine');
		const items = pages.pages('find').find.items;
		const idle = items.find((x)=>x.dim && !x.active);
		expect(idle).toBeTruthy();
		pages.act(idle.id);
		expect(applied).toHaveLength(0);
		expect(pages.pages('find').find.note).toMatch(/^现在不起作用:/);
		pages.act(items.find((x)=>!x.dim).id);
		expect(applied).toHaveLength(1);
		const note = pages.pages('find').find.note;
		expect(note).not.toMatch(/不起作用/);
		expect(note.length).toBeGreaterThan(4);
		expect(textWidth(note, 32)).toBeLessThanOrEqual(2 * 1440);
	});
	test('自定义度数:连点几下只在停手后提交一次', ()=>{
		jest.useFakeTimers();
		const { inst, applied, pages } = mk();
		pages.act('pd:cat:key');
		pages.act('pd:set:key:User');
		const n = applied.length;
		const r0 = Number(inst.currentConfig().pdTimeKeyCustom) || 1;
		pages.act('pd:rate:0.1'); pages.act('pd:rate:0.1'); pages.act('pd:rate:-0.01');
		expect(applied.length).toBe(n);
		expect(pages.pages('find').find.note).toBe(`每年推 ${(r0 + 0.19).toFixed(3)}°`);
		jest.advanceTimersByTime(700);
		expect(applied.length).toBe(n + 1);
		expect(inst.currentConfig().pdTimeKeyCustom).toBeCloseTo(r0 + 0.19, 9);
		pages.act('pd:rate:0.1');
		pages.dispose();
		jest.advanceTimersByTime(700);
		expect(applied.length).toBe(n + 1);
		jest.useRealTimers();
	});
	test('在算、出错写在说明里,出错带一颗重试', ()=>{
		const { inst, pages } = mk();
		const retry = jest.spyOn(inst, 'handleRetry').mockImplementation(()=>{});
		inst.setState({ loading: true });
		expect(pages.pages('find').find.note).toBe('正在按新设置重算');
		inst.setState({ loading: false, err: '主限天球数据获取失败：本地排盘服务未就绪。', rows: [] });
		['find', 'events'].forEach((tab)=>{ const p = pages.pages(tab)[tab]; expect(p.note).toMatch(/未就绪/); expect(p.actions.some((a)=>a.id === 'pd:retry')).toBe(true); });
		pages.act('pd:retry');
		expect(retry).toHaveBeenCalledTimes(1);
		expect([pages.owns('pd:today'), pages.owns('play:1')]).toEqual([true, false]);
	});
	test('长名字:去掉说明、留住改进 / 经典这一档;说明太长从后面整句去掉', ()=>{
		expect(methodLabel('Placidus（半弧严密）（改进）', 300)).toBe('Placidus（改进）');
		expect(methodLabel('Ptolemy（半弧）')).toBe('Ptolemy（半弧）');
		setLang('en');
		expect(methodLabel('Placidus（经典）')).toBe('Placidus classic');
		const long = `${'甲'.repeat(60)};${'乙'.repeat(60)}`;
		expect(noteText(long)).toBe('甲'.repeat(60));
		expect(noteText('短', '头:')).toBe('头:短');
		expect(noteText(`${'甲'.repeat(20)}(${'乙'.repeat(20)}),${'丙'.repeat(8)}`, '', { w: 1000, lines: 1 })).toBe(`${'甲'.repeat(20)},${'丙'.repeat(8)}`);
		expect(noteText(`${'甲'.repeat(20)}(${'乙'.repeat(20)}),${'丙'.repeat(18)}`, '', { w: 1000, lines: 1 })).toBe('甲'.repeat(20));
	});

	// —— 时间带 ——
	const uv = (b, f)=>({ u: (b.x + b.track.pad + f * (b.w - b.track.pad * 2)) / PANEL_W, v: 1 - (b.y + b.h / 2) / PANEL_H });
	const panelOf = ({ inst, player, pages })=>{
		const sur = pdSurface(inst, player);
		const ctl = createPanelController({ app: { getState: ()=>({ title: 'x', module: 'pdsphere', toggleGroups: sur.toggles.groups(), play: sur.play.options() }), act: (id)=>sur.toggles.toggle(id.slice(7)) }, local: { pages: pages.pages, shown: pages.shown, owns: pages.owns, act: pages.act, slide: pages.slide } });
		ctl.setOpen(true);
		const press = (id)=>{ const b = ctl.layout.buttons.find((x)=>x.id === id); expect([id, !!b]).toEqual([id, true]); return ctl.click('panel', { u: (b.x + b.w / 2) / PANEL_W, v: 1 - (b.y + b.h / 2) / PANEL_H }); };
		return { ctl, press, bar: ()=>ctl.layout.buttons.find((x)=>x.id === STRIP_ID) };
	};
	test('按住时间带拖:当场换到岁数最近的那条(名单跟着翻过去、亮着),天球不动;松手才转过去,不从头播', ()=>{
		const m = mk(), { inst, player } = m, { ctl, press, bar } = panelOf(m), only = jest.spyOn(inst, 'selectOnly'), play = jest.spyOn(inst, 'selectAndPlay'), at = (f)=>nearestRowIndexByAge(inst.shownRows(), f * inst.getAxisYears(), inst.getBirthMs());
		press('tab:events');
		expect(ctl.slideStart(uv(bar(), 0.2))).toBe(true);
		[0.2, 0.41, 0.733, 0.05].forEach((f)=>{
			ctl.slideMove(uv(bar(), f)); ctl.tick(0.06);      // 拖着的时候面板一秒只重画十来次:过一下再看
			expect(Math.abs(rowAgeYears(inst.shownRows()[player.preview], inst.getBirthMs()) - rowAgeYears(inst.shownRows()[at(f)], inst.getBirthMs()))).toBeLessThan(0.02);
			expect(ctl.layout.buttons.filter((b)=>/^pd:row:/.test(b.id) && b.active).map((b)=>b.id)).toEqual([`pd:row:${player.preview}`]);
			expect(bar().track.value).toBeCloseTo(f, 6);
			expect(ctl.layout.labels.find((l)=>l.note).text).toMatch(/岁前后。松手/);
		});
		expect(only).not.toHaveBeenCalled(); expect(inst.state.selIdx).toBe(-1);
		const idx = player.preview;
		ctl.slideEnd();
		expect(only.mock.calls).toEqual([[idx]]); expect(play).not.toHaveBeenCalled();
		expect([player.preview, inst.state.selIdx, inst.state.playing]).toEqual([-1, idx, false]);
		expect(ctl.layout.buttons.find((b)=>b.id === `pd:row:${idx}`).active).toBe(true);
		time.run(800);
		expect(m.engine.poseFraction()).toBeCloseTo(1, 6);
		expect(bar().track.value).toBeCloseTo(rowAgeYears(inst.shownRows()[idx], inst.getBirthMs()) / 100, 3);
	});
	test('没松手就丢了:什么也没选,名单翻回拖之前那页;点一下带子 = 转到那个岁数;只在这一类里找', ()=>{
		const m = mk(), { inst, player, pages } = m, { ctl, press, bar } = panelOf(m), only = jest.spyOn(inst, 'selectOnly');
		press('tab:events');
		press('pd:page:1');
		const ids = ()=>ctl.layout.buttons.filter((b)=>/^pd:row:/.test(b.id)).map((b)=>b.id), was = ids();
		ctl.slideStart(uv(bar(), 0.9));
		expect(ids()).not.toEqual(was);
		ctl.slideEnd(true);
		expect([ids(), player.preview, only.mock.calls.length]).toEqual([was, -1, 0]);
		press('pd:list:converse');
		ctl.slideStart(uv(bar(), 0.5)); ctl.slideEnd();
		expect(only).toHaveBeenCalledTimes(1);
		const row = inst.shownRows()[inst.state.selIdx];
		expect(isConverseRow(row)).toBe(true);
		expect(Math.abs(rowAgeYears(row, inst.getBirthMs()) - 50)).toBeLessThan(2);
		expect(ctl.click('panel', uv(bar(), 0.1))).toBe(null);      // 带子不当按钮点
		pages.slide('pd:别的', 0.5, 'start');
		expect(player.preview).toBe(-1);
	});
	test('正播着 / 停在此刻时也能拖:拖的时候照旧,松手换过去、停住的标记作废;换了表行、关了面板都不留半截', ()=>{
		const m = mk(), { inst, player, pages } = m;
		player.play(3); time.run(400);
		pages.slide(STRIP_ID, 0.6, 'start');
		expect([player.playing, inst.state.selIdx]).toEqual([true, 3]);
		player.toggle();
		pages.slide(STRIP_ID, 0.6, 'end');
		expect([player.held, player.playing, inst.state.playing]).toEqual([false, false, false]);
		expect(m.engine.playRate).toBe(1);
		pages.slide(STRIP_ID, 0.3, 'start');
		inst.setState({ rows: inst.shownRows().slice() });
		expect(player.preview).toBe(-1);
		pages.slide(STRIP_ID, 0.3, 'move');
		pages.shown('events');
		expect(player.preview).toBe(-1);
		inst.setState({ rows: [] });
		['start', 'move', 'end', 'cancel'].forEach((ph)=>pages.slide(STRIP_ID, 0.3, ph));
		expect(pages.pages('events').over.events[1].track.lanes.map((l)=>l.dots.length)).toEqual([0, 0]);
	});
	test('要紧的:名单上写着、单有一类;各类的带子只画那一类', ()=>{
		const { inst, pages } = mk(), rows = inst.shownRows();
		pages.act('pd:list:major');
		const e = pages.pages('events');
		expect(e.events.items.every((x)=>isMajor(rows[Number(x.id.slice(7))]) && / · 要紧 · [顺逆]推$/.test(x.sub))).toBe(true);
		const n = rows.filter(isMajor).length;
		expect(n).toBeGreaterThan(30);
		expect(e.events.note).toContain(`共 ${n} 条`);
		expect(e.over.events[1].track.lanes.reduce((a, l)=>a + l.dots.length, 0)).toBeLessThanOrEqual(n);
		pages.act('pd:list:direct');
		expect(pages.pages('events').over.events[1].track.lanes[1].dots).toHaveLength(0);
	});
	test('名单里每一条都写得下:谁推到谁不截尾,日期、岁数、要紧、顺逆排在一行', ()=>{
		['zh', 'en'].forEach((lang)=>{
			setLang(lang);
			const { inst, pages } = mk(), n = Math.ceil(inst.shownRows().length / 4), k = lang === 'en' ? 0.85 : 0.97;      // textWidth 把拉丁字母、数字估宽了两成(实画 33 个字母的一行 567,它估 727)
			for(let i = 0; i < 200; i += 1){ pages.act('pd:page:-1'); }
			for(let i = 0; i < n; i += 1){
				pages.pages('events').events.items.forEach((x)=>expect([x.label, x.sub, textWidth(x.label, 38) * k <= 697, textWidth(x.sub, 32) * k <= 697]).toEqual([x.label, x.sub, true, true]));
				pages.act('pd:page:1');
			}
		});
	});
	test('在算 / 出错写在说明里,出错时推运页也有重试(旧的还在也一样);年限换了带子跟着换', ()=>{
		const m = mk(), { inst, pages } = m;
		inst.setState({ err: '主限天球数据获取失败：本地排盘服务未就绪或参数无效。' });
		expect(pages.pages('events').events.actions.map((a)=>a.id)).toEqual(['pd:retry', 'pd:page:-1', 'pd:page:1']);
		['zh', 'en'].forEach((lang)=>{ setLang(lang); fits(board(m, 'events'), lang, 'err'); });
		setLang('zh');
		inst.setState({ err: '', axisYears: 50 });
		const { track } = pages.pages('events').over.events[1];
		expect(track.ticks[track.ticks.length - 1].label).toBe('50');
	});
	test('表行一到就先慢慢算年龄:一帧六十条;先要了就当场算完;同一份表行只算一回', ()=>{
		const { inst, player } = mk(), seen = [];
		const rows = inst.shownRows().map((r)=>Object.defineProperty({ ...r }, 'date', { get(){ seen.push(1); return r.date; } }));
		inst.setState({ rows });
		player.warm(); expect(seen).toHaveLength(60);
		player.warm(); expect(seen).toHaveLength(120);
		const all = player.order('all');
		expect(seen).toHaveLength(rows.length);
		ROW_FILTERS.forEach((f)=>player.order(f.id)); player.warm(); player.order.ageOf(5);
		expect(seen).toHaveLength(rows.length);
		expect(player.order('all')).toBe(all);
	});

	// —— 参考圈与显示:色点、这是什么 ——
	test('参考圈:每个圈的按钮带着球上那一圈的颜色(与桌面版样式表一致);银白的字形是什么写在下面,没开复合运动就不写', ()=>{
		const m = mk(), { inst, player, pages } = m;
		const less = fs.readFileSync(path.join(process.cwd(), 'src/components/astro3d/pdSphere.less'), 'utf8');
		SPHERE_CIRCLES.forEach((c)=>{ const name = /var\((--[\w-]+)\)/.exec(c.color)[1]; expect([c.key, CIRCLE_INK[c.key]]).toEqual([c.key, new RegExp(`${name}: (#[0-9a-f]{6})`).exec(less)[1]]); });
		const l = board(m, 'circles');
		expect(l.buttons.filter((b)=>b.swatch).map((b)=>[b.id, b.swatch])).toEqual(SPHERE_CIRCLES.map((c)=>[`toggle:${c.key}`, CIRCLE_INK[c.key]]));
		inst.setState({ trueMotion: true });
		expect(board(m, 'circles').labels.find((x)=>x.note).text).toMatch(/银白的字形是星的真实位置/);
		pdSurface(inst, player).toggles.toggle('trueMotion');
		expect(board(m, 'circles').labels.find((x)=>x.note).text).not.toMatch(/银白/);
		expect(pages.pages('time').over).toBe(undefined);
	});
	test('显示页:点哪项,下面就写它是什么意思;每一项两种语言都有话说、写得下;换页回来重新起头', ()=>{
		['zh', 'en'].forEach((lang)=>{
			setLang(lang);
			const m = mk(), { ctl, press } = panelOf(m), note = ()=>ctl.layout.labels.find((x)=>x.note).text, ids = pdSurface(m.inst, m.player).toggles.groups().filter((g)=>g.page === 'show').reduce((a, g)=>a.concat(g.items.map((x)=>x.id)), []);
			m.inst.fetchData = ()=>{};
			press('tab:look');      // 「显示」头一页就是这一页
			const blank = note(), said = new Set();
			ids.forEach((id)=>{ press(id); expect(note()).toBe(toggleHelp(id.slice(7))); expect(note()).not.toBe(blank); said.add(note()); fits(board(m, 'show'), lang, id); });
			expect(said.size).toBe(ids.length);
			press('tab:circles'); press('tab:show');
			expect(note()).toBe(blank);
		});
	});

	// —— 方法:几处补齐 ——
	test('弧算法、盘面宫制:一翻到就写这一项管什么(桌面版行名的悬停说明);点了一项后写现在用的是哪一法', ()=>{
		const { pages } = mk(), note = ()=>pages.pages('find').find.note;
		pages.act('pd:cat:arc');
		expect(PD_FIELD_HELP.projection.startsWith(note())).toBe(true);
		expect(note()).toMatch(/决定主限弧/);
		pages.act('pd:turn:1');
		expect(note()).toMatch(/决定主限弧/);
		pages.act('pd:cat:frame');
		expect(note()).toMatch(/^决定盘面与天球的宫头位置/); expect(PD_FIELD_HELP.frame.startsWith(note())).toBe(true);
		pages.act(pages.pages('find').find.items.find((x)=>!x.active).id);
		expect(note()).toMatch(/^现在:弧算法 .+,度数换算 .+$/);
		pages.shown('find');
		expect(note()).toMatch(/^决定盘面/);
		pages.act('pd:cat:key');
		expect(note()).not.toMatch(/决定/);
	});
	test('阿拉伯点:本来就叫「某某点」的不再多一个「点」;没带的照旧补上', ()=>{
		const lots = Object.keys(AstroConst).filter((k)=>/^PARS_/.test(k)).map((k)=>AstroConst[k]).filter((id)=>AstroText.AstroTxtMsg[id] && !/_/.test(id)), twice = /点(（[^）]*）)?点$/;
		expect(lots.length).toBeGreaterThan(5);
		lots.forEach((k)=>{
			const st = pdStoryOf({ prom: `LT_${k}_0`, sig: `N_${k}_0`, arc: 10, date: '1995-01-01 00:00:00' }, Date.UTC(1985, 2, 12));
			[pdPointName(`LT_${k}_0`), st.from].forEach((x)=>expect(x).toMatch(/点(（[^）]*）)?$/));
			[pdPointName(`LT_${k}_0`), st.from, st.to].forEach((x)=>expect(x).not.toMatch(twice));
		});
		expect(pdPointName(`LT_${AstroConst.PARS_SPIRIT}_0`)).toBe('精神点');
	});
	test('扩展:每组各有全选、清空;全选跳过此刻不起作用的、已选上的留着;清空只清这一组;没变就不重算', ()=>{
		const m = mk(), { inst, applied, pages } = m, cfg = ()=>inst.currentConfig(), grid = ()=>pages.pages('find').over.find[1].items;
		pages.act('pd:cat:more');
		expect(grid().map((x)=>x.id)).toEqual([...PD_SIGNIFICATOR_OPTIONS.map((o)=>`pd:set:pdSignificators:${o.value}`), 'pd:set:all:pdSignificators', 'pd:set:none:pdSignificators', 'pd:set:pdPromissorTypes:cusps', 'pd:set:pdPromissorTypes:stars', 'pd:set:pdPromissorTypes:lots', 'pd:set:all:pdPromissorTypes', 'pd:set:none:pdPromissorTypes']);
		const off = (id)=>!!grid().find((x)=>x.id === id).off;
		expect([off('pd:set:none:pdSignificators'), off('pd:set:all:pdSignificators')]).toEqual([true, false]);
		pages.act('pd:set:none:pdSignificators');
		expect(applied).toHaveLength(0);
		pages.act('pd:set:all:pdSignificators');
		expect(cfg().pdSignificators).toEqual(PD_SIGNIFICATOR_OPTIONS.map((o)=>o.value));
		expect(cfg().pdPromissorTypes).toEqual([]);
		expect(off('pd:set:all:pdSignificators')).toBe(true);
		pages.act('pd:set:all:pdPromissorTypes');
		expect(cfg().pdPromissorTypes).toEqual(['cusps', 'stars', 'lots']);
		pages.act('pd:set:none:pdSignificators');
		expect([cfg().pdSignificators, cfg().pdPromissorTypes.length]).toEqual([[], 3]);
		// 世俗制的这几法里,下降 / 天底是重复项:全选不带上它们
		pages.act('pd:cat:way'); pages.act('pd:set:type:1');
		pages.act('pd:cat:arc'); pages.act(every(pages, 'arc').find((x)=>/regiomontanus/i.test(x.id)).id);
		pages.act('pd:cat:more');
		const idle = grid().filter((x)=>/pdSignificators:/.test(x.id) && x.dim && !/^pd:set:(all|none)/.test(x.id)).map((x)=>x.id.split(':').pop());
		expect(idle).toEqual(['Desc', 'IC']);
		pages.act('pd:set:all:pdSignificators');
		expect(cfg().pdSignificators).toEqual(PD_SIGNIFICATOR_OPTIONS.map((o)=>o.value).filter((v)=>!idle.includes(v)));
		['zh', 'en'].forEach((lang)=>{ setLang(lang); pages.act('pd:set:pdSignificators:Desc'); expect(pages.pages('find').find.note).toMatch(lang === 'zh' ? /^现在不起作用:/ : /^No effect: /); fits(board(m, 'find'), lang, 'more'); });
		inst.setState({ err: '主限天球数据获取失败：本地排盘服务未就绪。' });
		expect(grid().map((x)=>x.id)).toContain('pd:retry');
		fits(board(m, 'find'), 'en', 'more-err');
	});
	test('自定义度数:敲多少就是多少,不抹小数;范围外说一声不提交;加减留住原来的小数', ()=>{
		jest.useFakeTimers();
		const m = mk(), { inst, applied, pages } = m, rate = ()=>inst.currentConfig().pdTimeKeyCustom, acts = ()=>pages.pages('find').find.actions.map((a)=>a.id), type = (t)=>Array.from(t).forEach((c)=>pages.act(c === '.' ? 'pd:pad:dot' : `pd:pad:n:${c}`));
		pages.act('pd:cat:key');
		expect(acts()).not.toContain('pd:pad:open');
		pages.act('pd:set:key:User');
		expect(acts()).toContain('pd:pad:open');
		const n = applied.length;
		pages.act('pd:pad:open');
		['zh', 'en'].forEach((lang)=>{ setLang(lang); fits(board(m, 'find'), lang, 'pad'); });
		setLang('zh');
		type('0.9856');
		expect(pages.pages('find').over.find[0].display).toBe('0.9856_°');
		fits(board(m, 'find'), 'zh', 'pad-typed');
		expect(applied).toHaveLength(n);
		pages.act('pd:pad:ok');
		expect([applied.length, rate(), pages.pages('find').over]).toEqual([n + 1, 0.9856, undefined]);
		expect(pages.pages('find').find.note).toBe('每年推 0.9856°');
		pages.act('pd:rate:0.01');
		expect(pages.pages('find').find.note).toBe('每年推 0.9956°');
		jest.advanceTimersByTime(700);
		expect(rate()).toBe(0.9956);
		pages.act('pd:pad:open'); pages.act('pd:pad:dot'); type('5'); pages.act('pd:pad:dot'); type('00'); pages.act('pd:pad:del');
		expect(pages.pages('find').over.find[0].display).toBe('0.50_°');
		pages.act('pd:pad:clear');
		const k = applied.length;
		['', '0', '31', '0.0001', '99999999999'].forEach((t)=>{ pages.act('pd:pad:clear'); type(t); pages.act('pd:pad:ok'); expect(pages.pages('find').over.find[2]).toMatchObject({ bad: true, display: '只能是 0.001 到 30' }); fits(board(m, 'find'), 'zh', 'pad-bad'); });
		expect(applied).toHaveLength(k);
		pages.act('pd:pad:clear'); type('30'); pages.act('pd:pad:ok');
		expect(rate()).toBe(30);
		pages.act('pd:rate:0.1'); jest.advanceTimersByTime(700);
		expect(rate()).toBe(30);
		pages.act('pd:pad:open'); pages.act('pd:pad:back');
		expect(pages.pages('find').over).toBe(undefined);
		pages.act('pd:pad:open'); pages.shown('find');
		expect(pages.pages('find').over).toBe(undefined);
		// 加减到一半就敲了数字:以敲的为准,迟到的那次不再改回去
		pages.act('pd:rate:-0.1'); pages.act('pd:pad:open'); type('1.5'); pages.act('pd:pad:ok'); jest.advanceTimersByTime(700);
		expect(rate()).toBe(1.5);
		jest.useRealTimers();
	});
});

describe('指向与查看', ()=>{
	const ray = (p, side = 0)=>({ origin: { x: 0, y: 0, z: 0 }, direction: { x: p.x + side, y: p.y, z: p.z } });
	const mk = ()=>{ const b = bench(); return { ...b, a: pdSphereInspect(b.inst, b.player) }; };
	test('对着一颗星:挑中它,名牌写有几条推运,位置就是它的位置', ()=>{
		const { engine, a } = mk();
		const p = a.position({ pid: 'N_Mars_0' });
		expect(Math.hypot(p.x, p.y, p.z)).toBeGreaterThan(engine.radius * 0.8);
		const t = a.pick(ray(p));
		expect(t.key).toBe('pd:N_Mars_0');
		expect(a.label(t).title).toBe('火星');
		expect(a.label(t).kicker).toMatch(/^\d+ 条相关方向$/);
		expect(a.pick(null)).toBe(null);
		expect(a.position({ pid: '没有这个点' })).toBe(null);
	});
	test('信息卡:坐标两行、每条方向带应期时刻;英文不露中文', ()=>{
		const { inst, a } = mk();
		const d = a.detail({ pid: 'N_Mars_0' });
		expect(d.rows.map((r)=>r[0])).toEqual(['黄经 / 黄纬', '赤经 / 赤纬']);
		expect(d.list.items.length).toBe(inst.pointDetail('N_Mars_0').directions.length);
		d.list.items.forEach((x)=>{ expect(x.sub).toMatch(/^\d{4}-\d\d-\d\d \d\d:/); expect(x.text).not.toMatch(/\d{4}-\d\d/); });
		expect(new Set(d.list.items.map((x)=>x.text.split(' ')[0]))).toEqual(new Set(['顺推', '逆推']));      // 与「推运」页、时间带上写的是同一对词
		setLang('en');
		expect(JSON.stringify(a.detail({ pid: 'N_Mars_0' }))).not.toMatch(HAN);
		expect(JSON.stringify(a.label({ pid: 'N_Mars_0' }))).not.toMatch(HAN);
	});
	test('点名单里的一条就播;正播着的那条再点 = 停在此刻,再点接着走', ()=>{
		const { inst, player, a } = mk();
		const id = a.detail({ pid: 'N_Mars_0' }).list.items[1].id;
		a.act(id);
		expect([`${inst.state.selIdx}`, player.playing]).toEqual([id, true]);
		expect(a.detail({ pid: 'N_Mars_0' }).list.items.filter((x)=>x.active).map((x)=>x.id)).toEqual([id]);
		time.run(300);
		a.act(id); expect(player.held).toBe(true);
		a.act(id); expect(player.playing).toBe(true);
		a.act('lock');
		expect(`${inst.state.selIdx}`).toBe(id);
	});
	test('正被推着走的那个字形单算一个:跟着它的位置,本命那个还在原处', ()=>{
		const { inst, engine, rowAt, a } = mk();
		inst.selectOnly(rowAt(/^[DSN]_Mars_90/)); time.run(3000);
		engine.scene.updateMatrixWorld(true);
		const pid = inst.shownRows()[inst.state.selIdx].prom;
		const moved = a.position({ pid, mark: true });
		const natal = a.position({ pid });
		expect(Math.hypot(moved.x - natal.x, moved.y - natal.y, moved.z - natal.z)).toBeGreaterThan(engine.radius * 0.2);
		expect(a.pick(ray(moved)).key).toBe(`pd:${pid}@`);
		expect(a.detail({ pid, mark: true }).kicker).toMatch(/正被推着走/);
		expect(a.detail({ pid, mark: true }).rows.map((r)=>r[0])).toContain('自己又走了');
	});
	test('指着提亮、移开复原;摘到手上的是一张干净的(看得见的图层、没有挪位)', ()=>{
		const { engine, a } = mk();
		a.hover({ pid: 'N_Mars_0' });
		expect(engine._hoverPid).toBe('N_Mars_0');
		a.hover(null);
		expect(engine._hoverPid).toBeFalsy();
		const src = engine.pointMeshMap.get('N_Mars_0').dot;
		src.layers.set(30); src.center.set(0.2, 0.9); src.visible = false;
		const c = a.figure({ pid: 'N_Mars_0' });
		expect(c).not.toBe(src);
		expect([c.layers.mask, c.center.x, c.center.y, c.visible]).toEqual([1, 0.5, 0.5, true]);
		expect(src.layers.mask).not.toBe(1);
		expect(a.figure({ pid: '没有这个点' })).toBe(null);
	});
	test('停在半路:历时与各星自己又走了多远当场写出来(说明牌、信息卡同一份),接着走就收起', ()=>{
		const { inst, player, engine, rowAt } = bench();
		player.play(rowAt(/^[DSN]_Mars_90/)); time.run(1200);
		expect(inst.state.trueInfo).toBe(null);
		player.toggle();
		const { trueInfo } = inst.state, f = engine.poseFraction();
		expect(f).toBeGreaterThan(0.05); expect(f).toBeLessThan(0.95);
		expect(trueInfo.drifts.length).toBeGreaterThan(0);
		const { arc } = engine._selection.row;
		expect(trueInfo.days).toBeCloseTo(arc / 360.98564736629 * f, 9);
		const l = pdStoryLines(inst.shownRows()[inst.state.selIdx], inst.getBirthMs(), { info: trueInfo, held: true });
		expect(l.sub).toMatch(/出生[前后].* · 停在此刻$/); expect(l.more).toMatch(/星自己又走了/);
		const base = trueInfo.drifts[0].pid, inspect = pdSphereInspect(inst, player);
		expect(inspect.detail({ pid: base }).rows.some((r)=>r[0] === '自己又走了')).toBe(true);
		player.toggle();
		expect(inst.state.trueInfo).toBe(null);
		time.run(8000);
		expect(inst.state.trueInfo.days).toBeCloseTo(arc / 360.98564736629, 9);
	});
	test('信息卡:这个点没有正看着的那条时,记下岁数离它最近的一条(没在看哪条就按今天);一点就播它', ()=>{
		const { inst, player } = bench(), inspect = pdSphereInspect(inst, player), t = { key: 'pd:N_Sun_0', pid: 'N_Sun_0' };
		const age = (i)=>rowAgeYears(inst.shownRows()[i], inst.getBirthMs()), ids = inst.pointDetail(t.pid).directions.map((d)=>d.idx);
		const best = (from)=>Math.min(...ids.map((i)=>Math.abs(age(i) - from)));
		const nearOf = (d)=>d.list.items.filter((x)=>x.near);
		let d = inspect.detail(t);
		expect(nearOf(d)).toHaveLength(1);
		expect(Math.abs(age(Number(nearOf(d)[0].id)) - player.nowAge())).toBeCloseTo(best(player.nowAge()), 6);
		expect(nearOf(d)[0].sub).toMatch(/^\d{4}-.* · 离今天最近$/);
		const other = inst.shownRows().findIndex((r, i)=>age(i) > 60 && !ids.includes(i));
		inst.selectOnly(other);
		d = inspect.detail(t);
		const near = Number(nearOf(d)[0].id);
		expect(Math.abs(age(near) - age(other))).toBeCloseTo(best(age(other)), 6);
		expect(nearOf(d)[0].sub).toMatch(/离正看的最近$/);
		expect(d.go).toEqual({ id: 'near', label: '播岁数最近的一条' });
		inspect.act('near', t);
		expect([inst.state.selIdx, inst.state.playing]).toEqual([near, true]);
		d = inspect.detail(t);
		expect([nearOf(d).length, d.go.label, d.list.items.filter((x)=>x.active).length]).toEqual([0, '停在此刻', 1]);
		time.run(300); inspect.act('near', t);
		expect([player.held, inst.state.selIdx, inspect.detail(t).go.label]).toEqual([true, near, '接着走']);
		inspect.act('near', t); time.run(9000);
		expect([player.playing, inspect.detail(t).go.label]).toEqual([false, '再播一遍']);
		inspect.act('near', t);
		expect([inst.state.selIdx, player.playing]).toEqual([near, true]);
		// 没有方向的点、空的点都不出按钮,也不误播
		const bare = Object.keys(inst.engine.res.points).find((pid)=>!inst.pointDetail(pid).directions.length);
		if(bare){ expect(inspect.detail({ pid: bare }).go).toBe(undefined); }
		['', 'x', '-1', null].forEach((id)=>inspect.act(id, t));
		expect(inst.state.selIdx).toBe(near);
		['zh', 'en'].forEach((lang)=>{
			setLang(lang);
			inst.selectOnly(other);
			const card = { ...inspect.detail(t), actions: {}, footer: 'x' };
			if(lang === 'en'){ expect(JSON.stringify(card)).not.toMatch(HAN); }
			for(let page = 0; page < 40; page += 1){ const l = layoutCard({ ...card, list: { ...card.list, page } }); expect(l.overflow).toBe(false); l.list.items.forEach((b)=>{ expect(b.sub[0]).not.toMatch(/…/); }); if(page >= l.list.pages - 1){ break; } }
		});
	});
	test('银白的字形指得中:写明是星的真实位置、自己又走了多远;跟着它走;没画出来时指不到', ()=>{
		const { inst, player, engine, rowAt } = bench(), inspect = pdSphereInspect(inst, player);
		const ray = (p)=>{ const l = Math.hypot(p.x, p.y, p.z); return { origin: { x: 0, y: 0, z: 0 }, direction: { x: p.x / l, y: p.y / l, z: p.z / l } }; };
		expect(inspect.position({ pid: 'N_Moon_0', real: true })).toBe(null);
		inst.selectOnly(rowAt(/^[DSN]_Mars_90/, 80)); time.run(1000);
		engine.scene.updateMatrixWorld(true);
		const moon = engine._trueEntries.find((x)=>/Moon/.test(x.pid)), at = inspect.position({ pid: moon.pid, real: true });
		const hit = inspect.pick(ray(at));
		expect(hit).toEqual({ key: `pd:${moon.pid}~`, pid: moon.pid, real: true });
		expect(inspect.label(hit)).toEqual({ title: pdPointName(moon.pid), kicker: '星的真实位置' });
		const d = inspect.detail(hit), drift = inst.state.trueInfo.drifts.find((x)=>x.pid === moon.pid);
		expect(d.rows[1][0]).toBe('自己又走了');
		expect(d.rows[1][1]).toContain(`${drift.dLon > 0 ? '+' : ''}${drift.dLon.toFixed(2)}°`);
		expect(layoutCard({ ...d, actions: {}, footer: 'x' }).overflow).toBe(false);
		// 本体照旧指得中本体
		const natal = inspect.position({ pid: moon.pid }), self = inspect.pick(ray(natal));
		expect(self && self.real).toBeFalsy();
		const hover = jest.spyOn(engine, 'setHoverPoint');
		inspect.hover(hit); expect(hover).toHaveBeenLastCalledWith(null);
		expect(inspect.figure(hit)).toBeTruthy();
		setLang('en');
		expect(JSON.stringify([inspect.label(hit), inspect.detail(hit)])).not.toMatch(HAN);
		player.reset(); time.run(1000);
		expect([inspect.position(hit), (inspect.pick(ray(at)) || {}).real]).toEqual([null, undefined]);
	});
});
