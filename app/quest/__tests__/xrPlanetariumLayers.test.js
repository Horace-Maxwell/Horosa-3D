// 天文馆的沉浸面板:桌面版「图层」一栏的全部开关、六套搭配、星等上下限、流速档都取自它的 sky/settings.js;
// 这里看英文名一个不缺、分页合适,点了交给天文馆自己的同名方法。
import { LAYER_GROUPS, PRESETS, SPEEDS, STAR_LIMIT_MAX, STAR_LIMIT_MIN, speedAt } from '../../components/planetarium/sky/settings';
import { buildXrPanelState, runXrAction } from '../questXrBridge';
import { layoutPanel } from '../xr/xrPanel';
import { playToggle } from '../xr/microGestures';
import { setLang } from '../questI18n';
import { createSkyBridge, skySurface } from '../panes/skyBridge';
import { createPlayMemory } from '../xr/skyRigPlay';
import { DAY_STEP_SPEED, PLAY_SPEEDS, XR_LAYER_GROUPS, XR_MAG_STEPS, layerGroups, levelOf, magItems, playItems, presetItems, presetLayers, speedOfLevel, speedWords } from '../panes/skyPanel';

const CJK = /[\u3400-\u9fff]/;
beforeEach(()=>{ setLang('zh'); });
afterAll(()=>{ setLang('en'); });

test('面板上的图层与桌面版逐项一致(组、键、中文名、次序),每一项都有英文名;同一组里英文不重名', ()=>{
	expect(XR_LAYER_GROUPS.map((g)=>[g.id, g.label[0]])).toEqual(LAYER_GROUPS.map((g)=>[g.id, g.title]));
	XR_LAYER_GROUPS.forEach((g, i)=>{
		expect(g.chips.map(([k, zh])=>[k, zh])).toEqual(LAYER_GROUPS[i].layers.map(([k, zh])=>[k, zh]));
		[g.label[1], ...g.chips.map((c)=>c[2])].forEach((en)=>{ expect(en).toBeTruthy(); expect(en).not.toMatch(CJK); });
		expect(new Set(g.chips.map((c)=>c[2])).size).toBe(g.chips.length);
		expect(['show', 'circles', 'marks', 'text']).toContain(g.page);
	});
	expect(XR_LAYER_GROUPS.reduce((n, g)=>n + g.chips.length, 0)).toBe(46);
	const sky = layerGroups(([k, zh])=>({ id: `toggle:${k}`, label: zh, on: true }), true)[0];
	expect(sky.items[sky.items.length - 1]).toEqual({ id: 'toggle:trueSize', label: '真实大小', on: true });
});

test('星等 2–8:一等一档,「+0.5」加半等、再点去掉;落在两档之间的取近的;关着恒星时没有一档亮着', ()=>{
	expect(XR_MAG_STEPS).toEqual([2, 3, 4, 5, 6, 7, 8]);
	expect([XR_MAG_STEPS[0], XR_MAG_STEPS[6]]).toEqual([STAR_LIMIT_MIN, STAR_LIMIT_MAX]);
	const lit = (...a)=>magItems(...a).filter((x)=>x.active).map((x)=>x.id);
	expect(lit(6)).toEqual(['mag:6']);
	expect(lit(4.4)).toEqual(['mag:4', 'mag:4.0']);
	expect(lit(4.2)).toEqual(['mag:4']);
	expect(lit(6, false)).toEqual([]);
	const half = (v)=>magItems(v)[7];
	expect(half(6)).toEqual({ id: 'mag:6.5', label: '+0.5', active: false });
	expect(half(6.5)).toEqual({ id: 'mag:6.0', label: '+0.5', active: true });
	expect(half(8)).toMatchObject({ id: 'mag:8.0', active: false, off: true });
	// 每一半等都点得到,编号从不撞车;出了上下限的不给
	let at = 2;
	const seen = [];
	for(let i = 0; i < 13; i += 1){
		const items = magItems(at);
		expect(new Set(items.map((x)=>x.id)).size).toBe(items.length);
		seen.push(at);
		at = Number((Number.isInteger(at) ? items[7] : items.find((x)=>x.id === `mag:${Math.ceil(at)}`)).id.slice(4));
	}
	expect(seen).toEqual(Array.from({ length: 13 }, (_, i)=>2 + i / 2));
	magItems(8).concat(magItems(2)).forEach((x)=>{ const v = Number(x.id.slice(4)); expect(v >= STAR_LIMIT_MIN && v <= STAR_LIMIT_MAX).toBe(true); });
});

