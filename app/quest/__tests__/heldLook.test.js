// 摘在手上的那一颗:多大、朝哪、光从哪来、先后、留几件、放下时收干净(画出来好不好看另有离屏的图可看)
import * as THREE from 'three';
import { SATURN_RING } from '../../components/planetarium/sky/solar';
import { KEEP, FILL, LOOK, createHeld, lookOf, starSize, starTint } from '../xr/skyHeld';
import { HELD_ORDER, HELD_R, HELD_SIZE, ORB_R, heldFigures } from '../xr/three/heldFigures';
import { createHolding } from '../xr/three/holding';
import { FLY_IN_S, FLY_OUT_S } from '../xr/pluck';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);      // 转换器把 .cjs 当成图片,只能自己读
	return m.exports;
});

const DEG = Math.PI / 180, DT = 1 / 72;
const body = (id)=>({ kind: 'body', id }), star = (bv, mag)=>({ kind: 'star', star: { bv, mag } }), PHOTO = { kind: 'dso', o: { photo: { file: 'm42.webp' } } };
const ALL = [...Object.keys(LOOK), 'Sun', 'Pluto', 'Io', 'Europa', 'Ganymede', 'Callisto', 'Ceres', 'Vesta'];
const never = ()=>new Promise(()=>{});
const tick = ()=>new Promise((ok)=>{ setTimeout(ok, 0); });
const meshes = (o)=>{ const out = []; o.traverse((x)=>{ if(x.isMesh){ out.push(x); } }); return out; };
const image = (w = 4, h = 4, url = '')=>{ const t = new THREE.Texture({ width: w, height: h, close: jest.fn() }); t.gone = 0; t.url = url; t.addEventListener('dispose', ()=>{ t.gone += 1; }); return t; };
const near = (a, b, d)=>expect(Math.abs(a - b)).toBeLessThanOrEqual(d);
const front = (o)=>new THREE.Vector3(0, 0, 1).applyQuaternion(o.quaternion);
const toHead = (head, p)=>new THREE.Vector3(head.x - p.x, head.y - p.y, head.z - p.z).normalize();
const off = (a, b)=>a.angleTo(b) / DEG;
const matOf = (o, name)=>meshes(o).map((m)=>m.material).find((m)=>m.uniforms[name]);

