// 合成层(quad 层):写字的板交给头显合成器直接采样。头显实测的几条规矩在这里钉住:
// 图层表 [板..., 投影层];新建的板要等交上去的下一帧才挖洞 / 传贴图;宽高按半宽半高交;出错整体退回;退出时不碰会话的图层表。
import { createCompLayers, sortFarFirst, compLayersSupported, quadPoseFromMatrix, babylonToRef, mul4, quatFromBasis, QUAD_EXTENT, LAYERS_FEATURE } from '../xr/compLayers';
import { KEEP_SESSION_INIT } from '../xr/sessionKeeper';

const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const close = (a, b, eps = 1e-6)=>expect(Math.abs(a - b)).toBeLessThan(eps);

class FakeQuad {
	constructor(init){
		Object.assign(this, init);
		this.needsRedraw = true;
		this.destroyed = false;
	}
	destroy(){ this.destroyed = true; }
}
function FakeBinding(session, gl){
	this.session = session;
	this.gl = gl;
	FakeBinding.made += 1;
}
FakeBinding.made = 0;
FakeBinding.prototype.createQuadLayer = function(init){
	if(FakeBinding.failNext){
		FakeBinding.failNext = false;
		throw new Error('boom');
	}
	const q = new FakeQuad(init);
	FakeBinding.quads.push(q);
	return q;
};
FakeBinding.prototype.getSubImage = function(layer){
	layer.needsRedraw = false;
	return { colorTexture: { tex: layer } };
};
FakeBinding.quads = [];
function FakeTransform(position, orientation){
	this.position = position;
	this.orientation = orientation;
}

function fakeSession(features = ['local-floor', 'layers']){
	const s = {
		enabledFeatures: features,
		renderState: { layers: [] },
		updates: [],
		updateRenderState(st){ s.updates.push(st); s.pending = st; },
		// 浏览器在下一帧开始时才换上新的图层表
		nextFrame(){ if(s.pending){ s.renderState = { ...s.renderState, ...s.pending }; s.pending = null; } },
	};
	return s;
}
function fakeGl(){
	const state = { tex: 'engineTex', flip: false, pre: false, 1: 0, 2: 0, 3: 0, buf: null };
	const gl = {
		TEXTURE_2D: 't2d', TEXTURE_BINDING_2D: 'tb', UNPACK_FLIP_Y_WEBGL: 'fy', UNPACK_PREMULTIPLY_ALPHA_WEBGL: 'pa',
		UNPACK_ROW_LENGTH: 1, UNPACK_SKIP_PIXELS: 2, UNPACK_SKIP_ROWS: 3, PIXEL_UNPACK_BUFFER_BINDING: 'pub', PIXEL_UNPACK_BUFFER: 'pu',
		RGBA: 'rgba', UNSIGNED_BYTE: 'ub',
		uploads: [],
		state,
		getParameter(p){ return { tb: state.tex, fy: state.flip, pa: state.pre, pub: state.buf, 1: state[1], 2: state[2], 3: state[3] }[p]; },
		bindTexture(t, x){ state.tex = x; },
		bindBuffer(t, b){ state.buf = b; },
		pixelStorei(p, v){ if(p === 'fy'){ state.flip = v; }else if(p === 'pa'){ state.pre = v; }else{ state[p] = v; } },
		texSubImage2D(...args){ gl.uploads.push({ tex: state.tex, flip: state.flip, pre: state.pre, row: state[1], src: args[args.length - 1] }); },
	};
	return gl;
}
const canvas = (w = 100, h = 50)=>({ width: w, height: h });
const pose = (x = 0, w = 1, h = 0.5)=>({ position: { x, y: 1.5, z: -1 }, orientation: { x: 0, y: 0, z: 0, w: 1 }, width: w, height: h });

function setup(opts = {}){
	FakeBinding.quads = [];
	FakeBinding.failNext = false;
	const session = opts.session || fakeSession();
	const gl = fakeGl();
	const proj = { kind: 'proj' };
	// 引擎进会话时已把自己的投影层交上去
	if(!opts.session){ session.renderState = { layers: [proj] }; }
	const onError = jest.fn();
	const comp = createCompLayers({ session, gl, space: { name: 'ref' }, getProjection: ()=>proj, Binding: FakeBinding, Transform: FakeTransform, onError });
	return { session, gl, proj, comp, onError };
}

