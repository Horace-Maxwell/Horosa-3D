// 「简洁」画法在头显里改显示设置:只动变了的那几样,画出来却要与桌面版整场重建的一样 —— 拿真的 Astro3D 搭两台对着比。
// 恒星合成一次画、拖着杆只改几个数;字图一帧画几块;退出后平面那边原样。
import * as THREE from 'three';
import * as AstroConst from '../../constants/AstroConst';
import { ChartOptKey, STYLE_PLAIN, defaultChartOpt } from '../../components/astro3d/astro3dMain/sceneConst';
import { plainTarget } from '../xr/skyball/plainLook';
import { nameBox } from '../xr/skyball/plainStars';
import { sameSky } from '../xr/skyball/plainLight';
import { createLegibility } from '../xr/legible3';
import { heldFigures } from '../xr/three/heldFigures';
import { CHARTS, picture, plainEngine, setup, withOrbs, writtenPens } from './helpers/plainWorld';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);
	return Object.assign({}, m.exports, jest.requireActual('./helpers/fatLines').fatLines(m.exports));      // 粗线那几个模块在测试里与 three 指着同一个空壳:一处给齐
});
let pens, open;
beforeEach(()=>{ localStorage.clear(); pens = writtenPens(); open = []; });
afterEach(()=>{ open.forEach((x)=>x()); pens.mockRestore(); });

const ALL = AstroConst.LIST_POINTS, BASE = AstroConst.DEFAULT_OBJECTS, OPTS = AstroConst.CHART_DEFAULTOPTS;
/** 沉浸着的一台:shell = 装着它的壳(与 chartTarget 的 mountPlain 同) */
function world(o = {}){
	const a = plainEngine(THREE, o), t = plainTarget(a, ()=>true, ()=>{}), resume = t.suspend(), shell = new THREE.Group();
	shell.scale.setScalar(1 / a.radius); shell.add(a.scene);
	let out = false;
	const close = ()=>{ if(!out){ out = true; shell.remove(a.scene); resume(); } };
	open.push(close);
	return { a, t, shell, close, light: t.light };
}
const flip = (list, key)=>(list.includes(key) ? list.filter((x)=>x !== key) : list.concat([key]));
const saved = ()=>JSON.parse(localStorage.getItem(ChartOptKey));
const settle = async ()=>{ for(let i = 0; i < 8; i += 1){ await new Promise((r)=>setTimeout(r, 0)); } };      // eslint-disable-line no-await-in-loop
/** 改过的这一台,与照新设置从头搭的一台一样 */
const alike = async (w, fresh)=>{ const b = world(fresh); await settle(); expect(picture(w.a)).toEqual(picture(b.a)); b.close(); };