describe('样子', ()=>{
	test('大小照表,不因为歪着、带环就量错;土星的半宽算到环', ()=>{
		const held = createHeld({ load: never }), over = new THREE.Scene(), f = heldFigures(over);
		ALL.forEach((id)=>{
			const h = held.of(body(id)), r = id === 'Sun' ? 0.042 : lookOf(id).r;
			expect([id, h.radius, h.object.userData.radius]).toEqual([id, r, 1]);
			f.show(0, id, ()=>h, { x: 0, y: 1, z: -0.3 }, DT, { x: 0, y: 1.6, z: 0 });
			near(f.info()[0].size, 2 * r, 1e-9);
			near(f.radius(0), id === 'Saturn' ? r * SATURN_RING[1] : r, 1e-9);
			near(f.lift(0), id === 'Saturn' ? 0.055 : r + 0.015, 1e-9);
			f.show(0, null, null, null);
		});
		near(LOOK.Saturn.r * SATURN_RING[1], 0.0675, 0.0002);
		held.dispose();
	});
	test('先后:一律画在面板、手之后,进出沉浸的黑之前;里头没有 Group(three 遇到它会从头排)', ()=>{
		const held = createHeld({ load: never });
		[...ALL.map(body), star(0.5, 1), PHOTO].forEach((h)=>{
			held.of(h).object.traverse((o)=>{
				expect(!!o.isGroup).toBe(false);
				if(o.isMesh){ expect(o.renderOrder).toBeGreaterThan(10003); expect(o.renderOrder).toBeLessThan(10005); expect(o.material.transparent).toBe(true); }
			});
		});
		expect(meshes(held.of(body('Saturn')).object)).toHaveLength(3);      // 球、薄雾、环
		held.dispose();
	});
	test('恒星:越红的蓝光越少,越亮的越大;量不出星等也有个大小', ()=>{
		const red = starTint(1.85), blue = starTint(0);
		expect(red.hot[2] / red.hot[0]).toBeLessThan(blue.hot[2] / blue.hot[0]);
		expect(starSize(-1.4)).toBeGreaterThan(starSize(1)); expect(starSize(1)).toBeGreaterThan(starSize(5));
		near(starSize(null), 0.0175, 1e-9);
	});
	test('月亮不转,正面朝着人;别的慢慢转', ()=>{
		const held = createHeld({ load: never }), spin = (id)=>{ const o = held.of(body(id)).object, skin = meshes(o)[0], was = skin.rotation.y; o.userData.tick(1); return skin.rotation.y - was; };
		expect(spin('Moon')).toBe(0); expect(spin('Jupiter')).toBeGreaterThan(0.1); expect(spin('Venus')).toBeLessThan(0);
		// 图上经度 0 在球自己的 +x:转过去正好是朝着人的 +z
		const p = new THREE.Vector3(1, 0, 0).applyEuler(meshes(held.of(body('Moon')).object)[0].rotation);
		near(p.z, 1, 1e-9);
		held.dispose();
	});
	test('暗面:平时照各自的,要留亮时慢慢提上来,不跳', ()=>{
		let want = 0;
		const held = createHeld({ load: never, fill: ()=>want }), o = held.of(body('Mars')).object, z = ()=>matOf(o, 'u_tone').uniforms.u_tone.value.z;
		o.userData.tick(DT); near(z(), LOOK.Mars.tone[2], 1e-9);
		want = FILL; o.userData.tick(DT); expect(z()).toBeLessThan(0.012);
		for(let i = 0; i < 200; i += 1){ o.userData.tick(DT); }
		near(z(), FILL, 1e-3);
		held.dispose();
	});
});

