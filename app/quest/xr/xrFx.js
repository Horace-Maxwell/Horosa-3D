// 手势的声光反馈(两种引擎共用的计算;画法各引擎自己做)。空手没有震动,按下去得看得见、听得见才知道「捏到了」:
//   · 音效:WebAudio 当场合成几声短音,不带音频文件、不联网;面板「显示」页可关(存在头显本机)
//   · 捏合闪光:捏下去那一刻,拇指与食指尖之间亮一下、往外扩着淡掉
//   · 指尖星尘:食指尖挥得快时拖出一串金色小光点,很快淡掉
//   · 防晕暗角:站在球心、天空在连续转(拖、甩、摇杆平滑转、高倍速播放)时视野四周压暗,停下就淡出
import '../questStorageKeys';
import { safeLocalStorageSet } from '../../utils/safeStorage';

// —— 音效开关 ——
export const SOUND_KEY = 'horosa.quest.xrSound.v1';
export function readSoundPref(){
	try{
		return window.localStorage.getItem(SOUND_KEY) !== '0';
	}catch(e){
		return true;
	}
}
export function writeSoundPref(on){
	safeLocalStorageSet(SOUND_KEY, on ? '1' : '0');   // 存不了就只这一次生效
}

// —— 音效 ——
// 每声由一两个正弦音组成:f 起始频率、f2 结束频率(滑音)、t 长度(秒)、g 音量、at 延后(秒)
export const TONES = {
	pinch: [{ f: 1318.5, f2: 1568, t: 0.07, g: 0.05 }],
	select: [{ f: 1046.5, t: 0.09, g: 0.04 }, { f: 1568, t: 0.14, g: 0.03, at: 0.05 }],
	snap: [{ f: 784, t: 0.05, g: 0.045 }],
	zoomIn: [{ f: 880, f2: 1174.7, t: 0.08, g: 0.04 }],
	zoomOut: [{ f: 1174.7, f2: 880, t: 0.08, g: 0.04 }],
	toggle: [{ f: 659.3, t: 0.06, g: 0.04 }, { f: 987.8, t: 0.09, g: 0.04, at: 0.06 }],
	play: [{ f: 523.3, t: 0.07, g: 0.04 }, { f: 784, t: 0.1, g: 0.04, at: 0.06 }],
	pause: [{ f: 784, t: 0.07, g: 0.04 }, { f: 523.3, t: 0.1, g: 0.04, at: 0.06 }],
	grab: [{ f: 523.3, f2: 1568, t: 0.22, g: 0.05 }, { f: 2093, t: 0.18, g: 0.02, at: 0.16 }],   // 摘下一颗星:往上一滑
	drop: [{ f: 1568, f2: 523.3, t: 0.3, g: 0.04 }],                                              // 放回天上:往下一滑
	tick: [{ f: 1975.5, t: 0.025, g: 0.03 }],                                                     // 拖太阳每过一个整点 / 拖月亮每过一天
};

// 描星宿:每连对一段升一个音(五声音阶 C D E G A,一轮五段升八度);连完奏一个和弦
const PENTA = [0, 2, 4, 7, 9];
export const TRACE_BASE_HZ = 523.25;
export function traceNote(step){
	const i = Math.max(0, Math.floor(Number(step) || 0));
	const oct = Math.min(2, Math.floor(i / PENTA.length));
	return TRACE_BASE_HZ * Math.pow(2, (PENTA[i % PENTA.length] + 12 * oct) / 12);
}

// 拨响相位线:按开普勒《世界的和谐》的弦长分法 —— 相位把整圈分成 a 与 360 − a,剩下那段弦与整弦之比就是音程:
// 对冲 1/2 → 八度、三分 2/3 → 纯五度、四分 3/4 → 纯四度、六合 5/6 → 小三度、合相 → 同音
export const STRING_BASE_HZ = 196;   // 拨弦的底音(G3);相位那一声 = 底音 × aspectRatio
export function aspectRatio(asp){
	const a = Math.abs(Number(asp) || 0) % 360;
	const k = Math.min(a, 360 - a);
	return 360 / (360 - k);
}

