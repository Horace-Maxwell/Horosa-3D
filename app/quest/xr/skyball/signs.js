// 浑天仪(立体)· 把排好的字画出来。每个字格一张小片,位置写在它自己的坐标系里(换时刻跟着矩阵走),大小按角度定、横平竖直朝着人。
// 朝向与大小以两眼正中为准:两只眼看到的是空间里同一块牌子,不会重影。淡入淡出在着色器里按时刻算,不必逐帧改数。
import * as THREE from 'three';
import { HEAD, TAIL, paint, meshOf, ORDER } from './glsl';
import { rgb } from './frames';
import { SHEET } from './letters';

const STRIDE = 20;
export const FADE = 0.22;             // 秒
const SOME = 4;                       // 跟着时刻走的那批每帧最多当场写几个新字(换字号时整批都是新的)
const NAMES = ['a_at', 'a_put', 'a_uv', 'a_ink', 'a_when'];

const VS = `${HEAD}
layout(location=0) in vec4 a_at;
layout(location=1) in vec4 a_put;
layout(location=2) in vec4 a_uv;
layout(location=3) in vec4 a_ink;
layout(location=4) in vec4 a_when;
uniform vec3 u_headAt, u_headUp;
uniform vec4 u_toBall;
uniform float u_time;
uniform vec2 u_sheet;
out vec2 v_uv;
out vec4 v_ink;
out vec4 v_box;
void main(){
	float a = a_ink.a * mix(a_when.y, a_when.z, clamp((u_time - a_when.x) / ${FADE.toFixed(2)}, 0.0, 1.0));
	vec2 q = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1));
	vec3 l = worldOf(u_frames[int(a_at.w + 0.5)] * a_at.xyz) - u_headAt;
	float far = length(l);
	l /= far;
	// 横平竖直。站在球心:各朝各的方向,快看到头顶、脚下时改用头自己的上方向,免得打转。从外面看:一律照球心那个方向摆平,
	// 字与字的底线互相平行(与 board.js 的 uprightAt 同一式)
	vec3 f = mix(l, u_toBall.xyz, u_toBall.w), lv = normalize(vec3(0.0, 1.0, 0.0) - f * f.y), up0 = mix(lv, u_headUp, smoothstep(0.94, 0.985, abs(f.y)));
	vec3 right = cross(f, up0);
	right = normalize(right - l * dot(right, l));
	vec3 up = cross(right, l);
	far *= a_when.w;
	vec2 at = (a_put.xy + a_put.zw * q) * u_look.w * far;
	v_uv = (a_uv.xy + a_uv.zw * vec2(q.x, 1.0 - q.y)) / u_sheet;
	v_box = vec4((q - 0.5) * a_put.zw, a_put.zw * 0.5);
	v_ink = vec4(a_ink.rgb, a);
	if(a_uv.z <= 0.0){ v_uv.x = -1.0; }
	gl_Position = a <= 0.004 ? vec4(2.0, 2.0, 2.0, 1.0) : clipOf(u_headAt + l * far + right * at.x + up * at.y);
}`;
const FS = `${TAIL}
uniform sampler2D u_letters;
in vec2 v_uv;
in vec4 v_ink, v_box;
void main(){
	float a;
	if(v_uv.x < 0.0){
		// 字下的一小片底色:中间实、四边化开
		vec2 d = (v_box.zw - abs(v_box.xy)) / min(v_box.zw, vec2(16.0, 9.0));
		a = smoothstep(0.0, 0.85, d.x) * smoothstep(0.0, 0.85, d.y);
	}else{
		a = texture(u_letters, v_uv).r;
		a = clamp(a * 1.08, 0.0, 1.0);
	}
	a *= v_ink.a;
	if(a < 0.004){ discard; }
	o = vec4(v_ink.rgb * a, a);
}`;

export class Signs{
	constructor(shared, letters, { max = 1200, order = ORDER.word, pull = 0.975 } = {}){
		this.letters = letters;
		this.mine = letters.user(); this.draft = letters.user();      // 贴着的字、正在备的字各占各的格子
		this.got = [];
		this.pull = pull;
		this.max = max;
		this.u = { ...shared, u_time: { value: 0 }, u_sheet: { value: new THREE.Vector2(SHEET.wide, letters.tall) }, u_letters: { value: letters.texture } };
		this.material = paint(VS, FS, this.u, { side: THREE.DoubleSide });
		this.geometry = this.make(max);
		this.mesh = meshOf(this.geometry, this.material, order);
		this.shown = new Map();          // 哪块字、放在哪一侧 → { hit, t0, from, to }
		this.pad = [0, 0, 0];
		this.padScale = 1;
	}

