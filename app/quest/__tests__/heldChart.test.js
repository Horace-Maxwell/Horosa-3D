// 3D 星盘里摘下来的行星:光从哪边来 —— 照太阳画在它的哪一边;交点、福点不变成石头
import * as THREE from 'three';
import { loadCatalog } from './helpers/skyWorld';
import { paperPens } from './helpers/ballWorld';
import { chartWorld } from './helpers/chartWorld';
import { bodyColor } from '../../components/astro3d/skyball/palette';
import { rgb } from '../xr/skyball/frames';
import { setLang } from '../questI18n';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);
	return Object.assign({}, m.exports, jest.requireActual('./helpers/fatLines').fatLines(m.exports));
});
jest.mock('../../services/planetarium', ()=>({ fetchPlanetariumState: jest.fn(()=>new Promise(()=>{})), fetchPlanetariumEphemeris: jest.fn(()=>new Promise(()=>{})) }));

let catalog, pens;
beforeAll(async ()=>{ catalog = await loadCatalog(); });
beforeEach(()=>{ localStorage.clear(); setLang('zh'); pens = paperPens(); });
afterEach(()=>{ pens.mockRestore(); });
const of = (id)=>({ key: `b:${id}`, ref: `b:${id}` });
const PLANETS = ['Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'];
// 把人看出去的画面摆平:太阳在这颗星右边 = 正;两样离得太近或就在头顶 = 说不准
const across = (ins, head, id)=>{
	const v = (x)=>{ const p = ins.position(of(x)); return new THREE.Vector3(p.x - head.x, p.y - head.y, p.z - head.z).normalize(); }, a = v(id), right = new THREE.Vector3().crossVectors(a, new THREE.Vector3(0, 1, 0));
	return right.length() < 0.15 ? 0 : v('Sun').dot(right.normalize());
};

test('站在球心、从外面看:太阳画在右边的从右边照,画在左边的从左边照;说不准的从左边', ()=>{
	const seen = new Set();
	[true, false].forEach((inside)=>{
		const w = chartWorld(catalog, { inside }), ins = w.target.inspect();
		PLANETS.filter((id)=>ins.position(of(id))).forEach((id)=>{
			const x = across(ins, w.ctx.head, id);
			if(Math.abs(Math.abs(x) - 0.02) < 0.01){ return; }
			const want = x > 0.02 ? 1 : -1;
			expect([inside, id, ins.figure(of(id)).object.userData.side]).toEqual([inside, id, want]);
			seen.add(want);
		});
		w.close();
	});
	expect(seen.size).toBe(2);
});
test('换了中心:太阳在正中(或在盘上),照它画着的那一边打光;地球是地球', ()=>{
	const ring = ['Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn'], seen = new Set();
	[['helio', ring], ['mars', ['Sun', ...ring.filter((x)=>x !== 'Mars')]]].forEach(([center, ids])=>{
		const w = chartWorld(catalog), ins = w.target.inspect();
		w.e.setCenterMode(center, { center, bodies: ids.map((id, i)=>({ id, lon: i * 57, lat: 0.5, dist: 0.4 + i * 3, speed: 1 })), orbits: {}, aspects: [] });
		w.main.state.centerMode = center; w.step(3);
		expect(w.e.around.bodies).toHaveLength(ids.length);
		const m = w.arm.matrixWorld.elements, h = w.ctx.head, sun = center === 'helio' ? { x: m[12], y: m[13], z: m[14] } : ins.position(of('Sun'));
		ids.filter((id)=>id !== 'Sun').forEach((id)=>{
			const p = ins.position(of(id)), x = new THREE.Vector3().crossVectors(new THREE.Vector3(p.x - h.x, p.y - h.y, p.z - h.z), new THREE.Vector3(0, 1, 0)).normalize().dot(new THREE.Vector3(sun.x - h.x, sun.y - h.y, sun.z - h.z).normalize());
			if(Math.abs(Math.abs(x) - 0.02) < 0.01){ return; }
			const f = ins.figure(of(id));
			expect([center, id, f.object.userData.side]).toEqual([center, id, x > 0.02 ? 1 : -1]);
			seen.add(`${center}${f.object.userData.side}`);
		});
		w.close();
	});
	expect([...seen].sort()).toEqual(['helio-1', 'helio1', 'mars-1', 'mars1']);
});
test('交点、福点、暗月、紫气是一粒带颜色的光,不是石头', ()=>{
	const w = chartWorld(catalog, { inside: true }), ins = w.target.inspect();
	['North Node', 'South Node', 'Pars Fortuna', 'Dark Moon', 'Purple Clouds', 'Chiron'].forEach((id)=>{ const f = ins.figure(of(id)); expect([id, f.object, Array.isArray(f.color)]).toEqual([id, undefined, true]); });
	expect(ins.figure(of('Mars')).object).toBeInstanceOf(THREE.Object3D);
	// 与球上那颗同一个颜色,三种上色都是
	['own', 'element', 'sign'].forEach((by)=>{
		w.e.set = { ...w.e.set, bodyColor: by };
		['North Node', 'Pars Fortuna', 'Dark Moon', 'Purple Clouds', 'Chiron'].forEach((id)=>{ const x = w.e.now.byId[id]; if(x){ expect([by, id, ins.figure(of(id)).color]).toEqual([by, id, rgb(bodyColor(w.e.pal, x, by))]); } });
	});
	expect(w.e.now.byId['North Node']).toBeTruthy();
	w.close();
});