describe('留几件、收干净', ()=>{
	test('另一只手也摘这一颗:另给一件,图共用,光各算各的', ()=>{
		const load = jest.fn(never), held = createHeld({ load }), a = held.of(body('Mars')), over = new THREE.Scene();
		over.add(a.object);
		const b = held.of(body('Mars'));
		expect(a.object === b.object).toBe(false);
		expect(a.object.userData.sun === b.object.userData.sun).toBe(false);
		expect(matOf(a.object, 'u_map').uniforms.u_map === matOf(b.object, 'u_map').uniforms.u_map).toBe(true);
		expect(load).toHaveBeenCalledTimes(1);
		over.remove(a.object);
		expect(held.of(body('Mars')).object === a.object).toBe(true);
		held.dispose();
	});
	test('留够了收最久没用的;正拿在手上的不收', async ()=>{
		const maps = {}, held = createHeld({ load: (url)=>Promise.resolve(maps[url] = image()) }), at = (id)=>maps[Object.keys(maps).find((k)=>k.endsWith(`/${id.toLowerCase()}.webp`))], over = new THREE.Scene();
		over.add(held.of(body('Mars')).object);
		held.of(body('Venus')); held.of(body('Io'));
		await tick();
		held.of(body('Venus'));      // 刚用过
		for(let i = 0; i < KEEP - 2; i += 1){ held.of(star(0.1 * i, i)); }
		expect([at('Mars').gone, at('Venus').gone, at('Io').gone]).toEqual([0, 0, 1]);
		for(let i = 0; i < KEEP + 3; i += 1){ held.of(star(1, i)); }
		expect([at('Mars').gone, at('Venus').gone]).toEqual([0, 1]);
		held.dispose();
	});
	test('图还在路上就退出:到了当场放掉;还拿在手上的等放下再收', async ()=>{
		const late = [], held = createHeld({ load: ()=>new Promise((ok)=>late.push(ok)) }), over = new THREE.Scene(), f = heldFigures(over), at = { x: 0, y: 1, z: 0 };
		f.show(0, 'm', ()=>held.of(body('Mars')), at, DT);
		held.of(body('Venus'));
		const sand = image(), mats = meshes(over).map((m)=>m.material), freed = jest.fn();
		mats.forEach((m)=>m.addEventListener('dispose', freed));
		held.dispose();
		late[0](sand); await tick();
		expect(sand.gone).toBe(0); expect(freed).not.toHaveBeenCalled();
		f.show(0, null, null, null);
		expect(sand.gone).toBe(1); expect(sand.image.close).toHaveBeenCalled(); expect(freed).toHaveBeenCalledTimes(mats.length);
		const cloud = image(); late[1](cloud); await tick();
		expect(cloud.gone).toBe(1);
		expect(held.of(body('Mars'))).toBeNull();
	});
	test('月亮的高清图:一帧最多交 1 MB,占地方时留够层数,最后一条交完才换上;缺一块就一直用小图', async ()=>{
		const run = async (lost)=>{
			const sent = [], whole = new Set(), sizes = [];
			const renderer = { initTexture: (t)=>{ whole.add(t); sizes.push(t.generateMipmaps); }, copyTextureToTexture: (t, to, box, at)=>sent.push({ to, w: box.max.x - box.min.x, h: box.max.y - box.min.y, x: at.x, y: at.y, mips: to.generateMipmaps }) };
			const held = createHeld({ renderer, load: (url, o = {})=>(lost && /moon-2-1/.test(url) ? Promise.reject(new Error('x')) : Promise.resolve(image(o.resizeWidth, o.resizeHeight))) }), o = held.of(body('Moon')).object;
			await tick(); await tick();
			let most = 0;
			for(let i = 0; i < 40; i += 1){ const n = sent.length; o.userData.tick(DT); most = Math.max(most, sent.slice(n).reduce((s, q)=>s + q.w * q.h * 4, 0)); }
			const u = matOf(o, 'u_normal').uniforms, out = { sent, sizes, most, map: whole.has(u.u_map.value), small: u.u_map.value.image.width === 4, normal: whole.has(u.u_normal.value) };
			held.dispose();
			return out;
		};
		const all = await run(false);
		expect(all.sizes).toEqual([true, true, true]);      // 小图、高清图、法线图
		expect(all.most).toBeLessThanOrEqual(1024 * 1024);
		[...new Set(all.sent.map((q)=>q.to))].forEach((t)=>{ const mine = all.sent.filter((q)=>q.to === t); expect([4 * 4, 2048 * 1024]).toContain(mine.reduce((s, q)=>s + q.w * q.h, 0)); expect(mine.map((q)=>q.mips)).toEqual(mine.map((q, i)=>i === mine.length - 1)); });
		expect([all.map, all.small, all.normal]).toEqual([true, false, true]);
		const part = await run(true);
		expect([part.small, part.normal]).toEqual([true, true]);      // 颜色停在小图那张
	});
	test('没有 fetch 的地方:当作图没到,不抛错', async ()=>{
		const was = global.fetch; delete global.fetch;
		const held = createHeld();
		expect(()=>held.of(body('Mars'))).not.toThrow();
		await tick(); held.dispose(); global.fetch = was;
	});
});