// 拨弦(Karplus–Strong):一段噪声在延迟环里反复平均,就是一根拨响后慢慢静下来的弦。返回 Float32Array(-1 ~ 1)
export function pluckSamples(freq, rate, seconds = 1.4, rand = Math.random){
	const n = Math.max(2, Math.round(rate / Math.max(20, freq)));
	const len = Math.max(n, Math.round(rate * seconds));
	const out = new Float32Array(len);
	const ring = new Float32Array(n);
	for(let i = 0; i < n; i += 1){ ring[i] = rand() * 2 - 1; }
	let j = 0;
	let peak = 1e-9;
	for(let i = 0; i < len; i += 1){
		const a = ring[j];
		const nx = j + 1 < n ? j + 1 : 0;
		ring[j] = (a + ring[nx]) * 0.4985;
		out[i] = a;
		if(Math.abs(a) > peak){ peak = Math.abs(a); }
		j = nx;
	}
	const fade = Math.min(len, Math.round(rate * 0.05));   // 尾巴淡出,不咔哒
	for(let i = 0; i < len; i += 1){
		const k = i >= len - fade ? (len - i) / fade : 1;
		out[i] = out[i] / peak * k;
	}
	return out;
}
const MIN_GAP_S = 0.05;   // 同一声连着响:隔不到这么久的只响一次(两只手同时捏、一帧里来两下)

// enabled() 每次响之前现读(面板上关掉立刻生效);makeContext 给单测换掉
export function createSounds({ enabled = ()=>true, makeContext = null } = {}){
	let ctx = null;
	let broken = false;
	const lastAt = {};
	const strings = new Map();   // 拨弦的波形按频率缓存(同一根弦再拨不再重算)
	const make = makeContext || (()=>{
		const AC = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null;
		return AC ? new AC() : null;
	});
	const ensure = ()=>{
		if(ctx || broken){
			return ctx;
		}
		try{
			ctx = make();
		}catch(e){
			ctx = null;
		}
		if(!ctx){
			broken = true;   // 没有 WebAudio:以后不再试
		}
		return ctx;
	};
	return {
		// 进沉浸那一下(点按钮的用户手势里)先建好:之后在头显里响就不会被自动播放策略拦
		prime(){
			const c = ensure();
			if(c && c.state === 'suspended' && typeof c.resume === 'function'){
				c.resume().catch(()=>{});
			}
		},
		play(kind){
			const spec = TONES[kind];
			if(!spec || !enabled()){
				return false;
			}
			const c = ensure();
			if(!c){
				return false;
			}
			const t0 = c.currentTime || 0;
			if(lastAt[kind] !== undefined && t0 - lastAt[kind] < MIN_GAP_S){
				return false;
			}
			lastAt[kind] = t0;
			try{
				if(c.state === 'suspended' && typeof c.resume === 'function'){ c.resume().catch(()=>{}); }
				spec.forEach((n)=>{
					const at = t0 + (n.at || 0);
					const osc = c.createOscillator();
					const gain = c.createGain();
					osc.type = 'sine';
					osc.frequency.setValueAtTime(n.f, at);
					if(n.f2){ osc.frequency.exponentialRampToValueAtTime(n.f2, at + n.t); }
					gain.gain.setValueAtTime(0.0001, at);
					gain.gain.exponentialRampToValueAtTime(n.g, at + 0.006);
					gain.gain.exponentialRampToValueAtTime(0.0001, at + n.t);
					osc.connect(gain);
					gain.connect(c.destination);
					osc.start(at);
					osc.stop(at + n.t + 0.02);
				});
				return true;
			}catch(e){
				return false;
			}
		},
		// 一声钟音(描星宿):基音加一个钟的泛音(2.76 倍),慢慢衰减
		note(f, { g = 0.05, t = 0.7, at = 0 } = {}){
			if(!enabled() || !(f > 0)){
				return false;
			}
			const c = ensure();
			if(!c){
				return false;
			}
			try{
				if(c.state === 'suspended' && typeof c.resume === 'function'){ c.resume().catch(()=>{}); }
				const t0 = (c.currentTime || 0) + at;
				[[f, g], [f * 2.76, g * 0.25]].forEach(([hz, amp])=>{
					const osc = c.createOscillator();
					const gain = c.createGain();
					osc.type = 'sine';
					osc.frequency.setValueAtTime(hz, t0);
					gain.gain.setValueAtTime(0.0001, t0);
					gain.gain.exponentialRampToValueAtTime(amp, t0 + 0.01);
					gain.gain.exponentialRampToValueAtTime(0.0001, t0 + t);
					osc.connect(gain);
					gain.connect(c.destination);
					osc.start(t0);
					osc.stop(t0 + t + 0.02);
				});
				return true;
			}catch(e){
				return false;
			}
		},
		// 拨弦(相位线):freqs 几根弦一起拨,前后错开一点像扫弦;key 相同的隔不到 MIN_GAP_S 只响一次
		strum(freqs, key = ''){
			if(!enabled() || !freqs || !freqs.length){
				return false;
			}
			const c = ensure();
			if(!c || typeof c.createBuffer !== 'function' || typeof c.createBufferSource !== 'function'){
				return false;
			}
			const t0 = c.currentTime || 0;
			const k = `strum:${key}`;
			if(lastAt[k] !== undefined && t0 - lastAt[k] < MIN_GAP_S){
				return false;
			}
			lastAt[k] = t0;
			try{
				if(c.state === 'suspended' && typeof c.resume === 'function'){ c.resume().catch(()=>{}); }
				const rate = c.sampleRate || 48000;
				freqs.forEach((hz, i)=>{
					const id = `${Math.round(hz * 10)}@${rate}`;
					let buf = strings.get(id);
					if(!buf){
						const data = pluckSamples(hz, rate);
						buf = c.createBuffer(1, data.length, rate);
						if(typeof buf.copyToChannel === 'function'){ buf.copyToChannel(data, 0); }else{ buf.getChannelData(0).set(data); }
						strings.set(id, buf);
					}
					const src = c.createBufferSource();
					const gain = c.createGain();
					src.buffer = buf;
					gain.gain.setValueAtTime(0.09, t0);
					src.connect(gain);
					gain.connect(c.destination);
					src.start(t0 + i * 0.018);
				});
				return true;
			}catch(e){
				return false;
			}
		},
		dispose(){
			const c = ctx;
			ctx = null;
			broken = true;
			strings.clear();
			if(c && typeof c.close === 'function'){
				c.close().catch(()=>{});
			}
		},
	};
}

