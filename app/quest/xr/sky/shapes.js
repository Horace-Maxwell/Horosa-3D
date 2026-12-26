// 沉浸里的天空 · 网格:天幕、银河球、四层山影、湖面、脚下的岸与草。纯数据(不碰显卡),尺寸单位米 / 弧度。
import { ridges, RIDGE_COUNT } from '../../../components/planetarium/sky/horizon';
import { premadeNoise } from './premade';

const TAU = Math.PI * 2;
export const SHORE = -0.0165;          // 对岸水边的高度(弧度,与主仓地面同值)
export const SECTORS = 12;             // 山影按方位切成几份:不在视野里的整份不画

function gridIndex(cols, rows){
	const out = new (cols * rows > 65535 ? Uint32Array : Uint16Array)((cols - 1) * (rows - 1) * 6);
	let k = 0;
	for(let j = 0; j + 1 < rows; j += 1){
		for(let i = 0; i + 1 < cols; i += 1){
			const a = j * cols + i, b = a + 1, c = a + cols, d = c + 1;
			out[k] = a; out[k + 1] = c; out[k + 2] = b; out[k + 3] = b; out[k + 4] = c; out[k + 5] = d;
			k += 6;
		}
	}
	return out;
}

// 天幕:列 = 离太阳的方位差(−180…180 度,太阳附近密),行 = 高度(平方分布,地平附近密;地平以下只留三行)
export function domeGrid(cols = 121, up = 56){
	const rows = up + 3, position = new Float32Array(cols * rows * 3);
	const alts = [-Math.PI / 2, -0.35, -0.02];
	for(let j = 0; j < up; j += 1){ const v = j / (up - 1); alts.push(v * v * Math.PI / 2); }
	for(let j = 0; j < rows; j += 1){
		for(let i = 0; i < cols; i += 1){
			const u = i / (cols - 1) * 2 - 1, az = Math.sign(u) * (Math.abs(u) ** 1.35) * Math.PI, k = (j * cols + i) * 3;
			position[k] = az; position[k + 1] = alts[j]; position[k + 2] = 0;
		}
	}
	return { position, index: gridIndex(cols, rows) };
}

// 银河:赤经一圈、赤纬从北到南;图的左边 = 赤经 90 度,赤经向左增加
export function milkyGrid(cols = 97, rows = 49){
	const position = new Float32Array(cols * rows * 3), uv = new Float32Array(cols * rows * 2);
	for(let j = 0; j < rows; j += 1){
		const dec = (0.5 - j / (rows - 1)) * Math.PI;
		for(let i = 0; i < cols; i += 1){
			const ra = i / (cols - 1) * TAU, k = j * cols + i;
			position[k * 3] = Math.cos(dec) * Math.cos(ra); position[k * 3 + 1] = Math.cos(dec) * Math.sin(ra); position[k * 3 + 2] = Math.sin(dec);
			uv[k * 2] = 0.25 - ra / TAU; uv[k * 2 + 1] = j / (rows - 1);
		}
	}
	return { position, uv, index: gridIndex(cols, rows) };
}