describe('没有样子的、图没到的', ()=>{
	const at = { x: 0, y: 1, z: -0.3 }, head = { x: 0, y: 1.6, z: 0 };
	test('交点、福点、暗月、紫气、凯龙不是有图的星球:不给一块假石头;地球用自己的图', ()=>{
		const urls = [], held = createHeld({ load: (url)=>{ urls.push(url); return never(); } });
		['North Node', 'South Node', 'Node', 'SouthNode', 'Pars Fortuna', 'Dark Moon', 'Purple Clouds', 'Chiron', 'Pholus', 'Asc'].forEach((id)=>expect([id, held.of(body(id))]).toEqual([id, null]));
		expect(urls).toEqual([]);
		const earth = held.of(body('Earth'));
		expect(urls).toEqual(['sky/earth.webp']);
		expect([earth.radius, meshes(earth.object).length]).toEqual([LOOK.Earth.r, 2]);      // 球、薄薄一圈大气
		held.dispose();
	});
	test('土星环的图没到就不画环,两只手上的都是;到了两件一起露出来;取不到就一直不画', async ()=>{
		const ringOf = (o)=>meshes(o).find((m)=>m.geometry.type === 'RingGeometry').visible;
		const late = {}, held = createHeld({ load: (url)=>new Promise((ok, no)=>{ late[url.split('/').pop()] = { ok, no }; }) }), over = new THREE.Scene(), f = heldFigures(over);
		const go = ()=>[0, 1].forEach((i)=>f.show(i, 's', ()=>held.of(body('Saturn')), at, DT, head)), both = ()=>over.children.map(ringOf);
		go(); expect(both()).toEqual([false, false]);
		late['saturn-ring.png'].ok(image()); await tick();
		go(); expect(both()).toEqual([true, true]);
		held.dispose(); f.dispose();
		const none = createHeld({ load: ()=>Promise.reject(new Error('x')) }), o = none.of(body('Saturn')).object;
		await tick(); o.userData.tick(DT); expect(ringOf(o)).toBe(false);
		none.dispose();
	});
	test('照片没到:那粒光一直在;到了才换上。取不到:光回到指尖上,下回再摘重新取', async ()=>{
		const jobs = [], held = createHeld({ load: ()=>new Promise((ok, no)=>jobs.push({ ok, no })) }), over = new THREE.Scene(), f = heldFigures(over), go = (i = 0)=>f.show(i, 'm42', ()=>held.of(PHOTO), at, DT, head);
		expect([go(), go()]).toEqual([false, false]); expect(f.info()).toEqual([]);
		jobs[0].no(new Error('x')); await tick();
		expect(go()).toBe(false); expect([f.radius(0), f.lift(0), over.children.length]).toEqual([ORB_R, 0, 0]);
		f.show(0, null, null, null);
		expect(go()).toBe(false); expect(jobs).toHaveLength(2);
		jobs[1].ok(image()); await tick();
		expect(go()).toBe(true); expect(f.info()).toHaveLength(1); expect(over.children[0].visible).toBe(true);
		f.dispose(); held.dispose();
	});
	test('太阳、恒星的光晕排在两只手上所有的球、薄雾、环之后(先画会被后头那颗球挖掉一块),照旧看深度', ()=>{
		const held = createHeld({ load: never }), order = (h, glow)=>meshes(held.of(h).object).filter((m)=>!!m.material.uniforms.u_glow === glow).map((m)=>m.renderOrder);
		const solid = Math.max(...['Saturn', 'Moon', 'Sun', 'Earth'].flatMap((id)=>order(body(id), false)));
		[body('Sun'), star(0.5, 1)].forEach((h)=>{ const [g] = order(h, true); expect(g).toBeGreaterThan(solid); expect(g).toBeLessThan(10005); });
		expect(meshes(held.of(body('Sun')).object).find((m)=>m.material.uniforms.u_glow).material.depthTest).toBe(true);
		held.dispose();
	});
});