test('六套搭配照桌面版,正用着的那套亮着;英文名齐', ()=>{
	expect(presetItems().map((x)=>[x.id, x.label])).toEqual(PRESETS.map((p)=>[`preset:${p.id}`, p.title]));
	PRESETS.forEach((p)=>{
		expect(presetLayers(p.id)).toEqual(p.layers);
		expect(presetItems(p.layers).filter((x)=>x.active).map((x)=>x.id)).toEqual([`preset:${p.id}`]);
	});
	expect(presetItems({ ...PRESETS[0].layers, figures: true }).some((x)=>x.active)).toBe(false);
	expect(presetLayers('nope')).toBeNull();
	setLang('en');
	presetItems().forEach((x)=>expect(x.label).not.toMatch(CJK));
});

test('播放档:暂停、实时、60 / 600 / 3600 倍、一秒三小时、一天一步,接桌面版每秒一天以上的几档;倒退另是一格', ()=>{
	expect(PLAY_SPEEDS).toEqual([0, 1, 60, 600, 3600, 10000, DAY_STEP_SPEED, 86400, 7 * 86400, 30 * 86400, 365 * 86400]);
	const lit = (...a)=>playItems(...a).filter((x)=>x.active).map((x)=>x.id);
	expect(lit(0)).toEqual(['play:0']);
	expect(lit(-600)).toEqual(['play:600', 'play:back']);
	expect(lit(0, true)).toEqual(['play:0', 'play:back']);
	expect(playItems().slice(-7).map((x)=>x.label)).toEqual(['3时', '一天一步', '1天', '1周', '1月', '1年', '倒着走']);
	setLang('en');
	playItems().forEach((x)=>expect(x.label).not.toMatch(CJK));
	expect(playItems().slice(5, 11).map((x)=>x.label)).toEqual(['3 h', 'Day by day', '1 day', '1 wk', '1 mo', '1 yr']);
	// 拇指点一下:停、再点按原来的快慢接着;「倒退」那一格不当成一档
	expect(playToggle(playItems(-600), 0)).toEqual({ id: 'play:0', speed: 0, from: 600 });
	expect(playToggle(playItems(0, true), 600)).toEqual({ id: 'play:600', speed: 600 });
});

test('倍数 ↔ 桌面版流速档:取最近的一档,一样近取慢的;正负对称', ()=>{
	SPEEDS.forEach((_, i)=>{ expect(levelOf(speedOfLevel(i + 1))).toBe(i + 1); expect(speedOfLevel(-(i + 1))).toBeCloseTo(speedAt(-(i + 1)) * 86400, 3); });
	expect([levelOf(600), levelOf(-600), levelOf(3600), levelOf(10000), levelOf(DAY_STEP_SPEED)]).toEqual([3, -3, 5, 6, 8]);
	expect([levelOf(0), speedOfLevel(0)].map(Math.abs)).toEqual([0, 0]);
});

test('平面页面的每一档都认得:写得出多快、算在走,一点就停,再点接着那个快慢(360、1000 倍不在头显的单子里)', ()=>{
	const b = createSkyBridge(), engine = { alive: true, jd: 2461396.04, rate: 0, scene: {}, setRate(v){ this.rate = v; }, on: { onTick(){} } };
	const page = { engine, base: { zone: '+08:00', clone(){ return this; } }, level: 0, layers: {}, starLimit: 6, bigDiscs: true, setSpeed(n){ page.level = n; b.current = { ...page }; } };
	const rig = { app: { getState: ()=>{ const { play } = skySurface(b); return { play: play.options(), speed: play.value() }; }, act: (id)=>skySurface(b).play.set(Number(id.split(':')[1])) }, refresh(){}, sound(){} };
	const seen = [];
	SPEEDS.forEach((_, i)=>[1, -1].forEach((way)=>{
		page.setSpeed((i + 1) * way); const mem = createPlayMemory(rig), s = rig.app.getState(), was = mem.look(s.play, s.speed), v = Math.round(SPEEDS[i][0] * 86400);
		expect([way * v, was.on, was.speed, was.back]).toEqual([way * v, true, v, way < 0]);
		const words = speedWords(was.speed, was.back); expect(words).not.toMatch(/停/); seen.push(words);
		mem.tap(); expect(page.level).toBe(0); mem.tap(); expect([v, Math.round(engine.rate * 86400)]).toEqual([v, v * way]);
	}));
	expect(new Set(seen).size).toBe(SPEEDS.length * 2); expect(seen).toEqual(expect.arrayContaining(['每秒走 6 分钟', '每秒倒走约 17 分钟']));
	// 应用给面板的那一份里带着真的快慢
	page.setSpeed(3); expect(buildXrPanelState({ module: 'planetarium', surface: { play: skySurface(b).play } }).speed).toBe(360);
});

