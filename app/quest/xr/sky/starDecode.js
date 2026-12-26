// 暗星那几档(十几万、四十万颗)的解码:主仓一口气算完,电脑上也要几十到一百多毫秒 —— 头显里正拉近放大镜时会整个停住。
// 这里交给后台线程算,算式与主仓 catalog.js 的 decodeStars 逐位相同(starDecode.test.js 看着);开不了后台线程就一帧一小段。
import { decodeStars } from '../../../components/planetarium/sky/catalog';

// 后台线程里跑的那一段:会整段转成文字送过去,所以不许用到外面的任何名字
/* eslint-disable no-restricted-globals */
export function decodeJob(buffer, stride, count){
	const MAS = Math.PI / 180 / 3600 / 1000, view = new DataView(buffer), detailed = stride >= 32;
	const pos = new Float32Array(count * 3), move = new Float32Array(count * 3), mag = new Float32Array(count), bv = new Float32Array(count), hips = new Uint32Array(detailed ? count : 0);
	for(let i = 0; i < count; i += 1){
		const o = i * stride;
		const ra = view.getUint32(o, true) / 4294967296 * 2 * Math.PI, de = view.getInt32(o + 4, true) / 4294967296 * Math.PI;
		const cr = Math.cos(ra), sr = Math.sin(ra), cd = Math.cos(de), sd = Math.sin(de);
		const x = cd * cr, y = cd * sr, z = sd;
		const pr = view.getInt16(o + 8, true) * MAS, pd = view.getInt16(o + 10, true) * MAS;
		let radial = 0;
		if(detailed){ radial = (view.getInt16(o + 22, true) / 10) * (view.getUint16(o + 20, true) * 0.02) / 4.74047 * MAS; hips[i] = view.getUint32(o + 16, true); }
		pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
		move[i * 3] = -sr * pr - sd * cr * pd + x * radial;
		move[i * 3 + 1] = cr * pr - sd * sr * pd + y * radial;
		move[i * 3 + 2] = cd * pd + z * radial;
		mag[i] = view.getInt16(o + 12, true) / 1000;
		bv[i] = view.getInt8(o + 14) / 50;
	}
	return { pos, move, mag, bv, hips, buffer };
}
const LISTEN = 'self.onmessage = function(e){ var d = e.data, r = job(d.buffer, d.stride, d.count); self.postMessage(r, [r.pos.buffer, r.move.buffer, r.mag.buffer, r.bv.buffer, r.hips.buffer, r.buffer]); };';

function inWorker(buffer, stride, count){
	return new Promise((ok, no)=>{
		const url = URL.createObjectURL(new Blob([`var job = ${decodeJob.toString()};\n${LISTEN}`], { type: 'text/javascript' }));
		let w = null;
		const done = (f, v)=>{ URL.revokeObjectURL(url); if(w){ w.terminate(); } f(v); };
		try{ w = new Worker(url); }catch(e){ done(no, e); return; }
		w.onmessage = (e)=>done(ok, e.data);
		w.onerror = (e)=>{ if(e.preventDefault){ e.preventDefault(); } done(no, new Error(e.message || 'worker')); };
		w.postMessage({ buffer, stride, count });      // 不移交:后台线程万一起不来,手上这份还能一段段算
	});
}

const nap = ()=>new Promise((ok)=>{ setTimeout(ok, 0); });
const PART = 1000, SLICE_MS = 1;
async function inSlices(buffer, tier){
	const { stride, count } = tier, out = { pos: new Float32Array(count * 3), move: new Float32Array(count * 3), mag: new Float32Array(count), bv: new Float32Array(count) };
	let t0 = performance.now();
	for(let i = 0; i < count; i += PART){
		const n = Math.min(PART, count - i), d = decodeStars(buffer.slice(i * stride, (i + n) * stride), { ...tier, count: n });
		out.pos.set(d.pos, i * 3); out.move.set(d.move, i * 3); out.mag.set(d.mag, i); out.bv.set(d.bv, i);
		if(performance.now() - t0 > SLICE_MS){ await nap(); t0 = performance.now(); }
	}
	return out;
}

// 解好一档,给出与主仓 decodeStars 同样的一份;hip(编号 → [档, 序])也分段填
export async function decodeTier(buffer, tier, t, hip){
	const { stride, count } = tier, detailed = stride >= 32;
	const r = typeof Worker === 'function' ? await inWorker(buffer, stride, count).catch(()=>inSlices(buffer, tier)) : await inSlices(buffer, tier);
	const view = new DataView(r.buffer || buffer);
	if(detailed && hip){
		let t0 = performance.now();
		for(let i = 0; i < count; i += 1){
			const h = r.hips ? r.hips[i] : view.getUint32(i * stride + 16, true);
			if(h && !hip.has(h)){ hip.set(h, [t, i]); }
			if(i % 500 === 499 && performance.now() - t0 > SLICE_MS){ await nap(); t0 = performance.now(); }
		}
	}
	return { pos: r.pos, move: r.move, mag: r.mag, bv: r.bv, count, view, stride, detailed, cells: tier.cells, from: tier.from, to: tier.to };
}