describe('交给显卡', ()=>{
	const bench = ()=>{
		const st = { sent: [], frame: 0, open: new Set() };
		st.renderer = { info: { render: st }, initTexture(){}, copyTextureToTexture: (t, to, box)=>st.sent.push({ frame: st.frame, bytes: (box.max.x - box.min.x) * (box.max.y - box.min.y) * 4, url: t.url }) };
		const size = { 'moon.webp': [1024, 512], 'sun.webp': [1024, 512], 'm42.webp': [512, 512] };
		st.load = (url, o = {})=>{ const [w, h] = o.resizeWidth ? [o.resizeWidth, o.resizeHeight] : size[url.split('/').pop()] || [512, 256], t = image(w, h, url); st.open.add(t); t.image.close = ()=>st.open.delete(t); return Promise.resolve(t); };
		st.most = ()=>{ const by = {}; st.sent.forEach((q)=>{ by[q.frame] = (by[q.frame] || 0) + q.bytes; }); return Math.max(0, ...Object.values(by)); };
		return st;
	};
	test('月亮的小图、太阳的图、照片也切成条;两只手都拿着,一帧合起来仍不过 1 MB', async ()=>{
		for(const pair of [[body('Moon'), body('Sun')], [body('Moon'), body('Moon')], [PHOTO, body('Sun')]]){
			const st = bench(), held = createHeld(st), f = heldFigures(new THREE.Scene()), at = { x: 0, y: 1, z: 0 };
			for(let i = 0; i < 60; i += 1){ st.frame = i; pair.forEach((h, k)=>f.show(k, `${k}`, ()=>held.of(h), at, DT, { x: 0, y: 1.6, z: 0 })); await tick(); }
			expect(st.most()).toBeGreaterThan(0); expect(st.most()).toBeLessThanOrEqual(1024 * 1024);
			expect(st.sent.reduce((s, q)=>s + q.bytes, 0)).toBeGreaterThanOrEqual(1024 * 1024 * 3);      // 都交上去了
			expect(f.info()).toHaveLength(2); expect(st.open.size).toBe(0);
			f.dispose(); held.dispose();
		}
	});
	test('月亮的几块还在排队就退出:取来的每一块都放掉', async ()=>{
		const st = bench(), held = createHeld(st), f = heldFigures(new THREE.Scene());
		f.show(0, 'm', ()=>held.of(body('Moon')), { x: 0, y: 1, z: 0 }, DT, { x: 0, y: 1.6, z: 0 }); await tick();
		expect(st.open.size).toBe(11);
		f.show(0, null, null, null); held.dispose();
		expect(st.open.size).toBe(0);
	});
});

