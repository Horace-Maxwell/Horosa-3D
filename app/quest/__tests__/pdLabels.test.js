// 主限法天球在头显里的名牌、背景星、路径弧:摆放规矩(与桌面同一套)、字号按视角、两眼同大、换位置先淡出、放大镜另排一次、
// 不逐帧传贴图、一次画完;退出后宿主的精灵 / 星空 / 两条线原样放回。用的是真引擎与实测应期表(见 helpers/pdBench)。
import * as THREE from 'three';
import { PX, INSIDE_K, SHIFTS, basisAt, placeAround, createShelves, lensLabelScale, shownInTree, sharedTextKeys, ribbonOf, createPdStage } from '../xr/pdLabels';
import { HIDDEN_LAYER } from '../xr/legible3';
import { LABEL_RANK, placeLabels } from '../../components/astro3d/pdLabelDeclutter';
import { repaintTextSprites } from '../../components/astro3d/labelSprite';
import { setLang } from '../questI18n';
import { pdBench, fakeCanvas, fakeTime, twoEyes } from './helpers/pdBench';

// 测试环境把 three 换成了万能空壳;这里要真的
jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);      // 转换器把 .cjs 当成图片,只能自己读
	return m.exports;
});

const dot = (a, b)=>a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (yaw, pitch = 0)=>[Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
const item = (yaw, o = {})=>{ const d = unit(yaw, o.pitch || 0); const b = basisAt(d, [0, 1, 0], { r: [1, 0, 0], u: [0, 1, 0] }); return { d, r: b.r, u: b.u, w: 0.06, h: 0.03, ox: 0, oy: 0, rank: 10, must: false, stay: false, last: 0, ...o }; };

describe('摆放', ()=>{
	test('名牌立着:右、上与视线两两垂直,上朝世界的上;看天顶时改用头的上方向,不打转', ()=>{
		[[0, 0], [1.2, 0.6], [-2.5, -0.9], [0.4, 1.5]].forEach(([y, p])=>{
			const d = unit(y, p);
			const b = basisAt(d, [0, 0, 1], { r: [0, 0, 0], u: [0, 0, 0] });
			[dot(b.r, d), dot(b.u, d), dot(b.r, b.u)].forEach((v)=>expect(Math.abs(v)).toBeLessThan(1e-9));
			expect(dot(b.r, b.r)).toBeCloseTo(1, 9);
			if(p < 1){ expect(b.u[1]).toBeGreaterThan(0.6); expect(Math.abs(b.r[1])).toBeLessThan(1e-9); }
		});
		const top = basisAt([0, 1, 0], [0, 0, 1], { r: [0, 0, 0], u: [0, 0, 0] });
		expect(top.u[2]).toBeCloseTo(1, 9);
	});
	test('不挨着的都在原位;挤在一起的,次要的让开或收起,非画不可的一直在', ()=>{
		expect(placeAround([item(0), item(0.5), item(1)])).toEqual([0, 0, 0].map(()=>({ on: true, shift: 0 })));
		const two = placeAround([item(0, { rank: 5 }), item(0.01, { rank: 50 })]);
		expect(two[1]).toEqual({ on: true, shift: 0 });
		expect(two[0].on).toBe(true);
		expect(two[0].shift).toBeGreaterThan(0);
		const crowd = placeAround(Array.from({ length: 30 }, (_, i)=>item(0.001 * i, { rank: i })));
		expect(crowd[29]).toEqual({ on: true, shift: 0 });
		expect(crowd.some((x)=>!x.on)).toBe(true);
		const must = placeAround(Array.from({ length: 30 }, (_, i)=>item(0.001 * i, { rank: i, must: true })));
		expect(must.every((x)=>x.on)).toBe(true);
	});
	test('摆下来的互不压着', ()=>{
		const list = Array.from({ length: 24 }, (_, i)=>item(0.02 * i, { rank: i % 7, pitch: 0.01 * (i % 5) }));
		const res = placeAround(list);
		const box = list.map((it, i)=>{ const k = SHIFTS[Math.max(0, res[i].shift)]; const x = k[0] * (it.w + it.h) / 2, y = -k[1] * it.h; const c = [0, 1, 2].map((q)=>it.d[q] + it.r[q] * x + it.u[q] * y); return { yaw: Math.atan2(c[0], -c[2]), pitch: Math.atan2(c[1], Math.hypot(c[0], c[2])), on: res[i].on }; });
		box.forEach((a, i)=>box.forEach((b, j)=>{ if(i < j && a.on && b.on){ expect(Math.abs(a.yaw - b.yaw) > 0.058 || Math.abs(a.pitch - b.pitch) > 0.028).toBe(true); } }));
	});
	test('不来回跳:上次换过去的位置接着用;收起过的要多空出一点才再出现', ()=>{
		const at = (last)=>placeAround([item(0, { rank: 50 }), item(0.01, { rank: 5, last })])[1].shift;
		expect(at(9)).toBe(9);
		expect(at(10)).toBe(10);
		expect(at(2)).not.toBe(2);        // 上次的地方现在压着别人:照样让开
		const gap = 0.06 + 3 * PX;      // 空出三个像素:一直在的够了,收起过的还差一点
		const pinned = (last)=>placeAround([item(0, { rank: 50 }), item(Math.atan(gap), { rank: 5, last, stay: true })])[1].on;
		expect([pinned(0), pinned(-1)]).toEqual([true, false]);
	});
	test('规矩同桌面:同一批名牌,桌面那套怎么摆、谁收起,这里一样', ()=>{
		let seed = 7;
		const rnd = ()=>{ seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
		for(let round = 0; round < 12; round += 1){
			const list = Array.from({ length: 28 }, ()=>({ x: rnd() * 60 - 30, y: rnd() * 40 - 20, w: 6 + rnd() * 14, h: 5 + rnd() * 5, rank: Math.round(rnd() * 40), must: rnd() > 0.8, stay: rnd() > 0.8, last: rnd() > 0.7 ? -1 : (rnd() > 0.6 ? Math.floor(rnd() * 11) : 0) }));
			const flat = placeLabels(list, {}).map((o)=>({ on: o.on, shift: o.shift }));
			const round3d = placeAround(list.map((o)=>item(o.x * PX, { ...o, pitch: -o.y * PX, w: o.w * PX, h: o.h * PX })));
			expect(round3d).toEqual(flat);
		}
	});
	test('转头、挪开坐标系都不影响结果(只看彼此的方向)', ()=>{
		const mk = (turn)=>placeAround(Array.from({ length: 20 }, (_, i)=>item(turn + 0.015 * i, { rank: i * 7 % 11, pitch: 0.2 })));
		expect(mk(0)).toEqual(mk(2.2));
	});
	test('大贴图排格子:不重叠;还回来的能再用;放不下说放不下', ()=>{
		const s = createShelves(256, 128);
		const cells = [[100, 30], [100, 28], [56, 32], [200, 60]].map(([w, h])=>s.alloc(w, h));
		cells.forEach((a, i)=>cells.forEach((b, j)=>{ if(i < j){ expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + 32 <= b.y || b.y + 32 <= a.y).toBe(true); } }));
		expect(s.alloc(257, 10)).toBe(null);
		expect(s.alloc(100, 64)).toBe(null);
		s.free(cells[0]); s.free(cells[1]);
		expect(s.alloc(200, 30)).toEqual({ x: 0, y: 0, w: 200, h: 30 });
	});
	test('放大镜里字只大一点:乘上倍率后最多 1.3 倍', ()=>{
		expect(lensLabelScale(1)).toBe(1);
		[1.5, 3, 8].forEach((m)=>{ expect(lensLabelScale(m) * m).toBeGreaterThan(1); expect(lensLabelScale(m) * m).toBeLessThanOrEqual(1.3 + 1e-9); });
	});
	test('路径带子:每点两个顶点,走到几成从 0 到 1,朝向指着下一点', ()=>{
		const rb = ribbonOf(new Float32Array([0, 0, 0, 1, 0, 0, 1, 2, 0]));
		expect(rb.pos).toHaveLength(18);
		expect(rb.index).toHaveLength(12);
		expect(Math.max(...rb.index)).toBe(5);
		expect([...rb.st]).toEqual([-1, 0, 1, 0, -1, 0.5, 1, 0.5, -1, 1, 1, 1]);
		expect(rb.len).toBeCloseTo(3, 9);
		expect([...rb.next.slice(0, 3)]).toEqual([1, 0, 0]);
		expect([...rb.next.slice(12, 15)]).toEqual([1, 4, 0]);      // 最后一点:照来的方向往前
	});
	test('显不显示看到最外一层', ()=>{
		const g = new THREE.Group(), p = new THREE.Group(), s = new THREE.Object3D();
		g.add(p); p.add(s);
		expect(shownInTree(s)).toBe(true);
		g.visible = false;
		expect(shownInTree(s)).toBe(false);
	});
});

describe('接在真的天球上', ()=>{
	let undo = null, time = null, all = [];
	beforeAll(()=>{ undo = fakeCanvas(); });
	afterAll(()=>undo());
	beforeEach(()=>{ localStorage.clear(); setLang('zh'); time = fakeTime(); });
	afterEach(()=>{ all.forEach((b)=>{ b.stage.dispose(); b.engine.dispose(); }); all = []; time.restore(); });

	// 摆成头显里的样子:inside = 球心在头那儿、半径 4 米;否则捧在面前
	const HEAD = [0, 1.6, 0];
	const mk = ({ inside = true, before = null } = {})=>{
		const b = pdBench();
		if(before){ before(b); }
		const { engine, renderer } = b;
		engine.render = ()=>{};      // 沉浸期间天球自己的窗口循环停画(见 pdRig.begin)
		const r = inside ? 4 : 0.55;
		engine.root.scale.setScalar(r / engine.radius);
		engine.root.position.set(0, inside ? 1.6 : 1.4, inside ? 0 : -1.25);
		engine.scene.updateMatrixWorld(true);
		b.stage = createPdStage(engine, { renderer, clock: ()=>time.now / 1000 });
		// 一帧 = 走 14 毫秒,然后像 three 那样在画之前叫一声(lens:先画放大镜那遍)
		b.frame = ({ head = HEAD, gaze = [0, 0, -1], roll = 0, lens = null } = {})=>{
			time.run(14);
			engine.scene.updateMatrixWorld(true);
			if(lens){ engine.scene.onBeforeRender(renderer, engine.scene, lens, null); b.lensed = b.uniforms(); }
			engine.scene.onBeforeRender(renderer, engine.scene, twoEyes(head, gaze, roll), null);
		};
		b.frames = (n, o)=>{ for(let i = 0; i < n; i += 1){ b.frame(o); } };
		b.mesh = ()=>engine.root.children.find((o)=>o.geometry && o.geometry.attributes.a_box);
		b.uniforms = ()=>{ const u = b.mesh().material.uniforms; return { lens: u.u_lens.value, size: u.u_size.value, eye: u.u_eye.value.toArray() }; };
		b.dotOf = (pid)=>engine.pointMeshMap.get(pid).dot;
		all.push(b);
		return b;
	};
	const sprites = (engine)=>{ const out = []; engine.root.traverse((o)=>{ if(o.isSprite && o.userData && o.userData.lab){ out.push(o); } }); return out; };
	const drawable = (engine)=>{ let n = 0; const cam = new THREE.Layers(); engine.root.traverseVisible((o)=>{ if((o.isSprite || o.isLine || o.isMesh || o.isPoints) && o.layers.test(cam)){ n += 1; } }); return n; };

	test('名牌一次画完:宿主的精灵全挪到看不见的图层,自己绘制时改大小的钩子拿掉;背景星并成一次', ()=>{
		const plain = pdBench();
		const was = drawable(plain.engine);
		plain.engine.dispose();
		const b = mk();
		const { engine, stage } = b;
		b.frames(40);
		const list = sprites(engine);
		expect(list.length).toBeGreaterThan(80);
		list.forEach((s)=>{ expect(s.layers.isEnabled(HIDDEN_LAYER)).toBe(true); expect(s.layers.isEnabled(0)).toBe(false); expect(Object.prototype.hasOwnProperty.call(s, 'onBeforeRender')).toBe(false); });
		expect(stage.stats.labels).toBe(list.length);
		expect(stage.stats.on).toBeGreaterThan(20);
		expect(engine._starfield.parent).toBe(null);
		expect(drawable(engine)).toBeLessThan(was / 4);
	});
	test('重要的一直在:行星、四方点都亮着;读得清的字号按视角定,站在球心走动不变', ()=>{
		const b = mk();
		b.frames(60);
		sprites(b.engine).filter((s)=>s.userData.lab.rank >= LABEL_RANK.compass && shownInTree(s)).forEach((s)=>{ const z = b.stage.labels.sizeOf(s); expect([s.name, z.on]).toEqual([s.name, true]); });
		const mars = b.dotOf('N_Mars_0');
		const a = b.stage.labels.sizeOf(mars);
		expect(a.fade).toBe(1);
		expect(a.h).toBeCloseTo(mars.userData.lab.em * PX * INSIDE_K / mars.userData.emRatio, 9);
		b.frames(20, { head: [1.2, 1.4, -1.5], gaze: [1, 0, 0] });
		expect(b.stage.labels.sizeOf(mars).h).toBeCloseTo(a.h, 9);
	});
	test('两只眼看到的是同一块板:大小、朝向都从两眼正中算一次,每帧只算一次', ()=>{
		const b = mk({ inside: false });
		b.frames(30);
		const eye = b.uniforms().eye;
		HEAD.forEach((v, i)=>expect(eye[i]).toBeCloseTo(v, 6));
		b.frame({ head: [0.3, 1.5, 0.1], roll: 0.4 });
		[0.3, 1.5, 0.1].forEach((v, i)=>expect(b.uniforms().eye[i]).toBeCloseTo(v, 6));
	});
	test('原地转头:一张都不换位置、不闪', ()=>{
		const b = mk();
		b.frames(80);
		const list = sprites(b.engine);
		const now = ()=>JSON.stringify(list.map((s)=>{ const z = b.stage.labels.sizeOf(s); return [z.on, z.shift, +z.fade.toFixed(3)]; }));
		const was = now();
		for(let i = 0; i < 60; i += 1){ b.frame({ gaze: unit(i / 9, Math.sin(i / 11) * 0.8), roll: Math.sin(i / 7) * 0.3 }); }
		expect(now()).toBe(was);
	});
	test('换位置先淡出再淡入:显着的时候位置不动,透明度一帧最多走一小步', ()=>{
		const b = mk();
		b.frames(60);
		const { inst, rowAt } = b;
		const list = sprites(b.engine);
		let prev = null;
		inst.selectAndPlay(rowAt(/^[DSN]_Mars_90/));
		let moves = 0;
		for(let i = 0; i < 260; i += 1){
			b.frame();
			const cur = list.map((s)=>b.stage.labels.sizeOf(s));
			if(prev){ cur.forEach((z, j)=>{ const p = prev[j]; if(!z || !p){ return; } expect(Math.abs(z.fade - p.fade)).toBeLessThan(0.15); if(z.shift !== p.shift){ moves += 1; expect(p.fade).toBeLessThan(0.05); } }); }
			prev = cur;
		}
		expect(moves).toBeGreaterThan(0);
	});
	test('字只在变的时候抄进大贴图:进来那几帧抄完,平时一张不抄;换语言重抄,一帧最多几张', ()=>{
		const b = mk();
		b.frames(40);
		const first = b.renderer.copies.length;
		expect(first).toBe(b.stage.stats.texts);
		expect(first).toBeLessThan(b.stage.stats.labels);      // 同一串字共用一格
		b.frames(200, { gaze: [1, 0, 0] });
		expect(b.renderer.copies.length).toBe(first);
		// 每抄一次都是一张新的贴图对象(three 认得的贴图会把头显那张画面解绑)
		expect(new Set(b.renderer.copies.map((c)=>c.src)).size).toBe(first);
		repaintTextSprites();
		let most = 0;
		for(let i = 0; i < 60; i += 1){ const n = b.renderer.copies.length; b.frame(); most = Math.max(most, b.renderer.copies.length - n); }
		expect(b.renderer.copies.length).toBeGreaterThan(first);
		expect(most).toBeLessThanOrEqual(3);
	});
	test('同一串字共用一格:左右两侧的相位点一把钥匙,真实位置与本体一把', ()=>{
		const b = mk();
		const keys = sharedTextKeys(b.engine);
		const of = (pid)=>keys.get(b.dotOf(pid));
		expect(of('D_Mars_90')).toBe(of('S_Mars_90'));
		expect(of('D_Mars_90')).not.toBe(of('D_Mars_60'));
		expect(of('N_Mars_0')).not.toBe(of('N_Venus_0'));
	});
	test('指到的那张升到最前:原先收起的也出来', ()=>{
		const b = mk();
		b.frames(60);
		const off = [...b.engine.pointMeshMap].find(([, en])=>en.dot && shownInTree(en.dot) && b.stage.labels.sizeOf(en.dot) && !b.stage.labels.sizeOf(en.dot).on);
		expect(off).toBeTruthy();
		b.engine.setHoverPoint(off[0]);
		b.frames(30);
		expect(b.stage.labels.sizeOf(off[1].dot).on).toBe(true);
		expect(b.stage.labels.sizeOf(off[1].dot).fade).toBe(1);
	});
	test('放大镜那一遍:用镜里的透明度与字号,画完眼睛这一遍换回来;镜里露出来的比外面多', ()=>{
		const b = mk();
		b.frames(60);
		const crowd = [...b.engine.pointMeshMap.values()].map((en)=>en.dot).find((s)=>s && shownInTree(s) && b.stage.labels.sizeOf(s) && !b.stage.labels.sizeOf(s).on);
		const at = new THREE.Vector3().setFromMatrixPosition(crowd.matrixWorld);
		const cam = new THREE.PerspectiveCamera(6, 1, 0.05, 100);
		cam.position.set(...HEAD); cam.lookAt(at); cam.updateMatrixWorld(true);
		b.stage.setLens(4);
		b.frames(60, { lens: cam });
		expect(b.lensed.lens).toBe(1);
		expect(b.lensed.size).toBeCloseTo(lensLabelScale(4), 9);
		expect([b.uniforms().lens, b.uniforms().size]).toEqual([0, 1]);
		const g = b.mesh().geometry;
		const P = g.attributes.a_pos.array, C = g.attributes.a_col.array, U = g.attributes.a_uv.array;
		let more = 0;
		for(let i = 0; i < g.instanceCount; i += 1){ if(U[i * 4 + 2] >= 0 && C[i * 4 + 3] > 0.3 && P[i * 4 + 3] < 0.01){ more += 1; } }
		expect(more).toBeGreaterThan(0);
	});
	test('选了一条:宿主的虚线、进度线拿下来,换成一条带子跟着转角走;换一条跟着换', ()=>{
		const b = mk();
		const { inst, engine, rowAt } = b;
		const path = ()=>engine.root.children.filter((o)=>o.geometry && o.geometry.attributes.a_st);
		b.frames(5);
		expect(path()).toHaveLength(0);
		inst.selectAndPlay(rowAt(/^[DSN]_Mars_90/));
		b.frames(60);
		expect(path()).toHaveLength(1);
		expect(engine._selection.progressLine.parent).toBe(null);
		const u = path()[0].material.uniforms;
		expect(u.u_f.value).toBeCloseTo(engine.poseFraction(), 9);
		expect(u.u_glow.value).toBeGreaterThan(0.5);
		b.frames(700);
		expect(u.u_f.value).toBeCloseTo(1, 6);
		expect(u.u_glow.value).toBe(0);
		inst.selectOnly(rowAt(/^[DSN]_Venus_/));
		b.frames(3);
		expect(path()).toHaveLength(1);
		expect(path()[0].material.uniforms).not.toBe(u);
		engine.clearSelection();
		b.frames(2);
		expect(path()).toHaveLength(0);
	});
	test('退出:宿主的精灵、图层、星空、两条线、场景钩子原样放回;一样不多一样不少', ()=>{
		const look = (engine)=>{ const out = []; engine.scene.traverse((o)=>out.push([o.uuid, o.layers.mask, o.visible])); return JSON.stringify(out.sort((a, c)=>(a[0] < c[0] ? -1 : 1))); };
		let was = '';
		const b = mk({ before: ({ inst, engine, rowAt })=>{ inst.selectOnly(rowAt(/^[DSN]_Mars_90/)); time.run(3000); was = look(engine); } });
		b.frames(80);
		expect(look(b.engine)).not.toBe(was);
		b.stage.dispose();
		expect(look(b.engine)).toBe(was);
		expect(Object.prototype.hasOwnProperty.call(b.engine.scene, 'onBeforeRender')).toBe(false);
		expect(b.engine._starfield.parent).toBe(b.engine.root);
	});
	test('中途哪样对不上:退回宿主自己的精灵,不往外抛、不再试', ()=>{
		const b = mk();
		b.frames(20);
		const s = b.dotOf('N_Mars_0');
		expect(s.layers.isEnabled(0)).toBe(false);
		b.engine.root = { ...b.engine.root, get matrixWorld(){ throw new Error('换了结构'); } };
		expect(()=>b.engine.scene.onBeforeRender(b.renderer, b.engine.scene, twoEyes(HEAD, [0, 0, -1]), null)).not.toThrow();
		expect(s.layers.isEnabled(0)).toBe(true);
		expect(b.stage.stats).toBe(null);
		expect(()=>b.engine.scene.onBeforeRender(b.renderer, b.engine.scene, twoEyes(HEAD, [0, 0, -1]), null)).not.toThrow();
	});
	test('宿主删了又加:清单跟得上,删掉的淡出后不再占地方', ()=>{
		const b = mk();
		b.frames(60);
		const n = b.stage.stats.labels;
		b.engine.setHouseDisplay(true);
		b.frames(60);
		const more = b.stage.stats.labels;
		b.engine.setData(b.inst.res);
		b.frames(90);
		expect(b.stage.stats.labels).toBeGreaterThan(80);
		expect(b.stage.stats.atlas).toBe(2048);
		expect(more).toBeGreaterThanOrEqual(n);
		sprites(b.engine).forEach((s)=>expect(s.layers.isEnabled(HIDDEN_LAYER)).toBe(true));
	});
});
