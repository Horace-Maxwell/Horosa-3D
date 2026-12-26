// 土星的七颗卫星、五颗彗星在沉浸里:光点一颗不少、图层关得掉、清单与资料卡两种语言都有话、颜色与边缘变暗照主仓
import fs from 'fs';
import path from 'path';
import * as THREE from 'three';
import { SkyStage } from '../xr/sky/SkyStage';
import { createBodyList, LISTED } from '../xr/bodyList';
import { LENS_OPEN, TEXTURED, lensDeg, lensReach } from '../xr/sky/lensReach';
import { FlatSky } from '../xr/sky/flatSky';
import { zoomFor } from '../xr/skyRigGuide';
import { readings } from '../xr/skyPages';
import { nightPhase, phaseName } from '../../components/planetarium/sky/tonight';
import { toneAway } from '../xr/skyball/writing';
import { hasChinese, cardLabel, cardValue, cardKind, bodyLabel } from '../xr/skyWords';
import { MOONS_OF } from '../../components/planetarium/sky/scene';
import { COMETS } from '../../components/planetarium/sky/comets';
import { objectInfo } from '../../components/planetarium/sky/info';
import { BODY_NAMES } from '../../components/planetarium/sky/text';
import { loadCatalog, skyWorld } from './helpers/skyWorld';
import { SkyLabels, StrokeRecorder, COMET_INK } from '../xr/sky/SkyLabels';
import { planetariumInspect } from '../xr/planetariumInspect';
import { createTargets } from '../xr/skyTargets';
import { skyGuide } from '../xr/skyGuide';
import { createHeld } from '../xr/skyHeld';
import { unit } from '../../components/planetarium/sky/vec';
import { rayAt, rayTo } from './helpers/skyWorld';
import { setLang } from '../questI18n';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);
	return m.exports;
});
const src = (f)=>fs.readFileSync(path.join(process.cwd(), 'src', f), 'utf8');
let catalog, w;
beforeAll(async ()=>{ catalog = await loadCatalog(); w = skyWorld(THREE, catalog); });
afterEach(()=>setLang('zh'));

// 只走「哪些天体、画成光点还是圆面」这一段,不碰显卡
function dots(layers = {}, { picked = '', wide = 90 } = {}){
	const scene = w.engine.scene, view = { fov: wide, pxPerRad: 1400, toScreen: ()=>[10, 10], radiusPx: (h, r)=>r * 1400 }, discs = [];
	const me = Object.assign(Object.create(SkyStage.prototype), { scene, bodies: {}, limit: 20, airOn: false, opts: { layers: { ...w.engine.layers, ...layers }, big: true, picked }, pointMat: { uniforms: { u_limit: { value: 0 } } } });
	let got = null;
	me.setPoints = (l)=>{ got = l; }; me.glow = ()=>{}; me.body = (b)=>discs.push(b.id);
	me.aimBodies(view);
	const idOf = (p)=>Object.keys(scene.bodies).find((id)=>scene.bodies[id].dir === p.dir);
	return { ids: got.map(idOf), list: got, discs };
}

test('全开时行星、小行星、两颗行星的卫星、彗星都有光点;装得下,近处的行星没有被挤掉', ()=>{
	const { ids, list } = dots({ minorPlanets: true, comets: true });
	const shown = Object.values(w.engine.scene.bodies).filter((b)=>!b.point && !b.hidden && b.id !== 'Sun' && b.id !== 'Moon').map((b)=>b.id);
	expect([...ids].sort()).toEqual([...shown].sort());
	expect(ids.length).toBeGreaterThan(20);
	const me = { points: { geometry: new THREE.BufferGeometry(), visible: false }, axes: null };
	SkyStage.prototype.setPoints.call(me, list);
	const at = me.points.geometry.attributes, first = at.a_pos;
	expect(me.points.geometry.drawRange.count).toBe(list.length);
	list.forEach((p, i)=>{ expect(at.a_pos.getX(i)).toBeCloseTo(p.dir[0], 6); expect(at.a_mag.getX(i)).toBeCloseTo(p.mag, 4); });
	SkyStage.prototype.setPoints.call(me, list);
	expect(me.points.geometry.attributes.a_pos === first).toBe(true);      // 下一帧接着用同一块,不重开
});