describe('朝向与光', ()=>{
	const head = { x: 0, y: 1.6, z: 0 }, hand = { x: 0.16, y: 1.38, z: -0.24 };
	const land = (id, side = 0, load = never)=>{
		const held = createHeld({ load }), over = new THREE.Scene(), f = heldFigures(over), make = ()=>{ const x = held.of(typeof id === 'string' ? body(id) : id); if(side){ x.object.userData.side = side; } return x; };
		for(let i = 1; i <= 23; i += 1){ const k = 1 - (1 - i / 23) ** 3; f.show(0, 'k', make, { x: hand.x * k, y: 40 + (hand.y - 40) * k, z: -80 + (hand.z + 80) * k }, DT, head, false); }
		f.show(0, 'k', make, hand, DT, head);
		return { f, held, root: over.children[0] };
	};
	test('从头顶高处飞到手边:落手时正对着头,光与视线夹 57° 上下,左右照给的', ()=>{
		['Moon', 'Saturn', 'Mars'].forEach((id)=>[-1, 1].forEach((side)=>{
			const { root, held } = land(id, side), to = toHead(head, hand), { sun } = root.userData;
			expect(off(front(root), to)).toBeLessThan(1);
			near(off(sun, to), 57, 3);
			const right = new THREE.Vector3(1, 0, 0).applyQuaternion(root.quaternion);
			expect(Math.sign(sun.dot(right))).toBe(side);
			held.dispose();
		}));
	});
	test('到手以后钉在世界里:要转的不到 35° 不跟,再多才慢慢跟,一帧不过 1°', ()=>{
		const { f, root, held } = land('Moon');
		for(let i = 0; i < 40; i += 1){ f.show(0, 'k', null, hand, DT, head); }      // 到手以后还跟半秒
		const was = root.quaternion.clone(), sun = root.userData.sun.clone();
		const orbit = (deg)=>{ const a = deg * DEG, dx = head.x - hand.x, dz = head.z - hand.z; return { x: hand.x + dx * Math.cos(a) + dz * Math.sin(a), y: head.y, z: hand.z - dx * Math.sin(a) + dz * Math.cos(a) }; };
		for(let i = 0; i < 100; i += 1){ f.show(0, 'k', null, hand, DT, orbit(i * 0.3)); }
		near(was.angleTo(root.quaternion), 0, 1e-6); near(sun.distanceTo(root.userData.sun), 0, 1e-9);
		let most = 0; const last = root.quaternion.clone();
		for(let i = 0; i < 400; i += 1){ f.show(0, 'k', null, hand, DT, orbit(Math.min(90, 30 + i * 0.6))); most = Math.max(most, last.angleTo(root.quaternion) / DEG); last.copy(root.quaternion); }
		expect(most).toBeGreaterThan(0.1); expect(most).toBeLessThan(1);
		const look = new THREE.Object3D(), to = toHead(orbit(90), hand); look.lookAt(to.x, to.y, to.z);
		near(look.quaternion.angleTo(root.quaternion) / DEG, 35, 1.5);
		held.dispose();
	});
	test('照片一直转向人', async ()=>{
		const { f, root, held } = land(PHOTO, 0, ()=>Promise.resolve(image())), there = { x: 0.6, y: 1.5, z: 0.1 };
		await tick();
		for(let i = 0; i < 144; i += 1){ f.show(0, 'k', null, hand, DT, there); }
		expect(off(front(root), toHead(there, hand))).toBeLessThan(1);
		held.dispose();
	});
	test('着色器没编好:先由那粒光顶着(恒星用它自己的颜色),编好了再露面', ()=>{
		let done = false;
		const program = { isReady: ()=>done, getUniforms: jest.fn() }, renderer = { compile: (o)=>new Set(meshes(o).map((m)=>m.material)), properties: { get: ()=>({ currentProgram: program }) } };
		const held = createHeld({ renderer, load: never }), over = new THREE.Scene(), f = heldFigures(over, renderer), go = ()=>f.show(0, 's', ()=>held.of(star(1.85, 0.5)), hand, DT, head);
		expect([go(), go()]).toEqual([false, false]);
		expect(f.info()).toEqual([]); expect(f.tint(0).mag).toBe(0.5);
		done = true;
		expect(go()).toBe(true); expect(f.info()).toHaveLength(1);
		held.dispose();
	});
	test('复制的字形照旧:不抬高、不转向人,组不带先后(黑底罩得住它)', ()=>{
		const src = new THREE.Group(), glyph = new THREE.Sprite(new THREE.SpriteMaterial()), over = new THREE.Scene(), f = heldFigures(over);
		glyph.scale.set(3, 3, 1); src.add(glyph);
		expect(f.show(0, 'g', ()=>src, hand, DT, head)).toBe(true);
		const [root] = over.children;
		expect([root.renderOrder, root.children[0].renderOrder, f.lift(0)]).toEqual([0, HELD_ORDER, 0]);
		near(f.info()[0].size, HELD_SIZE, 1e-9); near(root.quaternion.w, 1, 1e-9);
		expect(f.radius(0)).toBe(HELD_SIZE / 2); expect(f.radius(1)).toBe(ORB_R); expect(HELD_R).toBeGreaterThan(ORB_R);
		f.dispose();
	});
});

