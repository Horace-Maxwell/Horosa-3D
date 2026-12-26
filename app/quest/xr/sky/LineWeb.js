// 天上的圈与格(赤道、黄道、各套经纬、宫界、行星走过的路、量角……):三四十批线,各有各的方位、颜色、粗细。
// 一批画一次的话两只眼就是七八十次绘制,头显上光是一次次下令就要占掉几毫秒。这里把它们接成一长条,一次画完:
// 每段线记着自己是第几批(a_set),各批的方位、颜色、粗细放在小数组里,每帧只改数组。先后照给的次序,与一批批画出来的一样。
import * as THREE from 'three';
import { IDENTITY } from '../../../components/planetarium/sky/vec';
import { WEB_SETS } from './glsl';

const FAINT = 0.002;                  // 比这还淡就不画
const PLAIN = [200, 180, 140];
const many = (Kind)=>({ value: Array.from({ length: WEB_SETS }, ()=>new Kind()) });

export class LineWeb{
	// make(uniforms, top) → 网格(材质、挂到场景由舞台管);top = 量角那一类,压在所有东西上面
	constructor(make){
		this.make = make;
		this.parts = [];
		this.part(0, false);          // 先搭好一条:进场编着色器时就有它
	}

	part(i, top){
		if(!this.parts[i]){
			const u = { u_frames: many(THREE.Matrix3), u_tones: many(THREE.Vector4), u_hows: many(THREE.Vector2) };
			this.parts[i] = { u, top: null, sets: [], starts: [0], cap: 0, mesh: this.make(u) };
		}
		const p = this.parts[i];
		if(p.top !== top){ p.top = top; p.sets = []; this.make.rank(p.mesh, top); }
		return p;
	}

	// 换一组批次;第 from 批之前的说好没换内容,就不重传
	set(list, from = 0){
		let n = 0;
		for(let i = 0; i < list.length; n += 1){
			const top = !!list[i].top;
			let to = i;
			while(to < list.length && to - i < WEB_SETS && !!list[to].top === top){ to += 1; }
			this.load(this.part(n, top), list.slice(i, to), from - i);
			i = to;
		}
		this.parts.slice(n).forEach((p)=>{ p.sets = []; p.mesh.visible = false; p.mesh.geometry.instanceCount = 0; });
	}

	load(p, sets, same){
		const g = p.mesh.geometry, starts = [0];
		sets.forEach((b, k)=>{ starts.push(starts[k] + b.list.count); });
		const total = starts[sets.length];
		let keep = 0;
		while(keep < sets.length && keep < same && p.sets[keep] && p.sets[keep].list === sets[keep].list && p.starts[keep + 1] === starts[keep + 1]){ keep += 1; }
		if(p.cap < total){
			p.cap = Math.max(1024, Math.ceil(total * 1.5));
			keep = 0;
			g.dispose();
			const put = (name, array, size, norm)=>g.setAttribute(name, new THREE.InstancedBufferAttribute(array, size, norm));
			put('a_a', new Float32Array(p.cap * 3), 3); put('a_b', new Float32Array(p.cap * 3), 3);
			put('a_style', new Uint8Array(p.cap * 4), 4, true); put('a_set', new Uint8Array(p.cap), 1, false);
		}
		const { a_a, a_b, a_style, a_set } = g.attributes;
		for(let k = keep; k < sets.length; k += 1){
			const { list } = sets[k], at = starts[k];
			for(let i = 0; i < list.count; i += 1){
				const f = i * 7, j = (at + i) * 3, c = f * 4 + 24;
				a_a.array[j] = list.f[f]; a_a.array[j + 1] = list.f[f + 1]; a_a.array[j + 2] = list.f[f + 2];
				a_b.array[j] = list.f[f + 3]; a_b.array[j + 1] = list.f[f + 4]; a_b.array[j + 2] = list.f[f + 5];
				a_style.array.set(list.u.subarray(c, c + 4), (at + i) * 4);
				a_set.array[at + i] = k;
			}
		}
		if(total > starts[keep]){
			[a_a, a_b, a_style, a_set].forEach((x)=>{
				// 上一回写的还没传上去(没轮到画):连它一起
				const was = x.updateRanges.length ? Math.min(...x.updateRanges.map((r)=>r.start)) / x.itemSize : Infinity, lo = Math.min(was, starts[keep]);
				x.clearUpdateRanges(); x.addUpdateRange(lo * x.itemSize, (total - lo) * x.itemSize);
				x.needsUpdate = true;
			});
		}
		p.sets = sets; p.starts = starts;
		g.instanceCount = total;
	}

	// 每帧:各批此刻的方位与浓淡。gain = 整片线淡出多少,bend = 有没有大气折射
	style(gain, bend){
		this.parts.forEach((p)=>{
			let any = false;
			p.sets.forEach((b, k)=>{
				const c = b.color || PLAIN, a = b.alpha * gain, on = a > FAINT && b.list.count > 0;
				p.u.u_tones.value[k].set(c[0] / 255, c[1] / 255, c[2] / 255, on ? a : 0);
				if(on){ any = true; p.u.u_frames.value[k].set(...(b.frame || IDENTITY)); p.u.u_hows.value[k].set(b.width, bend && b.bend !== false ? 1 : 0); }
			});
			p.mesh.visible = any;
		});
	}
}