	make(max){
		const g = new THREE.InstancedBufferGeometry();
		g.setIndex([0, 1, 2, 2, 1, 3]);
		this.buffer = new THREE.InstancedInterleavedBuffer(new Float32Array(max * STRIDE), STRIDE, 1).setUsage(THREE.DynamicDrawUsage);
		NAMES.forEach((k, i)=>g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
		g.instanceCount = 0;
		return g;
	}

	/** 换成新排的一批:没了的淡出,新来的淡入,原地没动的不闪 */
	show(hits, now){
		const next = new Map();
		hits.forEach((h)=>{
			const k = `${h.g.id}|${h.a}|${h.s}`, had = this.shown.get(k), level = had ? this.level(had, now) : 0;
			next.set(k, had && had.to === 1 ? { ...had, hit: h } : { hit: h, t0: now - level * FADE, from: 0, to: 1 });
		});
		this.shown.forEach((v, k)=>{ if(!next.has(k) && this.level(v, now) > 0.02){ next.set(k, v.to === 0 ? v : { hit: v.hit, t0: now - (1 - this.level(v, now)) * FADE, from: 1, to: 0 }); } });
		this.shown = next;
	}

	level(v, now){ const t = Math.min(1, Math.max(0, (now - v.t0) / FADE)); return v.from + (v.to - v.from) * t; }

	/** 这批字还缺哪些没写进字图:接着上回停下的那一处写,写到 until 为止,返回写完没有。备好的先占着格子;写不下的跳过去(名单从重到轻排着,丢的是最轻的) */
	ready(hits, until, clock){
		const { letters, draft } = this;
		if(this.list !== hits){ this.list = hits; this.next = 0; this.short = false; letters.release(draft); }
		const one = (t, run)=>{ const n = letters.made; if(!letters.cell(t, run, draft)){ this.short = true; } return letters.made === n || clock() <= until; };
		for(; this.next < hits.length; this.next += 1){
			const { runs, live } = hits[this.next].g;
			for(let r = 0; r < runs.length; r += 1){
				const { c } = letters.spell(runs[r]);
				for(let i = 0; i < c.length; i += 1){ if(!one(c[i], runs[r])){ return false; } }
				if(live && runs[r].num && !letters.digits(runs[r], one)){ return false; }      // 度数接着就要变:十个数字一次备齐
			}
		}
		return true;
	}

	// 这块字的格子都拿齐了才写:缺一个字也不写半截。most = 还能当场写几个新字
	take(runs, most){
		const { letters, mine, got } = this, from = letters.made;
		got.length = 0;
		for(let r = 0; r < runs.length; r += 1){
			const { c } = letters.spell(runs[r]);
			for(let i = 0; i < c.length; i += 1){ const cell = letters.cell(c[i], runs[r], mine, letters.made - from < most); if(!cell){ return false; } got.push(cell); }
		}
		return true;
	}

	/** 照 shown 重写整批。swap(g) = 这块字此刻的新内容(跟着时刻走的那一批用;没有 = 已经不在了) */
	write(swap){
		const { letters, got } = this, from = letters.made;
		let n = 0;
		this.shown.forEach((v)=>{ v.hit.g.runs.forEach((r)=>{ n += letters.spell(r).c.length + 2; }); });
		if(n > this.max){ this.max = Math.ceil(n * 1.3); const old = this.geometry; this.geometry = this.make(this.max); this.mesh.geometry = this.geometry; old.dispose(); }
		const f = this.buffer.array;
		let k = 0;
		const quad = (at, frame, x, y, w, h, cell, tone, alpha, v)=>{
			if(k + STRIDE > f.length){ return; }
			f[k] = at[0]; f[k + 1] = at[1]; f[k + 2] = at[2]; f[k + 3] = frame; f[k + 4] = x; f[k + 5] = y; f[k + 6] = w; f[k + 7] = h;
			if(cell){ f[k + 8] = cell.x; f[k + 9] = cell.y; f[k + 10] = cell.w; f[k + 11] = cell.h; } else { f[k + 8] = 0; f[k + 9] = 0; f[k + 10] = 0; f[k + 11] = 0; }
			f[k + 12] = tone[0]; f[k + 13] = tone[1]; f[k + 14] = tone[2]; f[k + 15] = alpha; f[k + 16] = v.t0; f[k + 17] = v.from; f[k + 18] = v.to; f[k + 19] = this.pull;
			k += STRIDE;
		};
		this.shown.forEach((v)=>{
			// 位置照此刻的;字的格子还没备齐(刚换了字号)就先照上一帧那几个字写,都没有才空着
			const { hit } = v, now = (swap && swap(hit.g)) || hit.g, was = v.last || hit.g, g = this.take(now.runs, swap ? SOME - (letters.made - from) : Infinity) ? now : (now !== was && this.take(was.runs, 0) ? was : null);
			if(!g){ return; }
			v.last = g;
			const at = now.at[Math.min(hit.a, now.at.length - 1)], spot = g.spots ? g.spots[Math.min(hit.s, g.spots.length - 1)] : null;
			const x0 = spot ? spot[0] * (g.w + g.gap) : 0, y0 = spot ? -spot[1] * (g.h + g.gap) : 0, a = g.alpha * hit.show;
			if(g.pad){ quad(at, g.frame, x0 - g.w - 7, y0 - g.h - 5, g.w * 2 + 14, g.h * 2 + 10, null, this.pad, a * g.pad * this.padScale, v); }
			let x = x0 - g.wide / 2, i = 0;
			g.runs.forEach((r)=>{
				const tone = r.tone || (r.tone = rgb(r.color)), y = y0 - (r.glyph ? r.px * 0.03 : 0), s = letters.spell(r), alpha = a * (r.alpha === undefined ? 1 : r.alpha);
				x += r.gap;
				s.x.forEach((d)=>{ const c = got[i]; i += 1; quad(at, g.frame, x + d * r.px - c.ox, y - c.ch / 2, c.cw, c.ch, c, tone, alpha, v); });
				x += s.w * r.px;
			});
		});
		letters.turnOver(this.mine);
		const count = k / STRIDE;
		this.geometry.instanceCount = count;
		this.mesh.visible = count > 0;
		this.buffer.clearUpdateRanges();
		if(count){ this.buffer.addUpdateRange(0, k); this.buffer.needsUpdate = true; }
	}

	clear(){ this.shown = new Map(); this.list = null; this.letters.release(this.mine); this.letters.release(this.draft); this.geometry.instanceCount = 0; this.mesh.visible = false; }

	dispose(){ this.geometry.dispose(); this.material.dispose(); }
}