describe('拿着、放回', ()=>{
	const setup = (figure, extra = {})=>{
		const ls = {}, head = { x: 0, y: 1.6, z: 0 }, st = { hand: { x: 0.16, y: 1.45, z: -0.5 } }, src = { handedness: 'right', gripSpace: 'g', targetRaySpace: 'r' };
		const session = { visibilityState: 'visible', addEventListener: (t, f)=>{ (ls[t] = ls[t] || []).push(f); }, removeEventListener(){} };
		const frame = { session, getViewerPose: ()=>({ transform: { position: head } }), getPose: ()=>({ transform: { position: st.hand, orientation: { x: 0, y: 0, z: 0, w: 1 } } }) };
		const overlay = new THREE.Scene(), orb = jest.fn(), h = createHolding({ session, overlay, adapter: { position: ()=>({ x: 0, y: 40, z: -80 }), figure, ...extra.adapter }, ins: null, fx: { orb, orbInfo: ()=>[] }, slotOf: ()=>0, pinchPoint: ()=>st.hand, onPluck(){}, onDrop(){}, head: ()=>head, renderer: extra.renderer || null });
		const run = (n)=>{ for(let i = 0; i < n; i += 1){ h.step(frame, 's', DT); } };
		return { h, st, src, run, overlay, orb, take(){ h.pluck.begin(src, { key: 'k', target: null }); run(2); st.hand = { x: 0.16, y: 1.40, z: -0.26 }; run(Math.ceil(FLY_IN_S / DT) + 3); } };
	};
	test('画在手指上头:信息卡拿到的就是画出来的那一处与看得见的半宽', ()=>{
		const held = createHeld({ load: never }), x = setup(()=>held.of(body('Saturn')));
		x.take();
		const g = x.h.grip('k'), root = x.overlay.children.find((o)=>o.userData.aim);
		near(g.pos.y - x.st.hand.y, 0.055, 1e-9); expect([g.pos.x, g.pos.z, g.side]).toEqual([0.16, -0.26, 'right']);
		near(g.radius, 0.0675, 0.0002);
		near(x.h.held.world.y, g.pos.y, 1e-9); near(root.position.y, g.pos.y, 1e-9);
		x.h.dispose(); held.dispose();
	});
	test('往外一推、再捏一下、点按钮,照旧放回去;字形与小光球还在原处', ()=>{
		const held = createHeld({ load: never });
		[(x)=>{ x.st.hand = { x: 0.16, y: 1.45, z: -0.6 }; }, (x)=>{ x.h.pluck.begin(x.src, null); }, (x)=>{ x.h.pluck.release('k'); }].forEach((back)=>{
			const x = setup(()=>held.of(body('Moon')));
			x.take(); expect(x.h.any).toBe(true);
			back(x); x.run(Math.ceil(FLY_OUT_S / DT) + 4);
			expect([x.h.any, x.h.info().length, x.h.held.key]).toEqual([false, 0, null]);
			x.h.dispose();
		});
		const glow = setup(()=>null); glow.take();
		const spot = glow.h.grip('k');
		[glow.orb.mock.calls[glow.orb.mock.calls.length - 1][1], spot.pos].forEach((p)=>['x', 'y', 'z'].forEach((k)=>near(p[k], glow.st.hand[k], 1e-6)));
		expect(spot.radius).toBe(ORB_R);
		held.dispose();
	});
	test('着色器进场就交去编,编好了隔几帧认领一个;退出时从叠画层里拿走', ()=>{
		let done = false;
		const claimed = [], programs = new Map(), renderer = { compile: jest.fn((o)=>new Set(meshes(o).map((m)=>m.material))), properties: { get: (m)=>{ if(!programs.has(m)){ programs.set(m, { isReady: ()=>done, getUniforms: ()=>claimed.push(m) }); } return { currentProgram: programs.get(m) }; } } };
		const held = createHeld({ renderer, load: never }), x = setup(()=>null, { renderer, adapter: { samples: ()=>held.samples() } });
		expect(renderer.compile).toHaveBeenCalledTimes(1);
		expect(x.overlay.children).toHaveLength(1); expect(x.overlay.children[0].visible).toBe(false);
		x.run(50); expect(claimed).toHaveLength(0);
		done = true; x.run(8); expect(claimed).toHaveLength(1);
		x.run(80); expect(new Set(claimed).size).toBe(6); expect(claimed).toHaveLength(6);
		x.h.dispose(); expect(x.overlay.children).toHaveLength(0);
		held.dispose();
	});
});
