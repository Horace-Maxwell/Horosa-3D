// 两只手各按各的(真 Babylon 7.54.3 NullEngine 实跑,不是假对象):
// Babylon 判「点中」只看全局唯一的 _pickedDownMesh —— 新场景里这个字段起初根本不存在,XR 模拟的按下落在空处时也不清它。
// xrPressTracker 在抬起前把它对到这只手自己的按下网格;没有对应按下的抬起(失去一只手时补发的保险抬起)由调用方截下。
import path from 'path';

let B;
let xrPressTracker;
beforeAll(()=>{
	if(typeof window.PointerEvent === 'undefined'){
		window.PointerEvent = class PointerEvent{
			constructor(type, init){ Object.assign(this, { type, button: 0, offsetX: 0, offsetY: 0, clientX: 0, clientY: 0 }, init || {}); }
			preventDefault(){}
		};
	}
	// eslint-disable-next-line global-require
	B = require(path.resolve(__dirname, '../../../node_modules/babylonjs/babylon.max.js'));
	// eslint-disable-next-line global-require
	xrPressTracker = require('../xr/babylonXR').xrPressTracker;
});

const world = (withTracker)=>{
	const scene = new B.Scene(new B.NullEngine());
	new B.FreeCamera('c', new B.Vector3(0, 0, -10), scene);
	const sun = B.MeshBuilder.CreateBox('sun', {}, scene);
	const moon = B.MeshBuilder.CreateBox('moon', {}, scene);
	const got = [];
	scene.onPointerObservable.add((pi)=>{
		if(pi.type === B.PointerEventTypes.POINTERPICK){ got.push(pi.pickInfo.pickedMesh.name); }
		if(pi.type === B.PointerEventTypes.POINTERTAP){ got.push('tap'); }
	});
	if(withTracker){
		const presses = xrPressTracker(scene);
		scene.onPrePointerObservable.add((pi)=>{
			const pid = pi.event.pointerId;
			const info = pi.originalPickingInfo || pi.pickInfo;
			if(pi.type === B.PointerEventTypes.POINTERDOWN){ presses.down(pid, info); }
			if(pi.type === B.PointerEventTypes.POINTERUP && !presses.up(pid, true)){ pi.skipOnPointerObservable = true; }
		});
	}
	const at = (mesh)=>{ const p = new B.PickingInfo(); if(mesh){ p.hit = true; p.pickedMesh = mesh; } return p; };
	const ev = (id)=>({ pointerId: id, pointerType: 'xr' });
	return {
		scene, sun, moon, got,
		down: (mesh, id)=>scene.simulatePointerDown(at(mesh), ev(id)),
		up: (mesh, id)=>scene.simulatePointerUp(at(mesh), ev(id)),
	};
};

test('新场景里 Babylon 的按下网格字段起初并不存在(不能拿「字段在不在」判断能不能对齐)', ()=>{
	const w = world(false);
	expect('_pickedDownMesh' in w.scene._inputManager).toBe(false);
});

test('两手交错:左手按太阳、右手按月亮、左手松在太阳上 —— 不对齐时太阳被漏掉,对齐后照常点中', ()=>{
	const raw = world(false);
	raw.down(raw.sun, 1); raw.down(raw.moon, 2); raw.up(raw.sun, 1);
	expect(raw.got).toEqual(['tap']);
	const w = world(true);
	w.down(w.sun, 1); w.down(w.moon, 2); w.up(w.sun, 1);
	expect(w.got).toEqual(['sun', 'tap']);
	w.got.length = 0;
	w.up(w.moon, 2);
	expect(w.got).toEqual(['moon', 'tap']);
});

test('按在空天区、松在太阳上(上一次按过太阳):不对齐时误判点中太阳,对齐后只是一次轻点', ()=>{
	const raw = world(false);
	raw.down(raw.sun, 1); raw.up(raw.sun, 1); raw.got.length = 0;
	raw.down(null, 1); raw.up(raw.sun, 1);
	expect(raw.got).toEqual(['sun', 'tap']);
	const w = world(true);
	w.down(w.sun, 1); w.up(w.sun, 1); w.got.length = 0;
	w.down(null, 1); w.up(w.sun, 1);
	expect(w.got).toEqual(['tap']);
});

test('没有对应按下的抬起(失去一只手时按最后射线补发):截下,既不点中也不轻点', ()=>{
	const w = world(true);
	w.down(w.sun, 1); w.up(w.sun, 1); w.got.length = 0;
	w.up(w.sun, 1);
	expect(w.got).toEqual([]);
});
