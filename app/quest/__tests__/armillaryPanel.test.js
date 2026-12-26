// 浑天仪(立体)的面板与信息卡:桌面版有的开关一个不少,两种语言每一页都排得下、不截字,点了改的是同一份设置;细目整份换成英文不留汉字。
import * as THREE from 'three';
import { loadCatalog } from './helpers/skyWorld';
import { ballWorld, paperPens } from './helpers/ballWorld';
import { LAYER_ROWS, LAYER_SETS, SPEEDS, STEPS, UPS, BACKDROPS, BODY_COLORS, SKYBALL_PAGE_SETTINGS, layersOfSet } from '../../components/astro3d/skyball/settings';
import { STYLE_ARMILLARY, STYLE_PLAIN, defaultChartOpt } from '../../components/astro3d/astro3dMain/sceneConst';
import { PALACES } from '../../components/astro3d/skyball/circles';
import { layoutPanel, pagesOf } from '../xr/xrPanel';
import { cuts, faults } from './helpers/panelInk';
import { createPanelController } from '../xr/panelController';
import { lensItems } from '../xr/lensPref';
import { layoutCard, wrapText } from '../xr/holo';
import { buildXrPanelState } from '../questXrBridge';
import { createBallPanel, CENTRES, MAGS, PLAIN_ROWS } from '../xr/skyball/panel';
import { Finder, armillaryInspect, cardOf } from '../xr/skyball/inspect';
import { poleList } from '../xr/skyball/writing';
import { createChartPage } from '../xr/chartPage';
import { setLang } from '../questI18n';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);
	return m.exports;
});
jest.mock('../../services/planetarium', ()=>({ fetchPlanetariumState: jest.fn(()=>new Promise(()=>{})), fetchPlanetariumEphemeris: jest.fn(()=>new Promise(()=>{})) }));

let catalog, pens, w, at, panel;
beforeAll(async ()=>{ catalog = await loadCatalog(); });
beforeEach(()=>{
	localStorage.clear(); setLang('zh'); pens = paperPens();
	w = ballWorld(THREE, catalog);
	at = { look: STYLE_ARMILLARY, centre: 'geo', outside: false, measuring: false };
	panel = createBallPanel({
		look: ()=>at.look, engine: ()=>(at.look === STYLE_ARMILLARY ? w.e : null), plain: ()=>(at.look === STYLE_PLAIN ? at.plain : null), centre: ()=>at.centre, outside: ()=>at.outside, measuring: ()=>at.measuring,
		say: jest.fn(), turn: jest.fn((ref)=>{ at.turned = ref; }), setMeasure: (on)=>{ at.measuring = on; }, setLook: (k)=>{ at.look = k; }, setCentre: (k)=>{ at.centre = k; },
	});
});
afterEach(()=>{ w.close(); pens.mockRestore(); setLang('en'); });

const profile = (i)=>({ id: `p${i}`, name: `名字很长很长的命盘第${i}张`, date: '1990-03-13', time: '12:30:00', zone: '+08:00', place: { name: '北京', en: 'Beijing', gpsLat: 39.9, gpsLon: 116.4 } });
// 面板的真正拼法(应用给的 + 会话给的 + 这里给的)
const full = (tab)=>{
	const profiles = [1, 2, 3, 4].map(profile);
	const ctl = createPanelController({
		app: { getState: (t)=>buildXrPanelState({ profile: profiles[0], profiles, module: 'chart3d', surface: null, chartPage: createChartPage(), options: { hsys: 1, zodiacal: 0 } }, t), act(){} },
		local: {
			view: ()=>[{ id: 'view:inside', label: '站在球心 Stand inside' }, { id: 'view:orb', label: 'Globe in front' }, { id: 'view:reset', label: 'Reset' }],
			toggles: ()=>[{ id: 'local:ground', label: 'Floor' }, { id: 'local:sound', label: 'Sounds' }], labels: ()=>panel.labels(), pages: (t)=>panel.pages(t), lens: ()=>lensItems('m'),
			session: ()=>({ environmentBlendMode: 'opaque' }), owns: ()=>false, act(){},
		},
	});
	ctl.setOpen ? ctl.setOpen(true) : ctl.toggle();
	if(tab){ ctl.click(`tab:${tab}`); }
	ctl.refresh();
	return ctl;
};
const TABS = ['home', 'time', 'find', 'read', 'chart', 'more', 'looks', 'show', 'marks', 'circles', 'text', 'style', 'view'];
const rowIds = (rows)=>(rows || []).flatMap((r)=>[...(r.items || []), ...(r.after || []), ...(r.keys || []).flat()].map((i)=>i.id));
const ids = (x)=>[].concat(...['time', 'play', 'mag', 'presets', 'places'].map((k)=>(k === 'time' ? (x.time ? x.time.steps : []) : x[k] || [])), ...(x.toggleGroups || []).map((g)=>g.items)).map((i)=>i.id);