describe('改哪些要画:与整场重建的一样,但没有整场重建', ()=>{
	const cases = [
		['加三王星', { planets: BASE.concat(['Uranus', 'Neptune', 'Pluto']) }], ['去掉火星与北交', { planets: BASE.filter((x)=>x !== 'Mars' && x !== 'North Node') }], ['全选', { planets: ALL }], ['一颗也不画', { planets: [] }],
		['关相位线', { display: flip(OPTS, AstroConst.CHART_ASP_LINES) }], ['关四角连线', { display: flip(OPTS, AstroConst.CHART_ANGLELINE) }], ['本色', { display: flip(OPTS, AstroConst.CHART_PLANETCOLORWITHSIGN) }], ['只画符号', { display: flip(OPTS, AstroConst.CHART_GLYPH_ONLY) }],
		['三王星互相成相', { planets: ALL, display: flip(OPTS, AstroConst.CHART_THREEPLANETASP) }],
	];
	cases.forEach(([name, want])=>['north', 'south'].forEach((place)=>test(`${name} · ${place}`, async ()=>{
		const w = world({ chart: CHARTS[place] }), { group } = w.a, full = jest.spyOn(w.a, 'rebuildSceneGraph');
		w.a.setParams(setup({ chart: CHARTS[place], ...want }));
		expect(w.a.group).toBe(group); expect(full).not.toHaveBeenCalled();
		await alike(w, { chart: CHARTS[place], ...want });
		// 再改回去,也与原来的一样
		w.a.setParams(setup({ chart: CHARTS[place] }));
		expect(w.a.group).toBe(group);
		await alike(w, { chart: CHARTS[place] });
	})));
	test('对着比的那份抄本真看得出差别:星体、名牌上的字、连线、恒星、轴都抄到了', ()=>{
		const p = picture(world().a);
		expect(p.planets.length).toBe(BASE.filter((x)=>!['Asc', 'Desc', 'MC', 'IC'].includes(x)).length); expect(JSON.stringify(p.planets)).toMatch(/@#/); expect(p.aspects.length).toBeGreaterThan(8);
		expect(p.stars.map((x)=>x.length - 1)).toEqual([63, 7, 7, 28, 28]); [p.axes, p.wheel, p.houses, p.earth, p.near].forEach((x)=>expect(x.length).toBeGreaterThan(0));
	});
	test('连着改几样、每样都没画完:最后仍与从头搭的一样', async ()=>{
		const w = world();
		w.t.step();      // 会话开始每帧来叫
		const now = jest.spyOn(performance, 'now'); let t = 0; now.mockImplementation(()=>{ t += 50; return t; });      // 每件都算超时:一帧只做一件
		try{
			w.a.setParams(setup({ planets: ALL }));
			expect(w.light.info().waiting).toBeGreaterThan(10);
			w.t.step(); w.t.step();
			w.a.setParams(setup({ planets: ALL, display: flip(OPTS, AstroConst.CHART_GLYPH_ONLY) }));
			for(let i = 0; i < 5; i += 1){ w.t.step(); }
			w.a.setParams(setup({ planets: ALL.filter((x)=>x !== 'Venus'), display: flip(OPTS, AstroConst.CHART_GLYPH_ONLY) }));
			let n = 0; while(w.light.info().waiting && n < 400){ const was = w.light.info().waiting; w.t.step(); expect(was - w.light.info().waiting).toBe(1); n += 1; }
			expect(n).toBeGreaterThan(10); expect(n).toBeLessThan(400);
		}finally{ now.mockRestore(); }
		await alike(w, { planets: ALL.filter((x)=>x !== 'Venus'), display: flip(OPTS, AstroConst.CHART_GLYPH_ONLY) });
	});
	test('撤掉的星、连线、名牌都释放了,不越积越多', ()=>{
		const w = world(), count = ()=>{ let n = 0; w.a.scene.traverse(()=>{ n += 1; }); return n; }, start = count();
		const gone = jest.fn(), mars = w.a.planetMap.get('Mars'), tag = mars.userData.tag.badge.material;
		tag.addEventListener('dispose', gone); tag.map.addEventListener('dispose', gone);
		for(let i = 0; i < 6; i += 1){ w.a.setParams(setup({ planets: i % 2 ? BASE : BASE.filter((x)=>x !== 'Mars') })); }
		expect(gone).toHaveBeenCalledTimes(2); expect(count()).toBe(start);
	});
	test('正突出着的那颗撤掉:别的相位线不再压暗;突出着别的,新添的线照样压暗', ()=>{
		const w = world(), dim = ()=>w.a.aspectGroup.children.map((g)=>g.children[0].material).filter((m)=>m.opacity < m.userData.base * 0.5).length;
		w.a.focusId = 'Mars'; w.a.applyFocus(); expect(dim()).toBeGreaterThan(3);
		w.a.setParams(setup({ planets: BASE.filter((x)=>x !== 'Mars') }));
		expect(w.a.focusId).toBe(null); expect(dim()).toBe(0);
		w.a.focusId = 'Sun'; w.a.applyFocus(); const was = dim();
		w.a.setParams(setup({ planets: BASE.concat(['Uranus', 'Neptune']) }));
		expect(dim()).toBeGreaterThan(was);
	});
	test('撤掉的星指不中了,名单里点它照样有卡片、写明盘上没有画;还画着的照旧', ()=>{
		const w = world(), ad = w.t.inspect(), of = (id)=>{ const g = w.a.planetMap.get(id); g.updateWorldMatrix(true, false); return ad.pick({ origin: { x: 0, y: 0, z: 0 }, direction: g.getWorldPosition(new THREE.Vector3()).normalize() }, 1); }, mars = of('Mars');
		expect(mars).toEqual({ key: 'p:Mars', id: 'Mars' });
		w.a.setParams(setup({ planets: BASE.filter((x)=>x !== 'Mars') }));
		expect(ad.position(mars)).toBe(null); expect(ad.position(of('Venus'))).toBeTruthy(); expect(ad.detail(mars).subtitle).toMatch(/盘上没有画它|not drawn on the chart/);
	});

});

describe('容许度换了、时刻没换:只补撤相位线', ()=>{
	test('认得出是不是同一片天', ()=>{
		expect(sameSky(CHARTS.north, withOrbs('half'))).toBe(true); expect(sameSky(CHARTS.north, withOrbs('big'))).toBe(true);
		expect(sameSky(CHARTS.north, CHARTS.south)).toBe(false); expect(sameSky(CHARTS.north, null)).toBe(false);
		expect(sameSky(CHARTS.north, { ...CHARTS.north, params: { ...CHARTS.north.params, hsys: 3 } })).toBe(false);
	});
	['half', 'big'].forEach((which)=>test(`${which}:与从头搭的一样,星体不重建,信息换成新盘的`, async ()=>{
		const w = world(), { group } = w.a, sun = w.a.planetMap.get('Sun'), next = withOrbs(which), was = w.a.aspectGroup.children.length;
		w.a.setParams(setup({ chart: next }));
		expect(w.a.group).toBe(group); expect(w.a.planetMap.get('Sun')).toBe(sun); expect(w.a.chartObj).toBe(next);
		expect(sun.planet).toBe(next.chart.objects.find((x)=>x.id === 'Sun'));
		expect(which === 'half' ? was - w.a.aspectGroup.children.length : w.a.aspectGroup.children.length - was).toBeGreaterThan(0);
		await alike(w, { chart: next });
	}));
	test('换了地方或时刻、换了配色:交给桌面版整场重建,恒星重新合过,积着的活作废', async ()=>{
		const w = world(), { group } = w.a, mesh = w.light.stars.mesh;
		w.a.setParams(setup({ chart: CHARTS.south }));
		expect(w.a.group).not.toBe(group); expect(w.light.stars.mesh).not.toBe(mesh); expect(w.light.stars.mesh.parent).toBe(w.a.group);
		await alike(w, { chart: CHARTS.south });
	});
	test('没变就什么都不做', ()=>{
		const w = world(), kids = w.a.aspectGroup.children.slice(), mark = w.light.mark;
		w.a.setParams(setup()); w.a.setParams({ ...setup(), chartDisp: undefined, planetDisp: undefined });
		expect(w.a.aspectGroup.children).toEqual(kids); expect(w.light.mark).toBe(mark);
	});
});

describe('显示设置:逐项与从头搭的一样', ()=>{
	const cases = [['黄道盘', false], ['经纬网', true], ['宫位线', false], ['地平圈', true], ['赤道圈', false], ['子午圈', true], ['卯酉圈', true], ['天顶朝上', true], ['星名', true], ['地球自转轴', true], ['隐藏地球', false], ['隐藏地球附近星体', false],
		['星盘背景', '#123456'], ['天球线条颜色', '#ff8800'], ['文本颜色', '#88ff00'], ['环境光颜色', '#7cc4f0'], ['环境光强度', 0.12], ['恒星距离行星圈', 300], ['恒星半径', 4], ['使用虚拟28宿', true], ['隐藏28宿距星', true], ['隐藏北极和北斗', true], ['隐藏其它恒星', false], ['显示斗柄连线', true]];
	cases.forEach(([key, val])=>test(`${key} → ${val}`, async ()=>{
		const w = world(), { group } = w.a;
		w.a.applyOption(key, val);
		expect(w.a.group).toBe(group); expect(saved()[key]).toBe(val);
		await alike(w, { opt: { [key]: val } });
	}));
	test('先开经纬网再换线条颜色:网、宫位、黄道圈都换', async ()=>{
		const w = world({ opt: { '经纬网': true } });
		w.a.applyOption('天球线条颜色', '#ff8800');
		await alike(w, { opt: { '经纬网': true, '天球线条颜色': '#ff8800' } });
	});
	test('全部恢复默认:只重做改过的,与从头搭的缺省一样;画法不变;存着的也回到缺省', async ()=>{
		const changed = Object.fromEntries(cases), w = world({ opt: changed }), { group } = w.a;
		w.a.resetOptions();
		expect(w.a.group).toBe(group); expect(saved()).toEqual(defaultChartOpt(STYLE_PLAIN)); expect(w.a.camera.fov).toBe(45);
		await alike(w, {});
	});
	test('镜头的几项照旧交给桌面版', ()=>{
		const w = world();
		w.a.applyOption('摄像机视野', 60);
		expect(w.a.camera.fov).toBe(60); expect(saved()['摄像机视野']).toBe(60);
	});
	test('认不得的选项(换画法)照桌面版整场重建', ()=>{
		const w = world(), { group } = w.a;
		w.a.applyOption('样式', 'armillary');
		expect(w.a.group).not.toBe(group);
	});
});

describe('恒星合成一次画', ()=>{
	const dots = (a)=>[].concat(...a.starGroups().map((g)=>g.children.map((x)=>x.children[0])));
	const row = (w, i)=>Array.from(w.light.stars.mesh.geometry.attributes.a_at.data.array.slice(i * 8, i * 8 + 8));
	test('一颗不少;精灵自己不画;方向、大小、颜色抄对;装在整盘那一组里', ()=>{
		const w = world(), s = w.light.stars, list = dots(w.a);
		expect(list.length).toBeGreaterThan(130); expect(s.mesh.geometry.instanceCount).toBe(list.length); expect(s.mesh.parent).toBe(w.a.group);
		list.forEach((d, i)=>{
			expect(d.visible).toBe(false);
			const r = row(w, i), p = d.parent.position;
			expect(Math.hypot(r[0] - p.x / p.length(), r[1] - p.y / p.length(), r[2] - p.z / p.length())).toBeLessThan(1e-5); expect(r[3]).toBeCloseTo(d.scale.x, 4);
		});
		const at = (id)=>list.findIndex((d)=>d.parent.planet.isBeiji && d.parent.planet.id === id), polar = CHARTS.north.chart.beiji[6].id, c = new THREE.Color(w.a.pal.polar);
		expect(new THREE.Color().setRGB(...row(w, at(polar)).slice(4, 7), THREE.SRGBColorSpace).getHexString()).toBe(c.getHexString());
		// 哪几层露着:简洁画法缺省收起其它恒星与摇光起宿那一套
		expect(s.u.u_on.value).toEqual([0, 1, 1, 1, 0]);
		w.a.applyOption('隐藏其它恒星', false); expect(s.u.u_on.value).toEqual([1, 1, 1, 1, 0]);
	});
	test('星名:写出来的两两不相叠;北斗、二十八宿一个不少,挤在一起的只留亮的;收起的层不占位置;天顶朝上、收起再放出来都跟从头搭的一样;退出后平面上全在', async ()=>{
		const on = { '星名': true, '隐藏其它恒星': false }, w = world({ opt: on }), s = w.light.stars, dir = new THREE.Vector3();
		const box = (x)=>nameBox(x.tag, dir.copy(x.grp.position).transformDirection(w.a.group.matrixWorld), x.grp.position.length()), named = ()=>s.items.filter((x)=>x.tag && x.tag.visible && w.a.starGroups()[x.k].visible);
		const clear = ()=>{ const list = named().map(box); for(let i = 0; i < list.length; i += 1){ for(let j = 0; j < i; j += 1){ const a = list[i], b = list[j], turn = Math.abs(((a.yaw - b.yaw) % 360 + 540) % 360 - 180) * Math.cos((a.alt + b.alt) / 2 * Math.PI / 180); if(turn < a.w + b.w && Math.abs(a.alt - b.alt) < a.h + b.h){ return false; } } } return true; };
		const hidden = s.items.filter((x)=>x.tag && !x.tag.visible && w.a.starGroups()[x.k].visible);
		expect(clear()).toBe(true); expect(hidden.length).toBeGreaterThan(0); expect(named().length).toBeGreaterThan(70); expect(hidden.every((x)=>x.k !== 1)).toBe(true);
		// 行星名牌也占着位置;换了要显示的行星,星名跟着重排
		const free = ()=>{ const list = s.taken(); return list.length > 5 && named().every((x)=>{ const b = box(x); return list.every((t)=>Math.abs(((t.yaw - b.yaw) % 360 + 540) % 360 - 180) * Math.cos((t.alt + b.alt) / 2 * Math.PI / 180) >= t.w + b.w || Math.abs(t.alt - b.alt) >= t.h + b.h); }); };
		expect(free()).toBe(true); w.a.setParams(setup({ planets: ALL })); expect(free()).toBe(true); expect(clear()).toBe(true); w.a.setParams(setup()); expect(free()).toBe(true);
		const of = (id)=>s.items.find((x)=>x.grp.planet.id === id && x.k === 0);
		expect([of('Shaula').tag.visible, of('Lesath').tag.visible]).toEqual([true, false]);
		w.a.applyOption('天顶朝上', true); expect(clear()).toBe(true); await alike(w, { opt: { ...on, '天顶朝上': true } });
		w.a.applyOption('隐藏28宿距星', true); await alike(w, { opt: { ...on, '天顶朝上': true, '隐藏28宿距星': true } });
		// 立着的时候换一盘:整场重建,照立好的朝向排
		const shown = ()=>s.items.filter((x)=>x.tag).map((x)=>x.tag.visible), settled = ()=>{ const was = shown(); s.names(); expect(shown()).toEqual(was); };
		w.a.setParams(setup({ chart: CHARTS.south })); expect(clear()).toBe(true); expect(free()).toBe(true); settled();
		// 四轴的字牌归连线那一组时,也让开
		expect(w.a.axesGroup.children.filter((o)=>o.isSprite).length).toBe(4); expect(s.taken().length).toBe(w.a.planetMap.size + 4);
		// 每帧来问的时候:只撤不添,让出来的地方当场补上;球歪过去、停稳了才重排
		const runs = jest.spyOn(s, 'names'); w.light.step(); w.a.setParams(setup({ chart: CHARTS.south, planets: [] })); expect(w.light.todo.length).toBe(0); expect(runs).toHaveBeenCalled(); expect(s.taken().length).toBe(4); settled();
		runs.mockClear(); w.light.step(); w.light.step(); expect(runs).not.toHaveBeenCalled();
		w.shell.rotation.x = 0.6; w.shell.updateMatrixWorld(true); w.light.step(); expect(runs).not.toHaveBeenCalled(); w.light.step(); expect(runs).toHaveBeenCalledTimes(1); w.light.step(); expect(runs).toHaveBeenCalledTimes(1); expect(clear()).toBe(true);
		w.shell.rotation.y = 1; w.shell.rotation.x = 0; w.shell.updateMatrixWorld(true); w.light.step(); w.light.step(); expect(runs).toHaveBeenCalledTimes(2); w.shell.rotation.y = 2; w.shell.updateMatrixWorld(true); w.light.step(); w.light.step(); expect(runs).toHaveBeenCalledTimes(2);
		const tags = s.items.map((x)=>x.tag); w.close(); expect(tags.every((x)=>!x || x.visible)).toBe(true);
	});
	test('拖着杆只改几个数:不重建、不存、精灵不动;松手才落到精灵上', ()=>{
		const w = world(), s = w.light.stars, d = dots(w.a)[0], was = [d.scale.x, d.parent.position.length()], built = s.mesh, ver = s.mesh.geometry.attributes.a_at.data.version, put = jest.spyOn(Storage.prototype, 'setItem');
		w.a.tryOption('恒星半径', 3); expect(s.u.u_size.value).toBeCloseTo(2, 6);
		w.a.tryOption('恒星半径', 0.5); expect(s.u.u_size.value).toBeCloseTo(1 / 3, 6);
		w.a.tryOption('恒星距离行星圈', 500); expect(s.u.u_radius.value).toBeCloseTo(w.a.radius * 1.4 + 450, 3); expect(s.u.u_size.value).toBe(1);
		w.a.tryOption('环境光强度', 0.15); expect(s.u.u_light.value).toBeCloseTo(0.5, 6);
		w.a.tryOption('环境光强度', 0); expect(s.mesh.visible).toBe(false);
		w.a.tryOption('黄道盘', false); expect(w.a.wheelGroup).toBeTruthy();
		expect(put).not.toHaveBeenCalled(); put.mockRestore();
		expect([d.scale.x, d.parent.position.length()]).toEqual(was); expect(w.a.chartOpt['恒星半径']).toBe(1.5);
		w.a.applyOption('恒星半径', 3);
		expect(s.mesh).toBe(built); expect(s.mesh.geometry.attributes.a_at.data.version).toBe(ver); expect(s.mesh.visible).toBe(true);
		expect(d.scale.x).toBeCloseTo(was[0] * 2, 4);
	});
	test('斗柄连线跟着远近缩放;挪过两回、星名开关重建后仍对得上', ()=>{
		const w = world({ opt: { '显示斗柄连线': true } }), reach = ()=>{ const l = w.a.doubingGroup.children[0]; l.updateWorldMatrix(true, false); const p = l.geometry.attributes.instanceStart.data.array; return new THREE.Vector3(p[0], p[1], p[2]).applyMatrix4(l.matrixWorld).length() * w.a.radius; }, star = ()=>w.a.beidouMap.get('Mizar').position.length();
		expect(reach()).toBeCloseTo(star(), 1);
		[400, 0, 250].forEach((v)=>{ w.a.applyOption('恒星距离行星圈', v); expect(star()).toBeCloseTo(w.a.radius * 1.4 + v - 50, 2); expect(reach()).toBeCloseTo(star(), 1); });
		w.a.applyOption('星名', true); expect(reach()).toBeCloseTo(star(), 1);
		w.a.applyOption('恒星距离行星圈', 50); expect(reach()).toBeCloseTo(star(), 1);
	});
	test('放大小字牌的那一套不碰恒星:改过大小再退出,留下的是新的大小', ()=>{
		const w = world(), d = dots(w.a)[0], was = d.scale.x, leg = createLegibility(w.shell);
		leg.syncSprites(new THREE.Vector3()); expect(d.scale.x).toBe(was); w.a.applyOption('恒星半径', 4.5); leg.syncSprites(new THREE.Vector3()); leg.restore(); w.close();
		expect(d.scale.x).toBeCloseTo(was * 3, 4);
	});
	test('摘到手上的恒星看得见;行星照旧', ()=>{
		const w = world({ opt: { '隐藏其它恒星': false } }), ad = w.t.inspect(), star = w.a.beidouMap.get('Alkaid'), v = ()=>{ star.updateWorldMatrix(true, false); return star.getWorldPosition(new THREE.Vector3()); };
		const t = ad.pick({ origin: { x: 0, y: 0, z: 0 }, direction: v().normalize() }, 1);
		expect(t).toBeTruthy();
		const over = new THREE.Group(), held = heldFigures(over);
		expect(held.show(0, 'x', ()=>ad.figure(t), { x: 0, y: 1, z: 0 })).toBe(true);
		let seen = 0; over.traverse((o)=>{ if(o.isSprite){ seen += o.visible ? 1 : 0; } });
		expect(seen).toBe(1); expect(held.info()[0].size).toBeGreaterThan(0.01); held.dispose();
		const p = w.a.planetMap.get('Jupiter'); p.updateWorldMatrix(true, false);
		const j = ad.pick({ origin: { x: 0, y: 0, z: 0 }, direction: p.getWorldPosition(new THREE.Vector3()).normalize() }, 1);
		expect(ad.figure(j)).toBeTruthy(); expect(w.light.stars.figure(p)).toBe(null);
	});
});

describe('重新清点、退出', ()=>{
	test('「慢慢转」:平面的镜头沉浸期间不跟着转,退出后照这个开关(球自己怎么转见 stylePage.test.js)', ()=>{
		const w = world({ opt: { '摄像机旋转': true } }); expect(w.a.orbits.autoRotate).toBe(false);
		w.a.applyOption('摄像机旋转', false); w.a.applyOption('摄像机旋转', true); expect(w.a.orbits.autoRotate).toBe(false); expect(saved()['摄像机旋转']).toBe(true);
		w.close(); expect(w.a.orbits.autoRotate).toBe(true);
	});
	test('改过东西就换一个空的占位,会话当帧重清点(粗线、站在球心时收起来的轴);不越积越多', ()=>{
		const w = world(), n = w.shell.children.length, marks = new Set();
		[()=>w.a.setParams(setup({ planets: ALL })), ()=>w.a.applyOption('黄道盘', false), ()=>w.a.setParams(setup({ chart: CHARTS.south })), ()=>w.a.resetOptions()].forEach((f)=>{ f(); marks.add(w.light.mark.id); expect(w.light.mark.parent).toBe(w.shell); });
		expect(marks.size).toBe(4); expect(w.shell.children.length).toBe(n + 1);
	});
	test('没画完就退出:一口气补完;精灵、方法都放回,平面照旧能整场重建', async ()=>{
		const w = world(), own = Object.keys(w.a);
		w.t.step();
		w.a.setParams(setup({ planets: ALL })); expect(w.light.info().waiting).toBeGreaterThan(5);
		w.close();
		expect(w.a.planetMap.size).toBe(CHARTS.north.chart.objects.length - 4); expect(w.light.info()).toEqual(expect.objectContaining({ stars: 0, waiting: 0 }));
		w.a.starGroups().forEach((g)=>g.children.forEach((x)=>expect(x.children[0].visible).toBe(true)));
		['setParams', 'applyOption', 'tryOption', 'resetOptions', 'rebuildAll', 'applyStarVisibility', 'placeLabel'].forEach((k)=>expect(Object.prototype.hasOwnProperty.call(w.a, k)).toBe(false));
		expect(own).toContain('setParams');
		let batch = 0; w.a.scene.traverse((o)=>{ if(o.name === 'quest-stars'){ batch += 1; } }); expect(batch).toBe(0);
		const { group } = w.a; w.a.setParams(setup()); expect(w.a.group).not.toBe(group);
	});
	test('平面上正从头顶看着(名牌往圆心收):进头显后重画的名牌也竖在星的上方,引线跟着', ()=>{
		const w = world(); w.a._flat = 1;
		w.a.setParams(setup({ display: flip(OPTS, AstroConst.CHART_GLYPH_ONLY) }));
		w.a.planetMap.forEach((g)=>{ const { badge, stem } = g.userData.tag, p = stem.geometry.getAttribute('position'); expect(badge.position.y).toBeGreaterThan(10); expect(p.getY(1)).toBeCloseTo(badge.position.y * 0.45, 3); });
	});
	test('半成品的引擎(没有这些方法)也接得住', ()=>{
		const a = { scene: new THREE.Scene(), radius: 100, planetMap: new Map(), chartObj: {}, disposed: false }, t = plainTarget(a, ()=>true);
		const back = t.suspend(); expect(()=>{ t.step(); back(); }).not.toThrow();
	});
});
