// 面板、把手、提示、名牌、信息卡交给头显合成器:显示着的改成挖洞,收起的撤下,出错整体退回照旧画
import * as THREE from 'three';
import { createQuads } from '../xr/three/quads';
import { canvasPlane } from '../xr/three/planes';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);      // 转换器把 .cjs 当成图片,只能自己读
	return m.exports;
});

const quads = [];
let broken = false;
class FakeBinding{
	createQuadLayer(o){ if(broken){ throw new Error('建不起来'); } const q = { ...o, destroy: jest.fn() }; quads.push(q); return q; }
	getSubImage(){ return { colorTexture: {}, viewport: { x: 0, y: 0, width: 1, height: 1 } }; }
}
const gl = new Proxy({}, { get: (t, k)=>(typeof k === 'string' && k === k.toUpperCase() ? 1 : ()=>null) });
let realContext;
beforeAll(()=>{
	realContext = HTMLCanvasElement.prototype.getContext;
	HTMLCanvasElement.prototype.getContext = ()=>new Proxy({}, { get: ()=>()=>({ addColorStop(){} }), set: ()=>true });
	global.XRWebGLBinding = FakeBinding;
	global.XRRigidTransform = class{ constructor(position, orientation){ this.position = position; this.orientation = orientation; } };
});
afterAll(()=>{ HTMLCanvasElement.prototype.getContext = realContext; delete global.XRWebGLBinding; delete global.XRRigidTransform; });
beforeEach(()=>{ quads.length = 0; broken = false; });

const setup = (crop)=>{
	const proj = {};
	const session = { enabledFeatures: ['layers'], renderState: { layers: [proj] }, updateRenderState(s){ this.next = s; }, addEventListener(){}, removeEventListener(){} };
	const renderer = { xr: { getBaseLayer: ()=>proj }, getContext: ()=>gl };
	const overlay = new THREE.Scene();
	const panel = canvasPlane(100, 50, { width: 1, height: 0.5 }, ()=>{}, 1);
	const card = canvasPlane(100, 50, { width: 0.4, height: 0.2 }, ()=>{}, 1);
	overlay.add(panel, card);
	card.visible = false;
	const q = createQuads({ session, renderer, refSpace: {}, camera: new THREE.PerspectiveCamera(), overlay, planes: [[panel], [card, crop], [null]] });
	const frame = ()=>{ q.sync({}); if(session.next){ session.renderState = { ...session.renderState, ...session.next }; session.next = null; } };
	return { session, renderer, panel, card, q, frame, proj };
};

test('显示着的板:图层换上以后改成挖洞;收起来的不占图层;收尾换回原来的材质', ()=>{
	const { panel, card, q, frame, session, proj } = setup(()=>0.5);
	const flat = panel.material;
	panel.position.set(0, 1.2, -1);
	frame();
	expect(panel.material).toBe(flat);       // 新图层要下一帧才换上:这一帧照旧画
	expect(quads).toHaveLength(1);
	expect(session.renderState.layers[session.renderState.layers.length - 1]).toBe(proj);
	frame();
	expect(panel.material).not.toBe(flat);
	expect(panel.material.blending).toBe(THREE.CustomBlending);
	expect(quads[0].transform.position.y).toBeCloseTo(1.2, 9);
	card.visible = true;
	card.position.set(0.3, 1.5, -1.2);
	frame(); frame();
	expect(quads).toHaveLength(2);
	expect(card.material).not.toBe(card.userData.flatMat);
	panel.visible = false;
	frame(); frame();
	expect(session.renderState.layers).not.toContain(quads[0]);
	const hole = card.userData.holeMat;
	const gone = jest.fn();
	hole.addEventListener('dispose', gone);
	const cardFlat = card.userData.flatMat;
	q.dispose();
	expect(gone).toHaveBeenCalledTimes(1);
	expect([panel.material, card.material]).toEqual([flat, cardFlat]);
});

test('建层出错:照旧画,不影响会话;没有这一帧的 XRFrame 也不出错', ()=>{
	const { panel, frame, q } = setup();
	const flat = panel.material;
	broken = true;
	expect(()=>{ frame(); frame(); }).not.toThrow();
	expect(panel.material).toBe(flat);
	expect(()=>q.sync(null)).not.toThrow();
});

test('会话没开合成层、或投影层是旧式的:不建', ()=>{
	const overlay = new THREE.Scene();
	const base = { renderer: { xr: { getBaseLayer: ()=>null }, getContext: ()=>gl }, refSpace: {}, camera: new THREE.PerspectiveCamera(), overlay, planes: [] };
	expect(createQuads({ ...base, session: { enabledFeatures: [] } })).toBeNull();
	expect(createQuads({ ...base, session: { enabledFeatures: ['layers'] } })).toBeNull();
	expect(createQuads({ ...base, refSpace: null, session: { enabledFeatures: ['layers'] } })).toBeNull();
});