test('彗星那一层关掉就不画;选中的那颗照画', ()=>{
	expect(dots({ comets: false }).ids.filter((id)=>COMETS.includes(id))).toEqual([]);
	expect(dots({ comets: true }).ids.filter((id)=>COMETS.includes(id)).length).toBe(COMETS.filter((id)=>w.engine.scene.bodies[id]).length);
	expect(dots({ comets: false }, { picked: '1P' }).ids.filter((id)=>COMETS.includes(id))).toEqual(['1P']);
});

test('放大镜:土卫六推到圆面盖满,没有表面图的推到六分之一,彗星仍是三十倍', ()=>{
	const scn = w.engine.scene, of = (id)=>lensReach({ kind: 'body', id }, scn);
	expect(TEXTURED.Titan).toBe('titan');
	MOONS_OF.Saturn.forEach((id)=>{ expect(of(id)).toBeGreaterThan(1000); });
	const same = (id)=>of(id) * scn.bodies[id].radius;
	expect(same('Titan') / same('Rhea')).toBeCloseTo(6, 1);
	COMETS.forEach((id)=>expect(of(id)).toBe(LENS_OPEN));
});

test.each(['zh', 'en'])('清单、名字、资料卡(%s):都有话,英文里没有中文', (lang)=>{
	const list = createBodyList(w.sky);
	setLang(lang);
	[...MOONS_OF.Saturn, ...COMETS].forEach((id)=>{
		expect(LISTED).toContain(id);
		const c = list(id), all = [bodyLabel(id), c.label, c.sub];
		if(w.engine.scene.bodies[id]){ expect(c.sub).not.toBe(''); }
		if(lang === 'zh'){ expect(bodyLabel(id)).toBe(BODY_NAMES[id]); }
		const info = w.engine.scene.bodies[id] ? objectInfo({ kind: 'body', id }, w.engine.scene, catalog, lang, { cusps: null, starts: [] }, ()=>'2030-01-02') : null;
		if(info){ all.push(cardKind(info.type)); info.groups.forEach((g)=>{ all.push(cardLabel(g.title)); g.rows.forEach(([k, v])=>all.push(cardLabel(k), cardValue(v))); }); }
		if(lang === 'en'){ expect(all.filter(hasChinese)).toEqual([]); }
	});
});

test('颜色、边缘变暗与主仓同值', ()=>{
	const mine = src('quest/xr/sky/SkyStage.js'), host = src('components/planetarium/sky/SkyRenderer.js');
	['POINT_COLOR', 'LIMB'].forEach((k)=>{ const re = new RegExp(`const ${k} = (\\{[^}]+\\})`); expect(re.exec(mine)[1]).toBe(re.exec(host)[1]); });
});

test('引擎与标注层向画面要的每一样,平面那层与沉浸那层都给得出', ()=>{
	const code = ['sky/SkyEngine.js', 'sky/overlay.js', 'PlanetariumPage.js'].map((f)=>src(`components/planetarium/${f}`)).join('\n');
	const asked = [...new Set([...code.matchAll(/\brenderer\.(\w+)/g)].map((m)=>m[1]))], host = src('components/planetarium/sky/SkyRenderer.js');
	expect(asked).toEqual(expect.arrayContaining(['draw', 'limit', 'fetchMaps', 'unfinished']));
	const flat = new FlatSky({}, {}, null);
	asked.forEach((k)=>{ expect(host).toContain(k); expect([k, k in flat]).toEqual([k, true]); });
	// 沉浸里引擎的 paint / flyTo 都换掉了,一帧送几段星是它自己的事
	const stage = src('quest/xr/sky/SkyStage.js');
	asked.filter((k)=>!['unfinished', 'restore'].includes(k)).forEach((k)=>expect([k, k in SkyStage.prototype || stage.includes(`this.${k}`)]).toEqual([k, true]));
	// 真的那一层还没建、睡着时不出错;建好了照转
	expect(()=>flat.fetchMaps('Jupiter')).not.toThrow(); expect(flat.unfinished).toBe(false);
	flat.real = { fetchMaps: jest.fn(), unfinished: true };
	flat.fetchMaps('Jupiter'); expect(flat.real.fetchMaps).toHaveBeenCalledWith('Jupiter'); expect(flat.unfinished).toBe(true);
	flat.asleep = true; expect(flat.unfinished).toBe(false);
});

test('小行星那一层关着,选中的那颗照画:放大看不会落在一片空天上', ()=>{
	expect(dots({ minorPlanets: false }).ids).not.toContain('Ceres');
	expect(dots({ minorPlanets: false }, { picked: 'Ceres' }).ids).toContain('Ceres');
});