// 四层山影,按方位切成 SECTORS 份,一份 = 一次绘制(四层都在里头,近的在前:挡住的不用再上色)。每一列三个点:山脊、薄雾浮满的那一处、水边。
// 头显里一列原始数据只有半个像素宽:远山与近岭六个点取一个,林坡三取一,近树二取一 —— 树尖还看得出,三角形少一半多。
// position = (方位, 高度, 层 × 2 + 离山脊多深 0–1);near = 近的两层到哪儿为止(画得省时只画这两层)
const MIST = [1 / 17, 1 / 26, 1 / 60, 0], STEP = [6, 6, 3, 2];
export function ridgeStrips(data = ridges()){
	const per = RIDGE_COUNT / SECTORS, out = [];
	for(let s = 0; s < SECTORS; s += 1){
		const parts = [3, 2, 1, 0].map((layer)=>{
			const step = STEP[layer], from = s * per, to = (s + 1) * per, rows = layer === 3 ? 2 : 3, at = [];
			for(let k = Math.ceil(from / step) * step; k < to; k += step){ at.push(k); }
			// 两头落在同一列上,左右两份才接得严
			if(at[0] !== from){ at.unshift(from); }
			at.push(to);
			const cols = at.length, position = new Float32Array(cols * rows * 3), pick = (x)=>{ const a = Math.floor(x), f = x - a, h = (n)=>data[(n % RIDGE_COUNT) * 4 + layer]; return f ? h(a) * (1 - f) + h(a + 1) * f : h(a); };
			at.forEach((x, i)=>{
				const az = x / RIDGE_COUNT * TAU, top = pick(x), low = Math.max(SHORE, top - MIST[layer]);
				const put = (row, alt)=>{ const k = (row * cols + i) * 3; position[k] = az; position[k + 1] = alt; position[k + 2] = layer * 2 + (MIST[layer] ? Math.min(1, Math.max(0, (top - alt) / MIST[layer])) : 0); };
				put(0, Math.max(top, SHORE));
				if(rows === 3){ put(1, low); }
				put(rows - 1, SHORE - 0.004);
			});
			return { position, index: gridIndex(cols, rows), layer };
		});
		const total = parts.reduce((n, p)=>n + p.position.length, 0), position = new Float32Array(total), index = new Uint16Array(parts.reduce((n, p)=>n + p.index.length, 0));
		let v = 0, k = 0, near = 0;
		parts.forEach((p)=>{ position.set(p.position, v); for(let i = 0; i < p.index.length; i += 1){ index[k + i] = p.index[i] + v / 3; } v += p.position.length; k += p.index.length; if(p.layer === 2){ near = k; } });
		out.push({ position, index, near, az: (s + 0.5) / SECTORS * TAU, half: 0.5 / SECTORS * TAU });
	}
	return out;
}
export const RIDGE_TOP = 0.13;         // 最高的山脊也不超过(弧度):裁视锥用

// 湖面:以人为中心的圆盘,越远环越疏;最外一圈正好落在对岸水边
export function lakeDisc(drop, segs = 96){
	const far = drop / Math.tan(-SHORE), rings = [0];
	for(let r = 1.2; r < far; r *= 1.45){ rings.push(r); }
	rings.push(far);
	const cols = segs + 1, position = new Float32Array(cols * rings.length * 3);
	rings.forEach((r, j)=>{ for(let i = 0; i < cols; i += 1){ const a = i / segs * TAU, k = (j * cols + i) * 3; position[k] = Math.sin(a) * r; position[k + 1] = 0; position[k + 2] = -Math.cos(a) * r; } });
	return { position, index: gridIndex(cols, rings.length), far };
}

