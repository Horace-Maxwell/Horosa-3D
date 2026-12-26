// 一小片天空(合同 B 那几样)给「自己往天上添东西」的测试用:天象是真算的(主仓的基准样本),
// 材质、网格走真的 SkyStage 那几个方法,只是没有显卡。用到它的测试要先把 three 换成真的(realThree)。
import * as THREE from 'three';
import golden from '../../../components/planetarium/sky/__tests__/fixtures/skyGolden.json';
import { decodeBlock, sampleBlock } from '../../../components/planetarium/sky/ephemeris';
import { computeScene } from '../../../components/planetarium/sky/scene';
import { DEFAULT_LAYERS } from '../../../components/planetarium/sky/settings';
import { SkyCatalog } from '../../../components/planetarium/sky/catalog';
import { applyT, apply, fromHorizon, refractVector, toSpherical, unit, unrefractVector } from '../../../components/planetarium/sky/vec';
import { SkyStage } from '../../xr/sky/SkyStage';

const v = (value)=>({ value });
const fs = jest.requireActual('fs');
const path = jest.requireActual('path');

// 星表从随包的文件里读(头两档)
export async function realCatalog(tiers = 2){
	const dir = path.join(process.cwd(), 'public');
	const was = global.fetch;
	global.fetch = (url)=>Promise.resolve().then(()=>{
		const b = fs.readFileSync(path.join(dir, `${url}`.replace(/\?.*$/, '')));
		return { ok: true, status: 200, json: ()=>Promise.resolve(JSON.parse(b.toString('utf8'))), arrayBuffer: ()=>Promise.resolve(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)) };
	});
	try{
		const cat = new SkyCatalog();
		await cat.loadCore();
		for(let k = 1; k < tiers; k += 1){ await cat.loadTier(k); }
		return cat;
	} finally { global.fetch = was; }
}

export function smallSky({ i = 0, catalog = null, layers = {}, yaw = 0 } = {}){
	const c = golden.cases[i];
	const scene = computeScene(sampleBlock(decodeBlock(c.block), c.jd), { lat: c.lat, lon: c.lon, height: c.h });
	const root = new THREE.Group();
	const stage = Object.assign(Object.create(SkyStage.prototype), {
		root, ball: null, opts: { baseLimit: 6 }, at: { fov: 60 },
		common: { u_air: v(null), u_sunDir: v(new THREE.Vector4()), u_moonDir: v(new THREE.Vector4()), u_night: v(new THREE.Vector4()), u_ball: v(new THREE.Vector4()), u_stay: v(1) },
		view: { u_res: v(new THREE.Vector2(1024, 1024)), u_dpr: v(1.6), u_limit: v(6), u_gain: v(1) },
		sky: { u_enu: v(new THREE.Matrix3()), u_proj: v(new THREE.Vector4(1, 1, 0, 1)) },
		starMat: { uniforms: { u_extinct: v(0.2), u_twinkle: v(new THREE.Vector2(0, 0.16)) } },
	});
	stage.milky = stage.mesh(new THREE.BufferGeometry(), stage.glaze('', '', { u_milky: v(null), u_gain: v(0) }), -930);
	const base = root.children.length;
	const head = { x: 0, y: 1.6, z: 0 };
	const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
	const qi = q.clone().invert();
	root.quaternion.copy(q);
	const turn = (d, by)=>{ const w = new THREE.Vector3(d.x, d.y, d.z).applyQuaternion(by); return { x: w.x, y: w.y, z: w.z }; };
	const sky = {
		engine: { scene, jd: scene.jd, layers: { ...DEFAULT_LAYERS, ...layers } }, catalog: catalog || { tiers: [null, null, null, null], asterisms: [], starByHip: ()=>null }, stage, root, scene: new THREE.Scene(), scn: scene, view: 'ground', head,
		tagged: {}, muted: null, blocked: true,
		tags(id, items){ if(items && items.length){ this.tagged[id] = items; }else{ delete this.tagged[id]; } },
		mute(f){ this.muted = { ...f }; },
		seenOfJ2000(d){ const h = apply(this.scn.toHor, d); return this.stage.ball ? h : refractVector(h); },
		j2000OfSeen(h){ return unit(applyT(this.scn.toHor, this.stage.ball ? h : unrefractVector(h))); },
		worldDir: (h)=>turn({ x: h[0], y: h[2], z: -h[1] }, q),
		enuOf: (d)=>{ const l = turn(d, qi); return [l.x, -l.z, l.y]; },
		worldAt(h){ const d = this.worldDir(h); return { x: head.x + d.x * 100, y: head.y + d.y * 100, z: head.z + d.z * 100 }; },
		hidden(h){ return this.blocked && !(this.muted && this.muted.ground > 0.4) && h[2] < 0; },      // 走进星空时地面收起,不再挡
		night: ()=>1, starry: ()=>true,
		// 自己添上去的网格(不算天空原有的)
		mine: ()=>root.children.slice(base),
		drawing: ()=>root.children.slice(base).filter((m)=>m.visible),
	};
	return sky;
}
// 地平方向(度)→ 赤经赤纬(J2000,度)
export const radecAt = (sky, az, alt)=>toSpherical(sky.j2000OfSeen(fromHorizon(az, alt)));

// jsdom 没有画布
export function fakeCanvas(){
	const real = HTMLCanvasElement.prototype.getContext;
	const words = [];
	HTMLCanvasElement.prototype.getContext = function(){
		if(!this.pen){
			const o = { canvas: this, measureText: (t)=>({ width: `${t}`.length * 30 }), fillText: (t)=>{ words.push(`${t}`); } };
			this.pen = new Proxy(o, { get: (t, k)=>(k in t ? t[k] : ()=>({ addColorStop(){} })), set: (t, k, x)=>{ t[k] = x; return true; } });
		}
		return this.pen;
	};
	return { words, restore(){ HTMLCanvasElement.prototype.getContext = real; } };
}