describe('面板', ()=>{
	test('两种语言、站在球心与从外面看、地心与日心:每一页都排得下,按钮不出界、字不截', ()=>{
		const bad = [];
		['zh', 'en'].forEach((lang)=>{
			setLang(lang);
			[[false, 'geo'], [true, 'geo'], [true, 'helio']].forEach(([outside, centre])=>{
				at.outside = outside; at.centre = centre;
				TABS.filter((tab)=>!['chart', 'read'].includes(tab)).forEach((tab)=>{      // 命盘、解盘另有自己的版面测试
					const base = { title: 'x', module: 'chart3d', profiles: [1, 2, 3, 4].map((i)=>({ id: `profile:${i}`, label: '名字很长很长的命盘' })), modules: [{ id: 'module:a', label: 'Planetarium' }, { id: 'module:b', label: '3D chart' }, { id: 'module:c', label: 'Primary directions' }], langs: [{ id: 'lang:zh', label: '中文' }, { id: 'lang:en', label: 'English' }], room: [{ id: 'room:1', label: 'See the room' }], lens: lensItems('m'), view: [{ id: 'view:a', label: 'Stand inside' }, { id: 'view:b', label: 'Globe in front' }, { id: 'view:reset', label: 'Reset' }] };
					const lay = layoutPanel({ ...base, toggles: [{ id: 'local:ground', label: 'Floor' }, { id: 'local:sound', label: 'Sounds' }], labels: panel.labels(), ...panel.pages(tab), tab }), tag = `${lang} ${outside ? '外' : '里'} ${centre} ${tab}`;
					expect(lay.tab).toBe(tab);
					faults(lay).concat(cuts(lay, ['名字很长很长的命盘'])).forEach((x)=>bad.push(`${tag} ${x}`));
				});
			});
		});
		expect(bad).toEqual([]);
	});
	test('「找」的每一类两种语言都不截字', ()=>{
		const bad = [];
		['zh', 'en'].forEach((lang)=>{
			setLang(lang);
			panel.pages('find').find.cats.map((c)=>c.id).forEach((id)=>{
				panel.act(id);
				const s = panel.pages('find'), lay = layoutPanel({ ...s, title: 'x', tab: 'find' });
				expect(s.find.items.length).toBeGreaterThan(5);
				faults(lay).concat(cuts(lay)).forEach((x)=>bad.push(`${lang} ${id} ${x}`));
				lay.buttons.forEach((b)=>{ if(lang === 'en' && /[\u3400-\u9fff]/.test(b.label)){ bad.push(`汉字 ${b.label}`); } });
			});
		});
		expect(bad).toEqual([]);
	});
	test('桌面版有的都有:每个图层、每套搭配、每档快慢与步长、竖轴、底色、配色、中心、星等', ()=>{
		const inside = new Set(ids(panel.pages('show')));
		at.outside = true;
		const all = new Set([...inside, ...ids(panel.pages('show')), ...rowIds(panel.pages('style').style.rows)]);
		LAYER_ROWS.forEach((r)=>expect(all).toContain(`ball:layer:${r.key}`));
		LAYER_SETS.forEach((r)=>expect(all).toContain(`ball:set:${r.key}`));
		SPEEDS.forEach((r)=>expect(all).toContain(`ball:play:${r.key}`));
		STEPS.forEach((r)=>['+', '-'].forEach((s)=>expect(all).toContain(`time:${s}ball:${r.key}`)));
		UPS.forEach((r)=>expect(all).toContain(`ball:pick:up:${r.value}`));
		BACKDROPS.forEach((r)=>expect(all).toContain(`ball:pick:backdrop:${r.value}`));
		panel.act('style:go:chart'); const chart = rowIds(panel.pages('style').style.rows); BODY_COLORS.forEach((r)=>expect(chart).toContain(`style:color:${r.value}`));
		CENTRES.forEach((k)=>expect(all).toContain(`ball:centre:${k}`));
		MAGS.forEach((m)=>expect(all).toContain(`ball:mag:${m}`));
		all.forEach((id)=>expect([id, panel.owns(id)]).toEqual([id, true]));
	});
	test('点了就改同一份设置,而且记在本机:退出沉浸后平面那边也是这样', ()=>{
		const saved = ()=>SKYBALL_PAGE_SETTINGS.load();
		panel.act('ball:layer:mansions'); expect(w.e.set.layers.mansions).toBe(false); expect(saved().layers.mansions).toBe(false);
		panel.act('ball:set:chinese'); expect(w.e.set.layers).toEqual(expect.objectContaining(layersOfSet('chinese')));
		panel.act('ball:mag:4'); expect(w.e.set.starLimit).toBe(4); expect(saved().starLimit).toBe(4);
		panel.act('ball:pick:up:pole'); expect(w.e.set.up).toBe('pole');
		panel.act('ball:pick:houseLabel:number'); expect(w.e.set.houseLabel).toBe('number');
		panel.act('ball:text:1.25'); expect(saved().textSize).toBe(1.25);
		panel.act('style:spin'); expect(w.e.set.spin).toBe(true);
	});
	test('走时:快慢、倒退、停、回起盘;往前往后按各自的步长走,不改记着的那一档', ()=>{
		panel.act('ball:play:two'); expect(w.e.playing).toBe(true); expect(w.e.set.speed).toBe('two');
		panel.act('ball:play:back'); expect(w.e.back).toBe(-1);
		expect(panel.pages('home').run).toEqual({ on: true, text: expect.stringMatching(/倒走/), pick: 'ball:play:two' });
		panel.act('local:play'); expect(w.e.playing).toBe(false);
		// 再点:照原来的快慢、方向接着走
		panel.act('local:play'); expect([w.e.playing, w.e.back, w.e.set.speed]).toEqual([true, -1, 'two']); panel.act('local:play');
		w.e.setOffset(0);
		const kept = w.e.set.step;
		panel.act('time:+ball:day'); expect(w.e.offset).toBeCloseTo(24, 6);
		panel.act('time:-ball:hour'); expect(w.e.offset).toBeCloseTo(23, 6);
		expect(w.e.set.step).toBe(kept);
		expect(panel.pages('time').time.current).toMatch(/^2026-12-24 01:48 · /);
		panel.act('ball:play:origin'); expect(w.e.offset).toBe(0);
	});
	test('「此刻」把天转到现在、停下,命盘不动:这个键归浑天仪;简洁画法没有自己的时刻,照旧交给应用', ()=>{
		expect(panel.owns('now')).toBe(true);
		panel.act('ball:play:two'); panel.act('now');
		expect(w.e.playing).toBe(false);
		expect(w.e.jd).toBeCloseTo(Date.now() / 86400000 + 2440587.5, 4);
		panel.act('ball:play:origin'); expect(w.e.offset).toBe(0);
		at.look = STYLE_PLAIN; expect(panel.owns('now')).toBe(false);
	});
	describe('简洁画法', ()=>{
		const settings = require('fs').readFileSync(require('path').join(process.cwd(), 'src/components/astro3d/Astro3DSettingsPanel.js'), 'utf8');      // eslint-disable-line global-require
		const desktop = Array.from(settings.slice(settings.indexOf('const SWITCH_GROUPS'), settings.indexOf('const pct')).matchAll(/key: '([^']+)', label: '([^']+)'(, not: true)?/g)).map((m)=>[m[1], m[2], !!m[3]]).filter((x)=>x[0] !== '摄像机旋转');
		beforeEach(()=>{
			at.look = STYLE_PLAIN;
			at.plain = { chartOpt: defaultChartOpt(STYLE_PLAIN), applyOption: jest.fn((k, v)=>{ at.plain.chartOpt[k] = v; }) };
		});
		test('显示开关与桌面版「显示设置」同一批键、同样的中文、同样的反正;点了走同一个入口', ()=>{
			at.outside = true;
			expect([].concat(...PLAIN_ROWS.map((r)=>r.items.map(([k, zh, , not])=>[k, zh, !!not]))).sort()).toEqual(desktop.sort());
			const shown = ()=>Object.fromEntries([].concat(...panel.pages('show').toggleGroups.map((g)=>g.items)).map((i)=>[i.id, i.on]));
			desktop.forEach(([k, , not])=>expect([k, shown()[`ball:opt:${k}`]]).toEqual([k, !!at.plain.chartOpt[k] !== not]));
			desktop.forEach(([k])=>{
				const id = `ball:opt:${k}`, was = shown()[id], stored = at.plain.chartOpt[k];
				expect(panel.owns(id)).toBe(true); panel.act(id);
				expect(at.plain.applyOption).toHaveBeenLastCalledWith(k, !stored); expect(shown()[id]).toBe(!was);
			});
		});
		test('站在球心时地球收起来了:地球那一行不出;换画法途中没有引擎:只剩画法', ()=>{
			expect(panel.pages('show').toggleGroups.some((g)=>g.items.some((i)=>i.id === 'ball:opt:隐藏地球'))).toBe(false);
			at.plain = null;
			expect(panel.pages('show').toggleGroups).toHaveLength(1); expect(()=>panel.act('ball:opt:宫位线')).not.toThrow();
		});
		test('两种语言都排得下、不截字,英文没有汉字', ()=>{
			const bad = [];
			at.outside = true;
			['zh', 'en'].forEach((lang)=>{
				setLang(lang);
				['show', 'circles'].forEach((tab)=>{
					const l = layoutPanel({ ...panel.pages(tab), view: [{ id: 'view:a', label: 'x' }], tab });
					expect(l.tab).toBe(tab); expect(l.overflow).toBe(false);
					faults(l).concat(cuts(l)).forEach((x)=>bad.push(`${lang} ${tab} ${x}`));
					l.buttons.forEach((b)=>{ if(lang === 'en' && /[\u3400-\u9fff]/.test(b.label)){ bad.push(`汉字 ${b.label}`); } });
				});
			});
			expect(bad).toEqual([]);
		});
	});
	test('换画法、换中心、找、量角交给这一场去办;简洁画法没有时刻与「找」', ()=>{
		panel.act('ball:centre:mars'); expect(at.centre).toBe('mars');
		at.centre = 'geo';
		panel.act('ball:find:b:Venus'); expect(at.turned).toBe('b:Venus');
		panel.act('ball:measure'); expect(at.measuring).toBe(true);
		panel.act(`ball:look:${STYLE_PLAIN}`); expect(at.look).toBe(STYLE_PLAIN);
		const p = panel.pages('show');
		expect(p.time).toBeUndefined(); expect(p.find).toBeUndefined();
		expect(p.toggleGroups).toHaveLength(1); expect(p.places).toHaveLength(CENTRES.length);
		expect(panel.labels()).toEqual([]);
	});
	test('接在真的面板控制器上照样翻页', ()=>{
		const ctl = full();
		expect(ctl.layout.tabs).toEqual(['home', 'time', 'find', 'read', 'chart', 'look', 'more']); expect(pagesOf(ctl.state)).toEqual(TABS);
		expect(ctl.layout.overflow).toBe(false);
	});
});

