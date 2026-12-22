// 环境声:夜里站在草原上有很轻的风和几只虫;走进星空时换成低低的底音。全部现场合成,不带音频文件,
// 音量都压得很低(听得见安静),面板「显示」页可关。白天只有风。
import { safeLocalStorageSet } from '../../utils/safeStorage';
import '../questStorageKeys';

const KEY = 'horosa.quest.ambience.v1';
export function readAmbience(){ try{ return window.localStorage.getItem(KEY) !== '0'; }catch(e){ return true; } }
export function writeAmbience(on){ safeLocalStorageSet(KEY, on ? '1' : '0'); }

export const LEVEL = { wind: 0.045, insects: 0.010, space: 0.020 };
const level = (w)=>{ const top = w.reduce((m, v)=>Math.max(m, Math.abs(v)), 1e-6); return w.map((v)=>v * 0.8 / top); };      // 最响处 0.8:不爆音
const seq = (seed)=>{ let s = seed >>> 0; return ()=>{ s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; };

// 一段循环的风:白噪声滤成低频,首尾交叠接成一圈
export function windWave(rate, sec = 7){
	const n = Math.floor(rate * sec);
	const lap = Math.floor(rate * 0.8);
	const raw = new Float32Array(n + lap);
	const rnd = seq(11);
	let a = 0;
	let b = 0;
	for(let i = 0; i < raw.length; i += 1){
		a += ((rnd() * 2 - 1) - a) * 0.045;
		b += (a - b) * 0.09;
		raw[i] = b * 5;
	}
	const out = raw.slice(0, n);
	for(let i = 0; i < lap; i += 1){ const t = i / lap; out[i] = raw[i] * Math.sqrt(t) + raw[n + i] * Math.sqrt(1 - t); }
	return level(out);
}
// 一段循环的虫鸣:每声三下短促的高音,两只错开
export function insectWave(rate, sec = 6){
	const n = Math.floor(rate * sec);
	const out = new Float32Array(n);
	const rnd = seq(29);
	[[4350, 0.62, 0.0], [3920, 0.81, 0.27]].forEach(([hz, every, from])=>{
		for(let t = from; t < sec - 0.2; t += every * (0.92 + rnd() * 0.16)){
			const loud = 0.55 + rnd() * 0.45;
			for(let k = 0; k < 3; k += 1){
				const at = Math.floor((t + k * 0.034) * rate);
				const len = Math.floor(0.02 * rate);
				for(let i = 0; i < len && at + i < n; i += 1){ out[at + i] += Math.sin(2 * Math.PI * hz * i / rate) * Math.sin(Math.PI * i / len) ** 2 * loud * 0.5; }
			}
		}
	});
	return level(out);
}

//   context() = 音频上下文(与手势音效同一个;没有 = null)
export function createAmbience({ context, enabled = ()=>true }){
	let rig = null;
	let broken = false;
	const build = (c)=>{
		const loop = (wave, gain)=>{
			const buf = c.createBuffer(1, wave.length, c.sampleRate);
			buf.getChannelData(0).set(wave);
			const src = c.createBufferSource();
			src.buffer = buf;
			src.loop = true;
			const g = c.createGain();
			g.gain.value = 0;
			src.connect(g);
			g.connect(gain);
			src.start();
			return { src: [src], g };
		};
		const out = c.createGain();
		out.gain.value = 1;
		out.connect(c.destination);
		const space = c.createGain();
		space.gain.value = 0;
		space.connect(out);
		// 几个纯音差一点点频率,自己慢慢起伏
		const tones = [55, 82.4, 82.9, 110.3, 164.6].map((hz, i)=>{
			const o = c.createOscillator();
			const g = c.createGain();
			o.type = 'sine';
			o.frequency.value = hz;
			g.gain.value = [1, 0.6, 0.6, 0.35, 0.12][i];
			o.connect(g);
			g.connect(space);
			o.start();
			return o;
		});
		return { out, wind: loop(windWave(c.sampleRate), out), insects: loop(insectWave(c.sampleRate), out), space: { src: tones, g: space }, now: { wind: 0, insects: 0, space: 0 }, t: 0 };
	};
	return {
		// night 0–1 天多黑;ground 站在地面上;space 0–1 走进星空多少;on 画面正被看着
		tick(dt, { night = 0, ground = false, space = 0, on = true }){
			const want = !enabled() || !on ? { wind: 0, insects: 0, space: 0 } : {
				wind: ground ? LEVEL.wind * (1 - space) : 0,
				insects: ground ? LEVEL.insects * night * (1 - space) : 0,
				space: LEVEL.space * space,
			};
			if(!rig){
				if(broken || !(want.wind + want.insects + want.space > 0)){ return; }
				const c = context();
				if(!c || c.state === 'suspended' || !c.createBufferSource || !c.createBuffer){ return; }
				try{ rig = build(c); }catch(e){ broken = true; return; }
			}
			rig.t += dt;
			const gust = 0.72 + 0.28 * Math.sin(rig.t * 0.23) * Math.sin(rig.t * 0.071 + 1);       // 风一阵一阵
			Object.keys(want).forEach((k)=>{
				rig.now[k] += (want[k] - rig.now[k]) * (1 - Math.exp(-dt * 0.9));
				rig[k].g.gain.value = rig.now[k] * (k === 'wind' ? gust : 1);
			});
		},
		get levels(){ return rig ? { ...rig.now } : null; },
		dispose(){
			if(!rig){ return; }
			[rig.wind, rig.insects, rig.space].forEach((x)=>x.src.forEach((s)=>{ try{ s.stop(); s.disconnect(); }catch(e){ /* 已停 */ } }));
			try{ rig.out.disconnect(); }catch(e){ /* 已断 */ }
			rig = null;
		},
	};
}