// —— 捏合闪光 ——
// 返回 { start(), step(dt) → { on, scale, alpha } }:捏下去起一次,FLASH_S 秒里从 1 倍扩到 FLASH_GROW 倍、透明度从 FLASH_ALPHA 淡到 0
export const FLASH_S = 0.28;
export const FLASH_GROW = 2.6;
export const FLASH_ALPHA = 0.9;
export function createFlash(){
	let t = -1;
	const out = { on: false, scale: 1, alpha: 0 };
	return {
		start(){ t = 0; },
		step(dt){
			if(t < 0){
				out.on = false;
				return out;
			}
			t += Math.max(0, dt || 0);
			const k = Math.min(1, t / FLASH_S);
			out.on = k < 1;
			out.scale = 1 + (FLASH_GROW - 1) * (1 - (1 - k) * (1 - k));   // 先快后慢地扩
			out.alpha = FLASH_ALPHA * (1 - k);
			if(!out.on){ t = -1; }
			return out;
		},
	};
}

// —— 指尖星尘 ——
// 指尖速度(米 / 秒)→ 每秒撒多少颗:手慢(指着星、点按钮)时不撒,挥起来才有
export const DUST_MIN_SPEED = 0.35;
export const DUST_MAX_RATE = 70;
export const DUST_LIFE = 0.55;
export const dustRate = (speed)=>(!(speed > DUST_MIN_SPEED) ? 0 : Math.min(DUST_MAX_RATE, (speed - DUST_MIN_SPEED) * 110));

// 一只手的光点池(three 用;Babylon 用自带的粒子系统,只借 dustRate)。
// step(dt, tip) → 有没有活着的点;tip = 食指尖位置(没追踪到 = null)。pos / life 直接交给顶点缓冲
export function createDust(cap = 36, rand = Math.random){
	const pos = new Float32Array(cap * 3);
	const life = new Float32Array(cap);
	let next = 0;
	let acc = 0;
	let prev = null;
	let speed = 0;
	const last = { x: 0, y: 0, z: 0 };   // 上一帧指尖(逐帧复用,不新建)
	const keep = (p)=>{ last.x = p.x; last.y = p.y; last.z = p.z; prev = last; };
	return {
		pos,
		life,
		cap,
		get speed(){ return speed; },
		step(dt, tip){
			const d = Math.max(0, Math.min(0.1, dt || 0));
			let alive = false;
			for(let i = 0; i < cap; i += 1){
				if(life[i] > 0){
					life[i] = Math.max(0, life[i] - d / DUST_LIFE);
					pos[i * 3 + 1] -= d * 0.02;   // 慢慢往下飘一点
					alive = alive || life[i] > 0;
				}
			}
			if(!tip || !(d > 0)){
				if(tip){ keep(tip); }else{ prev = null; }
				acc = 0;
				speed = 0;
				return alive;
			}
			if(prev){
				const v = Math.hypot(tip.x - prev.x, tip.y - prev.y, tip.z - prev.z) / d;
				speed += (v - speed) * (1 - Math.exp(-d / 0.06));
			}
			acc += dustRate(speed) * d;
			const n = Math.floor(acc);
			acc -= n;
			for(let j = 0; j < n; j += 1){
				// 沿这一帧指尖走过的线段撒开,别全堆在一点
				const f = prev ? (j + rand()) / n : 1;
				const base = prev
					? { x: prev.x + (tip.x - prev.x) * f, y: prev.y + (tip.y - prev.y) * f, z: prev.z + (tip.z - prev.z) * f }
					: tip;
				const i = next;
				next = (next + 1) % cap;
				pos[i * 3] = base.x + (rand() - 0.5) * 0.008;
				pos[i * 3 + 1] = base.y + (rand() - 0.5) * 0.008;
				pos[i * 3 + 2] = base.z + (rand() - 0.5) * 0.008;
				life[i] = 0.6 + 0.4 * rand();
				alive = true;
			}
			keep(tip);
			return alive;
		},
		clear(){
			life.fill(0);
			prev = null;
			acc = 0;
			speed = 0;
		},
	};
}