test('替人停住的播放:系统菜单与平面盘各停各的,都放开才接着;中间人自己按过播放,就不再替他接', ()=>{
	let v = 3600; const rig = { app: { getState: ()=>({ play: playItems(v), speed: v }), act: (id)=>{ v = Number(id.split(':')[1]); } }, refresh(){}, sound(){} }, mem = createPlayMemory(rig), look = ()=>mem.look(playItems(v), v);
	mem.away('flat'); expect(v).toBe(0); mem.away(); mem.back(); expect(v).toBe(0); mem.back('flat'); expect(v).toBe(3600);
	mem.away(); expect(v).toBe(0); mem.back(); expect(v).toBe(3600);
	mem.away('flat'); v = 600; look(); v = 0; look(); mem.back('flat'); expect(v).toBe(0);
	v = 1; mem.away('flat'); expect(v).toBe(1); mem.back('flat'); expect(v).toBe(1);
});

test('给了分组:面板按组出行(不再一整排平铺);星等 / 预设 / 开关点了交给模块', ()=>{
	const log = [];
	const surface = {
		toggles: {
			list: ()=>[{ id: 'toggle:stars', label: '恒星', on: true }],
			groups: ()=>[{ page: 'show', label: '天体', items: [{ id: 'toggle:stars', label: '恒星', on: true }] }, { page: 'marks', label: '刻度', items: [{ id: 'toggle:coordLabels', label: '坐标数字', on: false }] }],
			toggle: (k)=>log.push(['toggle', k]),
		},
		mag: { options: ()=>[{ id: 'mag:4', label: '4 等', active: true }, { id: 'mag:6', label: '6 等' }], set: (v)=>log.push(['mag', v]) },
		presets: { options: ()=>[{ id: 'preset:plain', label: '只看星' }], apply: (k)=>log.push(['preset', k]) },
	};
	const st = buildXrPanelState({ profile: null, profiles: [], module: 'planetarium', surface });
	expect(st.toggles).toEqual([]);
	expect(st.toggleGroups.map((g)=>g.label)).toEqual(['天体', '刻度']);
	const show = layoutPanel({ ...st, tab: 'show' });
	expect(show.tabs).toEqual(['home', 'time', 'find', 'events', 'space', 'look', 'more']);
	expect(show.labels.map((l)=>l.text)).toContain('天体');
	expect(layoutPanel({ ...st, tab: 'looks' }).buttons.map((b)=>b.id)).toEqual(expect.arrayContaining(['mag:4', 'mag:6', 'preset:plain']));      // 预设与星等在「外观」页
	expect(show.buttons.some((b)=>b.id === 'toggle:coordLabels')).toBe(false);   // 在「刻度」页
	expect(layoutPanel({ ...st, tab: 'marks' }).buttons.some((b)=>b.id === 'toggle:coordLabels')).toBe(true);
	const ctx = { surface };
	['toggle:stars', 'mag:6', 'mag:x', 'preset:plain'].forEach((id)=>expect(runXrAction(id, ctx)).toBe(true));
	expect(log).toEqual([['toggle', 'stars'], ['mag', 6], ['preset', 'plain']]);
	// 模块没给星等 / 预设:点了也不出错
	expect(runXrAction('mag:3', { surface: {} })).toBe(true);
	expect(runXrAction('preset:astro', { surface: {} })).toBe(true);
});

test('没给分组的模块(3D 星盘 / 主限法):照旧一整排开关', ()=>{
	const surface = { toggles: { list: ()=>[{ id: 'toggle:a', label: 'A', on: true }], toggle(){} } };
	const st = buildXrPanelState({ profile: null, profiles: [], module: 'chart3d', surface });
	expect(st.toggleGroups).toBeNull();
	expect(st.toggles.map((t)=>t.id)).toEqual(['toggle:a']);
	const lay = layoutPanel({ ...st, tab: 'show' });
	expect(lay.tabs).toEqual(['home', 'time', 'find', 'read', 'chart', 'look', 'more']);
	expect(lay.buttons.some((b)=>b.id === 'toggle:a')).toBe(true);
});