test('放大看:转到行星背后的卫星看它的行星;彗星给十二度', ()=>{
	const scn = w.engine.scene, hidden = { bodies: { ...scn.bodies, Rhea: { ...scn.bodies.Rhea, hidden: true } } };
	expect(zoomFor({ kind: 'body', id: 'Rhea' }, hidden, 1)).toBeCloseTo(zoomFor({ kind: 'body', id: 'Saturn' }, scn, 1), 6);
	expect(zoomFor({ kind: 'body', id: 'Rhea' }, { bodies: { ...scn.bodies, Rhea: { ...scn.bodies.Rhea, hidden: false } } }, 1)).toBeGreaterThan(1000);
	expect(zoomFor({ kind: 'body', id: '1P' }, scn, 1)).toBeCloseTo(lensDeg(1) / 12, 6);
});

test('月相按这一夜的半夜叫名字,与桌面版页头同一个;傍晚还没满、半夜已经过了的那天看得出来', ()=>{
	const day = skyWorld(THREE, catalog, { at: '2026-12-24 15:00:00' }), s = day.engine.scene, noon = Math.floor(s.jd + 8 / 24) - 8 / 24;
	const night = nightPhase((jd)=>day.engine.store.at(jd), s.observer, noon).name, row = readings(day.sky).find(([k])=>k === '月相');
	expect(night).not.toBe(phaseName(s.moonAge));
	expect(row[1]).toBe(night);
	// 上午看的是昨夜那一夜
	const morning = skyWorld(THREE, catalog, { at: '2026-12-22 08:00:00' }), m = morning.engine.scene;
	expect(readings(morning.sky).find(([k])=>k === '月相')[1]).toBe(nightPhase((jd)=>morning.engine.store.at(jd), m.observer, Math.floor(m.jd + 8 / 24) - 8 / 24).name);
});

test('换中心看:颜色跟「星体颜色」那一项走', ()=>{
	const pal = { dark: true, sun: '#111111', moon: '#222222', chart: require('../../constants/AstroConst') && {} };
	expect(toneAway(pal, 'Sun', 'own')).toBe('#111111');
	const host = src('components/astro3d/skyball/center.js'), mine = src('quest/xr/skyball/writing.js'), body = /=>\((id === 'Earth' .*)\);/;
	expect(body.exec(mine.slice(mine.indexOf('toneAway = ')))[1]).toBe(body.exec(host.slice(host.indexOf('toneOf = ')))[1]);
});

// 把一颗彗星从这一刻的天上拿掉 = 拨到了它没有轨道数据的年代
const without = (id, o)=>{ const x = skyWorld(THREE, catalog, o); delete x.engine.scene.bodies[id]; return x; };

test.each(['zh', 'en'])('没有轨道数据的彗星(%s):名字在,说得出为什么没有它;找过的单子里也有名字', (lang)=>{
	setLang(lang);
	const x = without('88P'), g = skyGuide(x.sky, { asterisms: require('../../data/chineseAsterisms.json') }), name = bodyLabel('88P');
	expect(createTargets(x.sky).name('body:88P')).toBe(name);
	expect(createTargets(x.sky).name('star:1')).toBe(createTargets(w.sky).name('star:1'));
	g.find.setCat('bodies');
	g.find.go('body:88P');
	const note = g.find.note();
	expect(note.startsWith(name)).toBe(true);
	expect(note).toMatch(lang === 'zh' ? /没有它的轨道数据/ : /no orbit data for this date/);
	g.dispose && g.dispose();
});