describe('支持判断', ()=>{
	it('会话开了 layers、绑定能建 quad 层才算支持;浏览器不报功能表时也试', ()=>{
		expect(compLayersSupported(fakeSession(), FakeBinding)).toBe(true);
		expect(compLayersSupported(fakeSession(['local-floor']), FakeBinding)).toBe(false);
		expect(compLayersSupported({ enabledFeatures: undefined }, FakeBinding)).toBe(true);
		expect(compLayersSupported(fakeSession(), null)).toBe(false);
		expect(compLayersSupported(null, FakeBinding)).toBe(false);
	});
	it('会话管家统一请求 layers', ()=>{
		expect(KEEP_SESSION_INIT.optionalFeatures).toContain(LAYERS_FEATURE);
	});
});

describe('板的位姿', ()=>{
	it('平移 + 缩放:宽高 = 几何体 × 缩放,中心在板心', ()=>{
		const m = [2, 0, 0, 0, 0, 3, 0, 0, 0, 0, 1, 0, 1, 2, 3, 1];
		const p = quadPoseFromMatrix(m, 0.5, 0.2);
		expect(p.position).toEqual({ x: 1, y: 2, z: 3 });
		close(p.width, 1);
		close(p.height, 0.6);
		expect(p.orientation).toEqual({ x: 0, y: 0, z: 0, w: 1 });
	});
	it('只显示画布上面一截(crop):图层按整张画布,中心下移、板顶对齐', ()=>{
		// 板几何高 1,竖向缩放 0.4(= 显示上面 40%),k = 1
		const m = [1, 0, 0, 0, 0, 0.4, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
		const p = quadPoseFromMatrix(m, 1, 1, 0.4);
		close(p.height, 1);
		// 板顶在 +0.2;整张画布高 1,中心在板顶下 0.5 = −0.3
		close(p.position.y, -0.3);
		close(p.position.y + p.height / 2, 0.2);
	});
	it('绕 Y 转 90°:四元数对得上', ()=>{
		// 列:X 轴 → (0,0,−1),Y 不变,Z 轴 → (1,0,0)
		const m = [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1];
		const q = quadPoseFromMatrix(m, 1, 1).orientation;
		close(q.y, Math.SQRT1_2);
		close(q.w, Math.SQRT1_2);
		close(q.x, 0);
		close(q.z, 0);
	});
	it('退化矩阵给空', ()=>{
		expect(quadPoseFromMatrix([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], 1, 1)).toBeNull();
	});
	it('四元数:迹为负的几支也归一', ()=>{
		const q = quatFromBasis(-1, 0, 0, 0, -1, 0, 0, 0, 1);   // 绕 Z 转 180°
		close(Math.abs(q.z), 1);
		close(Math.hypot(q.x, q.y, q.z, q.w), 1);
	});
});

describe('Babylon → 参考空间', ()=>{
	it('翻 Z、除以人放大的倍数;父节点先逆回去', ()=>{
		const world = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 4, 6, 1];
		const r = babylonToRef(world, null, 2);
		expect([r[12], r[13], r[14]]).toEqual([1, 2, -3]);
		close(r[0], 0.5);
		close(r[10], 0.5);
		const parentInv = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -2, 0, 0, 1];
		const r2 = babylonToRef(world, parentInv, 1);
		expect([r2[12], r2[13], r2[14]]).toEqual([0, 4, -6]);
	});
	it('左手系里正对人的板(本地 +Z 指离人),换过去本地 +Z 朝人(quad 层的正面),X 不变', ()=>{
		// Babylon:人在原点朝 +Z 看,板在前方 1 米;face() 让本地 +Z 指离人 = 不转
		const world = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1.5, 1, 1];
		const r = babylonToRef(world, null, 1);
		expect([r[12], r[13], r[14]]).toEqual([0, 1.5, -1]);   // 右手系里人朝 −Z 看,板在 z = −1
		expect([r[8], r[9], r[10]].map((v)=>v + 0)).toEqual([0, 0, 1]);   // 本地 +Z 指回人
		expect([r[0], r[1], r[2]].map((v)=>v + 0)).toEqual([1, 0, 0]);
	});
	it('mul4 是列主序乘法', ()=>{
		const t = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 0, 0, 1];
		expect(mul4(t, I)[12]).toBe(5);
		expect(mul4(t, t)[12]).toBe(10);
	});
});