export function sequence(seed){
	let s = seed >>> 0;
	return ()=>{ s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}
// 绕一圈接得上的小起伏(几个正弦叠起来)
function wobble(seed){
	const rnd = sequence(seed), w = [2, 3, 5, 8, 13].map((n)=>[n, rnd() * TAU, (0.4 + rnd() * 0.6) / Math.sqrt(n)]);
	return (a)=>w.reduce((s, [n, p, k])=>s + Math.sin(a * n + p) * k, 0) / 2.2;
}

// 脚下这块岸:中间平(真的地板高度),边缘不齐地沉进水里。朝北(湖最开阔的一面)短一些,背后长一些
export const SHORE_R = 3.1;
const edge = wobble(7), lump = wobble(23);
export function shoreRadius(a){ return SHORE_R * (1 + 0.16 * edge(a) - 0.18 * Math.cos(a)); }
export function shoreHeight(r, a, drop){
	const R = shoreRadius(a), k = Math.max(0, (r / R - 0.62) / 0.55);
	const flat = r < 1.1 ? 0 : 0.035 * Math.min(1, (r - 1.1) / 0.8) * (0.5 + 0.5 * lump(a * 2 + r));
	return flat - (drop + 0.12) * Math.min(1.25, k * k * (1.7 - 0.6 * Math.min(1, k)));
}
export function shoreDisc(drop, segs = 72){
	const rings = [0, 0.35, 0.7, 1.05, 1.4, 1.75, 2.05, 2.3, 2.55, 2.8, 3.05, 3.3, 3.55, 3.85, 4.2, 4.6];
	const cols = segs + 1, position = new Float32Array(cols * rings.length * 3);
	rings.forEach((r, j)=>{ for(let i = 0; i < cols; i += 1){ const a = (i % segs) / segs * TAU, k = (j * cols + i) * 3; position[k] = Math.sin(a) * r; position[k + 1] = shoreHeight(r, a, drop); position[k + 2] = -Math.cos(a) * r; } });
	return { position, index: gridIndex(cols, rings.length) };
}

// 草与芦苇:每丛十几根,一根 = 几节收尖的窄片。color = (往哪边弯, 离地多高, 深浅, 相位)
export function reeds(drop, { tufts = 420, seed = 20261222 } = {}){
	const rnd = sequence(seed), position = [], color = [], index = [];
	for(let t = 0; t < tufts; t += 1){
		const a = rnd() * TAU, R = shoreRadius(a), r = 1.2 + (R * 1.08 - 1.2) * Math.pow(rnd(), 0.62), rim = r / R, tall = rim > 0.86 && rnd() < 0.55;
		const cx = Math.sin(a) * r, cz = -Math.cos(a) * r, y0 = shoreHeight(r, a, drop);
		if(y0 < -drop - 0.03){ continue; }
		const big = tall ? 1.9 + rnd() * 1.5 : 0.5 + rnd() * 0.7, tone = rnd(), n = tall ? 7 : 15;
		for(let b = 0; b < n; b += 1){
			const lean = rnd() * TAU, out = (0.02 + rnd() * 0.07) * Math.min(1.4, big), high = (0.09 + rnd() * 0.17) * big, wide = (0.0022 + rnd() * 0.0022) * (tall ? 1.7 : 1), bend = high * (tall ? 0.12 + rnd() * 0.3 : 0.25 + rnd() * 0.75);
			const bx = cx + Math.cos(lean) * out, bz = cz + Math.sin(lean) * out, sx = -Math.sin(lean) * wide, sz = Math.cos(lean) * wide, base = position.length / 3, shade = 0.35 * tone + 0.65 * rnd(), phase = rnd();
			[[0, 1], [0.45, 0.85], [0.8, 0.5], [1, 0]].forEach(([h, w])=>{
				const x = bx + Math.cos(lean) * bend * h * h, z = bz + Math.sin(lean) * bend * h * h, y = y0 + high * h * (1 - 0.12 * h);
				if(w > 0){ position.push(x - sx * w, y, z - sz * w, x + sx * w, y, z + sz * w); color.push(lean / TAU, h, shade, phase, lean / TAU, h, shade, phase); }
				else { position.push(x, y, z); color.push(lean / TAU, h, shade, phase); }
			});
			index.push(base, base + 1, base + 2, base + 2, base + 1, base + 3, base + 2, base + 3, base + 4, base + 4, base + 3, base + 5, base + 4, base + 5, base + 6);
		}
	}
	return { position: new Float32Array(position), color: new Float32Array(color), index: new Uint32Array(index) };
}

// 水纹与草皮用的一张可平铺的噪声:红绿 = 波的两个方向,蓝 = 斑驳。装配站点时算好了的直接用(premade.js)
export const noiseTile = ()=>premadeNoise() || makeNoise();
export function makeNoise(size = 256, seed = 5){
	const rnd = sequence(seed), out = new Uint8Array(size * size * 4);
	const layer = (n)=>{ const v = Float32Array.from({ length: n * n }, rnd); return (x, y)=>{ const p = x * n, q = y * n, i = Math.floor(p), j = Math.floor(q), f = p - i, g = q - j, a = f * f * (3 - 2 * f), b = g * g * (3 - 2 * g), at = (m, k)=>v[((k + n) % n) * n + ((m + n) % n)]; return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b; }; };
	const sets = [[4, 9, 21], [5, 11, 23], [6, 17, 43]].map((ns)=>ns.map(layer));
	for(let y = 0; y < size; y += 1){
		for(let x = 0; x < size; x += 1){
			const k = (y * size + x) * 4;
			sets.forEach((s, c)=>{ out[k + c] = Math.round(255 * Math.min(1, Math.max(0, s[0](x / size, y / size) * 0.5 + s[1](x / size, y / size) * 0.32 + s[2](x / size, y / size) * 0.18))); });
			out[k + 3] = 255;
		}
	}
	return out;
}