test('选中的彗星暗得平常点不到:射线对着它就认它;旁边更近的是别的就认别的;躲在行星边上的卫星不抢', ()=>{
	const kept = w.engine.renderer;
	w.engine.renderer = w.sky.stage;      // 桌面版的拾取按画面层的星等上限挑
	const ins = planetariumInspect(w.sky), T = createTargets(w.sky), dark = COMETS.map((id)=>T.target(`body:${id}`)).filter((t)=>t && w.sky.seen(t.target)[2] > 0.1 && w.engine.scene.bodies[t.target.id].mag > 7);
	expect(dark.length).toBeGreaterThan(0);
	dark.forEach((t)=>{
		ins.select(null);
		const before = ins.pick(rayAt(w.sky, t));
		expect(before && before.key).not.toBe(t.key);
		ins.select(t);
		expect(ins.pick(rayAt(w.sky, t)).key).toBe(t.key);
		const at = w.sky.seen(t.target), side = unit([at[1], -at[0], 0]), off = unit(at.map((v, i)=>v + 0.05 * side[i])), away = ins.pick(rayTo(w.sky, off));
		expect(away && away.key).not.toBe(t.key);      // 偏开近三度:不是它
	});
	const sat = T.target('body:Saturn'), titan = T.target('body:Titan');
	if(w.sky.seen(sat.target)[2] > 0.05){ ins.select(titan); expect(ins.pick(rayAt(w.sky, sat)).key).toBe(sat.key); }
	ins.select(null); w.engine.renderer = kept;
});

test('亮的彗星挨着金星:对准它就是它,偏向金星才是金星', ()=>{
	const x = skyWorld(THREE, catalog), { bodies } = x.engine.scene, up = Object.values(bodies).find((b)=>['Moon', 'Saturn', 'Jupiter', 'Mars', 'Venus'].includes(b.id) && b.seen[2] > 0.3), D = Math.PI / 180;
	expect(up).toBeTruthy();
	// 摆一颗三等的哈雷在它旁边两度
	const side = unit([up.seen[1], -up.seen[0], 0]), put = (deg)=>unit(up.seen.map((v, i)=>v * Math.cos(deg * D) + side[i] * Math.sin(deg * D)));
	bodies['1P'] = { ...bodies['1P'], comet: true, hidden: false, mag: 3, seen: put(2), dir: up.dir };
	const ins = planetariumInspect(x.sky);
	expect(ins.pick(rayTo(x.sky, put(2))).key).toBe('b:1P');
	expect(ins.pick(rayTo(x.sky, put(0.9))).key).toBe(`b:${up.id}`);
	expect(ins.pick(rayTo(x.sky, up.seen)).key).toBe(`b:${up.id}`);
});

test('放大镜:卫星转到行星背后,最多推到那颗行星盖满镜面', ()=>{
	const scn = w.engine.scene, moon = (hidden)=>({ bodies: { ...scn.bodies, Mimas: { ...scn.bodies.Mimas, hidden } } });
	expect(lensReach({ kind: 'body', id: 'Mimas' }, moon(true))).toBeCloseTo(lensReach({ kind: 'body', id: 'Saturn' }, scn), 6);
	expect(lensReach({ kind: 'body', id: 'Mimas' }, moon(false))).toBeGreaterThan(5 * lensReach({ kind: 'body', id: 'Saturn' }, scn));
});

test('土星的小卫星拿在手上是照了光的球,不去取图', ()=>{
	const load = jest.fn(()=>new Promise(()=>{})), held = createHeld({ load });
	MOONS_OF.Saturn.filter((id)=>id !== 'Titan').forEach((id)=>{ const f = held.of({ kind: 'body', id }); expect([id, !!(f && f.object)]).toEqual([id, true]); });
	expect(load.mock.calls.flat().filter((u)=>/mimas|enceladus|tethys|dione|rhea|iapetus/i.test(`${u}`))).toEqual([]);
});

test('快放时不描彗星的记号,停下来再描;别的线照描', ()=>{
	expect(src('components/planetarium/sky/overlay.js')).toMatch(new RegExp(`function cometSign[\\s\\S]{0,60}${COMET_INK.replace(/[().]/g, '\\$&')}`));
	const pen = new StrokeRecorder(), view = { fromScreen: (x, y)=>unit([x, y, 100]) }, line = (ink)=>{ pen.begin(view, (h)=>h); pen.strokeStyle = ink; pen.beginPath(); pen.moveTo(0, 0); pen.lineTo(5, 5); pen.stroke(); return pen.list.count; };
	expect(line(COMET_INK)).toBeGreaterThan(0);
	pen.skip = COMET_INK;
	expect(line(COMET_INK)).toBe(0); expect(line('rgba(1,2,3,1)')).toBeGreaterThan(0);
	const state = (held, real)=>w.sky.nameState.call(Object.assign(Object.create(w.sky), { pace: { held, real }, openLayers: ()=>w.engine.layers })).swift;
	expect([state(true, 30), state(true, -30), state(true, 1), state(false, 30)]).toEqual([true, true, false, false]);
	expect(typeof SkyLabels.prototype.collect).toBe('function');
});