// —— 防晕暗角 ——
// 站在球心时天空绕人转得越快,四周压得越暗(人没动、眼里的世界在转最容易晕)。分段转身一步到位,不算;
// 从外面看天球是个摆在面前的物件,转它不晕,也不算。rate = 这一帧天空转了多少(弧度)/ dt
export const VIGNETTE_FROM = 0.25;   // 弧度 / 秒:慢于这个不压
export const VIGNETTE_FULL = 1.2;    // 快于这个压到最暗
export const VIGNETTE_MAX = 0.85;
export function createVignette({ rise = 0.12, fall = 0.35 } = {}){
	let level = 0;
	return {
		get level(){ return level; },
		step(dt, rate, inside = true){
			const d = Math.max(0, Math.min(0.1, dt || 0));
			const r = inside && Number.isFinite(rate) ? Math.abs(rate) : 0;
			const target = VIGNETTE_MAX * Math.min(1, Math.max(0, (r - VIGNETTE_FROM) / (VIGNETTE_FULL - VIGNETTE_FROM)));
			const tau = target > level ? rise : fall;
			level += (target - level) * (d > 0 ? 1 - Math.exp(-d / tau) : 0);
			if(level < 0.003 && target === 0){ level = 0; }
			return level;
		},
	};
}

// 暗角贴图:中间透明、往外渐黑(圆;size 像素见方)。inner / outer 是半径占半边长的比例
export function drawVignette(g, size, { inner = 0.42, outer = 0.92 } = {}){
	const c = size / 2;
	g.clearRect(0, 0, size, size);
	const grad = g.createRadialGradient(c, c, c * inner, c, c, c * outer);
	grad.addColorStop(0, 'rgba(0,0,0,0)');
	grad.addColorStop(0.6, 'rgba(0,0,0,0.75)');
	grad.addColorStop(1, 'rgba(0,0,0,1)');
	g.fillStyle = grad;
	g.fillRect(0, 0, size, size);
}

// 闪光 / 星尘的小圆点贴图:中心亮、边缘透明(白色,颜色由材质给)
export function drawGlow(g, size){
	const c = size / 2;
	g.clearRect(0, 0, size, size);
	const grad = g.createRadialGradient(c, c, 0, c, c, c);
	grad.addColorStop(0, 'rgba(255,255,255,1)');
	grad.addColorStop(0.35, 'rgba(255,255,255,0.55)');
	grad.addColorStop(1, 'rgba(255,255,255,0)');
	g.fillStyle = grad;
	g.fillRect(0, 0, size, size);
}

// 一圈闪光环贴图(捏合闪光用):细亮环 + 中心一点
export function drawRing(g, size){
	const c = size / 2;
	g.clearRect(0, 0, size, size);
	const ring = g.createRadialGradient(c, c, c * 0.55, c, c, c * 0.98);
	ring.addColorStop(0, 'rgba(255,255,255,0)');
	ring.addColorStop(0.5, 'rgba(255,255,255,1)');
	ring.addColorStop(1, 'rgba(255,255,255,0)');
	g.fillStyle = ring;
	g.fillRect(0, 0, size, size);
	const dot = g.createRadialGradient(c, c, 0, c, c, c * 0.3);
	dot.addColorStop(0, 'rgba(255,255,255,0.9)');
	dot.addColorStop(1, 'rgba(255,255,255,0)');
	g.fillStyle = dot;
	g.fillRect(0, 0, size, size);
}