describe('createCompLayers', ()=>{
	it('新板:这一帧建层、交上图层表 [板, 投影层],但还不 live(浏览器下一帧才换上)', ()=>{
		const { session, gl, comp, proj } = setup();
		const h = comp.add(canvas());
		h.show(pose());
		comp.frame({});
		expect(FakeBinding.quads).toHaveLength(1);
		const q = FakeBinding.quads[0];
		expect(session.updates).toEqual([{ layers: [q, proj] }]);
		expect(h.live).toBe(false);
		expect(gl.uploads).toHaveLength(0);
		// 宽高按半宽半高交
		close(q.width, 1 * QUAD_EXTENT);
		close(q.height, 0.5 * QUAD_EXTENT);
		expect(q.viewPixelWidth).toBe(100);
		expect(q.viewPixelHeight).toBe(50);
		expect(q.layout).toBe('mono');
		expect(q.space).toEqual({ name: 'ref' });
		session.nextFrame();
		comp.frame({});
		expect(h.live).toBe(true);
		expect(gl.uploads).toHaveLength(1);
		expect(session.updates).toHaveLength(1);   // 图层表没变不再交
	});
	it('传贴图:上下翻转、预乘 α、行长清零;之后贴图绑定与解包状态放回原样', ()=>{
		const { session, gl, comp } = setup();
		gl.state[1] = 7;
		const c = canvas();
		const h = comp.add(c);
		h.show(pose());
		comp.frame({});
		session.nextFrame();
		comp.frame({});
		const u = gl.uploads[0];
		expect(u).toMatchObject({ flip: true, pre: true, row: 0, src: c });
		expect(u.tex.tex).toBe(FakeBinding.quads[0]);
		expect(gl.state).toMatchObject({ tex: 'engineTex', flip: false, pre: false, 1: 7 });
	});
	it('画布没重画就不重传;mark() 之后传一次', ()=>{
		const { session, gl, comp } = setup();
		const h = comp.add(canvas());
		h.show(pose());
		comp.frame({});
		session.nextFrame();
		comp.frame({});
		comp.frame({});
		expect(gl.uploads).toHaveLength(1);
		h.mark();
		comp.frame({});
		expect(gl.uploads).toHaveLength(2);
		// 合成器丢了内容(needsRedraw)也重传
		FakeBinding.quads[0].needsRedraw = true;
		comp.frame({});
		expect(gl.uploads).toHaveLength(3);
	});
	it('位姿变了才改图层;藏起来的板撤出图层表', ()=>{
		const { session, comp, proj } = setup();
		const a = comp.add(canvas());
		const b = comp.add(canvas());
		a.show(pose(0));
		b.show(pose(1));
		comp.frame({});
		session.nextFrame();
		const [qa, qb] = FakeBinding.quads;
		const ta = qa.transform;
		a.show(pose(0));
		comp.frame({});
		expect(qa.transform).toBe(ta);
		a.show(pose(0.5, 2, 1));
		comp.frame({});
		expect(qa.transform.position.x).toBe(0.5);
		close(qa.width, 2 * QUAD_EXTENT);
		b.hide();
		comp.frame({});
		expect(session.updates[session.updates.length - 1]).toEqual({ layers: [qa, proj] });
		expect(b.live).toBe(false);
	});
	it('画布尺寸变了:按新尺寸重建图层', ()=>{
		const { session, comp } = setup();
		const c = canvas();
		const h = comp.add(c);
		h.show(pose());
		comp.frame({});
		session.nextFrame();
		c.height = 80;
		comp.frame({});
		expect(FakeBinding.quads).toHaveLength(2);
		expect(FakeBinding.quads[1].viewPixelHeight).toBe(80);
		// 旧层这一帧还在会话的图层表里:等换下来了再销毁
		expect(FakeBinding.quads[0].destroyed).toBe(false);
		session.nextFrame();
		comp.frame({});
		expect(FakeBinding.quads[0].destroyed).toBe(true);
	});
	it('参考空间换了:图层按新空间重建', ()=>{
		const { session, comp } = setup();
		const h = comp.add(canvas());
		h.show(pose());
		comp.frame({});
		session.nextFrame();
		comp.setSpace({ name: 'offset' });
		comp.frame({});
		expect(FakeBinding.quads[1].space).toEqual({ name: 'offset' });
		expect(FakeBinding.quads[0].destroyed).toBe(false);
		session.nextFrame();
		comp.frame({});
		expect(FakeBinding.quads[0].destroyed).toBe(true);
	});
	it('建层出错:整体退回 —— 只留投影层、所有板不 live、报一次错,之后不再动图层表', ()=>{
		const { session, comp, proj, onError } = setup();
		const a = comp.add(canvas());
		a.show(pose());
		comp.frame({});
		session.nextFrame();
		const b = comp.add(canvas());
		b.show(pose(1));
		FakeBinding.failNext = true;
		expect(comp.frame({})).toBe(false);
		expect(comp.ok).toBe(false);
		expect(onError).toHaveBeenCalledTimes(1);
		expect(session.updates[session.updates.length - 1]).toEqual({ layers: [proj] });
		expect(a.live).toBe(false);
		expect(FakeBinding.quads[0].destroyed).toBe(true);
		const n = session.updates.length;
		comp.frame({});
		expect(session.updates).toHaveLength(n);
	});
	it('不支持(会话没开 layers):什么都不做', ()=>{
		const { session, comp } = setup({ session: fakeSession(['local-floor']) });
		expect(comp.ok).toBe(false);
		const h = comp.add(canvas());
		h.show(pose());
		expect(comp.frame({})).toBe(false);
		expect(session.updates).toHaveLength(0);
		expect(FakeBinding.quads).toHaveLength(0);
	});
	it('退出(dispose):只释放图层,不改会话的图层表(会话管家此时已换上加载画面的图层)', ()=>{
		const { session, comp } = setup();
		const h = comp.add(canvas());
		h.show(pose());
		comp.frame({});
		session.nextFrame();
		const n = session.updates.length;
		comp.dispose();
		expect(session.updates).toHaveLength(n);
		expect(FakeBinding.quads[0].destroyed).toBe(true);
		expect(comp.ok).toBe(false);
		expect(comp.frame({})).toBe(false);
	});
	it('投影层还没有(引擎没走投影层):板都不 live,不交图层表', ()=>{
		FakeBinding.quads = [];
		const session = fakeSession();
		const comp = createCompLayers({ session, gl: fakeGl(), space: {}, getProjection: ()=>null, Binding: FakeBinding, Transform: FakeTransform });
		const h = comp.add(canvas());
		h.show(pose());
		expect(comp.frame({})).toBe(false);
		expect(h.live).toBe(false);
		expect(session.updates).toHaveLength(0);
	});
	it('会话的图层表里没有本引擎的投影层(换模块时会话管家换上了加载画面):不挖洞、不交表', ()=>{
		const { session, comp, proj } = setup();
		const h = comp.add(canvas());
		h.show(pose());
		comp.frame({});
		session.nextFrame();
		comp.frame({});
		expect(h.live).toBe(true);
		const painter = { kind: 'painter' };
		session.updateRenderState({ layers: [painter] });
		session.nextFrame();
		const n = session.updates.length;
		h.show(pose(0.3));          // 这一帧板还动了一下
		expect(comp.frame({})).toBe(false);
		expect(h.live).toBe(false);
		expect(session.updates).toHaveLength(n);
		expect(session.renderState.layers).toEqual([painter]);
		expect(proj).toBeTruthy();
	});
	it('别处把会话的图层表改回只剩投影层:我们这份没变也重交', ()=>{
		const { session, comp, proj } = setup();
		const h = comp.add(canvas());
		h.show(pose());
		comp.frame({});
		session.nextFrame();
		comp.frame({});
		const q = FakeBinding.quads[0];
		session.updateRenderState({ layers: [proj] });
		session.nextFrame();
		comp.frame({});
		expect(h.live).toBe(false);
		expect(session.updates[session.updates.length - 1]).toEqual({ layers: [q, proj] });
	});
	it('图层表按离人远近排:远的先交(在下),近的后交(盖在上面)', ()=>{
		const { session, comp, proj } = setup();
		const near = comp.add(canvas());
		const far = comp.add(canvas());
		const at = (z)=>({ position: { x: 0, y: 1.5, z }, orientation: { x: 0, y: 0, z: 0, w: 1 }, width: 1, height: 0.5 });
		near.show(at(-1.1));
		far.show(at(-1.45));
		const frame = { getViewerPose: ()=>({ transform: { position: { x: 0, y: 1.5, z: 0 } } }) };
		comp.frame(frame);
		expect(session.updates[0].layers).toEqual([far.layer, near.layer, proj]);
		session.nextFrame();
		// 卡片挪到更近处:换序
		far.show(at(-0.8));
		comp.frame(frame);
		expect(session.updates[session.updates.length - 1].layers).toEqual([near.layer, far.layer, proj]);
	});
	it('远近差 1 cm 内保留上一帧的先后;拿不到人的位姿就按加进来的先后', ()=>{
		const mk = (z, order)=>({ pose: { position: { x: 0, y: 0, z } }, order });
		const frame = { getViewerPose: ()=>({ transform: { position: { x: 0, y: 0, z: 0 } } }) };
		const a = mk(-1.000, 0);
		const b = mk(-1.005, 1);
		expect(sortFarFirst([a, b], frame, {})).toEqual([a, b]);
		const c = mk(-1, undefined);
		const d = mk(-2, undefined);
		expect(sortFarFirst([c, d], {}, {})).toEqual([c, d]);
		expect(sortFarFirst([c, d], { getViewerPose(){ throw new Error('inactive'); } }, {})).toEqual([c, d]);
	});
});