describe('信息卡', ()=>{
	// 一面写不下的分几面(「更多资料」翻过去):一面一面翻完,行都收齐
	const whole = (ad, t)=>{ const first = ad.detail(t), rows = first ? first.rows.slice() : [], all = first ? [first] : []; for(let k = 1; first && k < (first.pages || 1); k += 1){ ad.act('more', t); const d = ad.detail(t); rows.push(...d.rows); all.push(d); } if(all.length > 1){ ad.act('more', t); } return first ? { ...first, rows, all } : first; };
	const every = ()=>{
		const { e } = w, D = catalog.tiers[0];
		return [].concat(
			e.bodies.map((b)=>`b:${b.id}`), ['Asc', 'Desc', 'MC', 'IC'].map((x)=>`x:${x}`), Array.from({ length: 12 }, (_, i)=>`z:${i}`), PALACES.map((_, i)=>`h:${i + 1}`),
			e.mansions.map((m)=>`m:${m.name}`), ['ecliptic', 'equator', 'horizon', 'meridian', 'vertical', 'galactic', 'precession'].map((x)=>`c:${x}`), poleList(e).map((p)=>`p:${p[0]}`), ['p:here', 'w:90'],
			(w.arm.chords || []).map((c)=>`r:${c.key}`), [0, 5, 40, 300, 1500].filter((i)=>i < D.count).map((i)=>`s:0.${i}`), ['a:0', 'a:40', 't:0', 'f:Ori', 'd:0'], ['q:0.6,0,0.8'],
		);
	};
	test('每一类都有细目;中文照桌面版,英文一个汉字都不剩', ()=>{
		w.e.setSettings({ ...w.e.set, layers: LAYER_ROWS.reduce((m, r)=>({ ...m, [r.key]: true }), {}) }); w.step(0.2, true);
		const ad = armillaryInspect(w.arm, new Finder(w.arm), { turn(){}, measuring: ()=>false, mark(){}, held: { of: ()=>null } });
		const left = [], none = [];
		every().forEach((ref)=>{
			const t = { key: ref, ref };
			setLang('zh');
			const zh = whole(ad, t);
			if(!zh || !zh.title || !(zh.rows.length || zh.list)){ none.push(ref); return; }
			setLang('en');
			const en = whole(ad, t), words = JSON.stringify([en, ad.label(t)]);
			expect(en.rows.length).toBe(zh.rows.length);
			(words.match(/[^"]*[\u3400-\u9fff][^"]*/g) || []).forEach((s)=>left.push(`${ref} ${s}`));
			// 行名两行放得下
			en.rows.forEach(([k])=>{ if(wrapText(k, 30, 268, 2).some((ln)=>/…$/.test(ln))){ left.push(`截断 ${k}`); } });
			[...zh.all, ...en.all].forEach((d)=>expect([ref, layoutCard({ ...d, actions: {}, held: true, footer: 'x' }).overflow]).toEqual([ref, false]));      // 每一面都写在板里
		});
		expect(none).toEqual([]);
		expect(Array.from(new Set(left))).toEqual([]);
	});
	test('整张星表扫一遍:所有星官、星座、星云星团、最亮的四百颗星,换几个钟点,英文都不夹汉字', ()=>{
		const { e } = w, ad = armillaryInspect(w.arm, new Finder(w.arm), { turn(){}, measuring: ()=>false, mark(){}, held: { of: ()=>null } }), left = new Set(), D = catalog.tiers[0];
		const refs = [].concat(catalog.asterisms.map((_, i)=>`a:${i}`), catalog.walls.map((_, i)=>`t:${i}`), Array.from(new Set(e.field.figures.map((f)=>`f:${f.key.slice(0, 3)}`))), catalog.dso.map((_, i)=>`d:${i}`), Array.from({ length: 400 }, (_, i)=>i).filter((i)=>i < D.count).map((i)=>`s:0.${i}`));
		const scan = (list)=>list.forEach((ref)=>{ const t = { key: ref, ref }, d = whole(ad, t); (JSON.stringify([d, ad.label(t)]).match(/[^"]*[\u3400-\u9fff][^"]*/g) || []).forEach((x)=>left.add(`${ref.slice(0, 2)} ${x}`)); });
		setLang('en');
		scan(refs);
		[3, 7, 12, 17, 22, 47].forEach((h)=>{ e.setOffset(h); w.step(0); scan(e.bodies.map((b)=>`b:${b.id}`).concat(['x:Asc', 'x:MC', 'h:1', 'h:7', 'z:3', 'c:horizon', 'p:here'], (w.arm.chords || []).map((c)=>`r:${c.key}`))); });
		expect(Array.from(left)).toEqual([]);
	});
	test('换中心看:每颗的细目英文不夹汉字,指得到也说得出在哪', ()=>{
		const IDS = ['Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'], { e } = w;
		e.setCenterMode('helio', { center: 'helio', bodies: IDS.map((id, i)=>({ id, lon: i * 40, lat: 0.5, dist: 0.4 + i * 3, speed: i % 2 ? 1 : -0.4 })), orbits: IDS.reduce((m, id, i)=>({ ...m, [id]: { closed: true, samples: Array.from({ length: 24 }, (_, k)=>({ lon: k * 15, lat: 0, dist: 0.4 + i * 3 })) } }), {}), aspects: [{ a: 'Mars', b: 'Venus', aspect: 120, orb: 1 }] });
		at.centre = 'helio'; w.step(0, true); w.step(0, true);
		const ad = armillaryInspect(w.arm, new Finder(w.arm), { turn(){}, measuring: ()=>false, mark(){}, held: { of: ()=>null } });
		setLang('en');
		e.around.bodies.forEach((b)=>{ const t = { key: `b:${b.id}`, ref: `b:${b.id}` }, d = ad.detail(t); expect(d.rows.length).toBeGreaterThan(1); expect(JSON.stringify([d, ad.label(t)])).not.toMatch(/[\u3400-\u9fff]/); expect(ad.position(t)).toBeTruthy(); });
		expect(panel.pages('find').find.items).toHaveLength(e.around.bodies.length);
	});
	test('点中:突出它的相位、圈出来;再点已经点中却没突出的那颗 = 突出它;关掉 = 全亮', ()=>{
		const ad = armillaryInspect(w.arm, new Finder(w.arm), { turn(){}, measuring: ()=>false, mark(){}, held: { of: ()=>null } }), { e } = w;
		expect([e.pick, e.focus]).toEqual(['b:Sun', false]);
		ad.select({ key: 'b:Sun', ref: 'b:Sun' }); expect([e.pick, e.focus]).toEqual(['b:Sun', true]);
		ad.select({ key: 'b:Sun', ref: 'b:Sun' }); expect(e.focus).toBe(true);
		ad.select({ key: 'b:Mars', ref: 'b:Mars' }); expect([e.pick, e.focus]).toEqual(['b:Mars', true]);
		ad.select(null); expect([e.pick, e.focus]).toEqual([null, false]);
	});
	test('每一样都说得出它在哪(引线、转过去看都靠它)', ()=>{
		const ad = armillaryInspect(w.arm, new Finder(w.arm), { turn(){}, measuring: ()=>false, mark(){}, held: { of: ()=>null } });
		const lost = every().filter((ref)=>{ const p = ad.position({ key: ref, ref }); return !p || !Number.isFinite(p.x + p.y + p.z); });
		expect(lost).toEqual([]);
	});
	test('相位一栏:没有的不写空行', ()=>{ expect(cardOf({ title: '太阳', type: '', groups: [{ title: '此刻', rows: [{ label: '高度', value: '10°' }] }] }).list).toBe(null); });
});
