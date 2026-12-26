// 浑天仪(立体)的字图:写出来的每一块字,贴的都得是它自己的字 —— 每种图层搭配 × 字号 × 语言,停着、播放、放大镜扫过去、当场换设置都问一遍;
// 排字每回都排得完,字图写不满,写新字有个头。
import * as THREE from 'three';
import { loadCatalog } from './helpers/skyWorld';
import { ballWorld, paperPens } from './helpers/ballWorld';
import { LAYER_ROWS, LAYER_SETS, layersOfSet } from '../../components/astro3d/skyball/settings';
import { fontOf } from '../xr/skyball/letters';
import { setLang } from '../questI18n';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);
	return m.exports;
});
jest.mock('../../services/planetarium', ()=>({ fetchPlanetariumState: jest.fn(()=>new Promise(()=>{})), fetchPlanetariumEphemeris: jest.fn(()=>new Promise(()=>{})) }));

const ALL = LAYER_ROWS.reduce((m, r)=>({ ...m, [r.key]: true }), {});
const SETS = LAYER_SETS.map((s)=>[s.key, layersOfSet(s.key)]).concat([['all', ALL]]);
const SIZES = [0.85, 1, 1.25, 1.5], LANGS = ['zh', 'en'];
const INK_MS = 0.15;                // 写一个新字花的时间:钟只在写字时走,每回跑出来都一样

let catalog, pens, clock, time, inked;
beforeAll(async ()=>{ catalog = await loadCatalog(); });
beforeEach(()=>{ localStorage.clear(); setLang('zh'); pens = paperPens(); time = 0; inked = 0; clock = jest.spyOn(performance, 'now').mockImplementation(()=>time); });
afterEach(()=>{ clock.mockRestore(); pens.mockRestore(); setLang('en'); });

// 一台浑天仪 + 一本账:字图上哪一块此刻写着什么字、哪种字体
function bench(o){
	const spots = new Map();
	const w = ballWorld(THREE, catalog, { ...o, prepare(arm){
		const { letters } = arm, { ctx } = letters, up = letters.upload.bind(letters);
		let last = null;
		ctx.fillText = (t)=>{ last = [`${t}`, ctx.font]; time += INK_MS; inked += 1; };
		letters.upload = (data, cw, ch, x, y)=>{
			if(x + cw > letters.texture.image.width || y + ch > letters.tall){ throw new Error('写到图外面去了'); }
			spots.forEach((s, k)=>{ if(s.x < x + cw && x < s.x + s.w && s.y < y + ch && y < s.y + s.h){ spots.delete(k); } });
			spots.set(`${x}|${y}`, { x, y, w: cw, h: ch, t: last[0], font: last[1] });
			up(data, cw, ch, x, y);
		};
	} });
	const { arm, ctx } = w;
	// 贴出来的一批字,按字图上那几块此刻写着什么念出来
	const read = (signs)=>{
		const got = [], f = signs.buffer.array;
		for(let i = 0; i < signs.geometry.instanceCount; i += 1){
			const x = f[i * 20 + 8], y = f[i * 20 + 9], cw = f[i * 20 + 10], ch = f[i * 20 + 11], s = spots.get(`${x - 1}|${y - 1}`);
			if(cw > 0){ got.push(s && x + cw < s.x + s.w && y + ch < s.y + s.h ? `${s.font}|${s.t}` : '?'); }      // 贴的比写的小一圈:取样蹭不到旁边
		}
		return got;
	};
	// 每回写完一批:照名单抄下该是哪些字,也抄下当时贴的是哪些
	const lists = new Map(), batches = [arm.fixed, arm.moving, arm.inLens];
	const note = (signs, swap)=>{ const want = []; signs.shown.forEach((v)=>{ const g = (swap && swap(v.hit.g)) || v.hit.g; g.runs.forEach((r)=>(r.glyph ? [r.t] : Array.from(`${r.t}`)).forEach((c)=>{ if(c.trim()){ want.push(`${fontOf(r)}|${c}`); } })); }); lists.set(signs, { want, got: read(signs) }); };
	batches.forEach((signs)=>{ const { write } = signs; note(signs, signs === arm.moving ? (g)=>arm.moved.get(g.id) : null); signs.write = function(swap){ write.call(this, swap); note(this, swap); }; });
	const differ = (want, got)=>(want.length === got.length ? want.map((x, i)=>[x, got[i]]).filter(([m, n])=>m !== n) : [[`该写 ${want.length} 个字`, `贴了 ${got.length} 个`]]);
	// 该写的一个不少、一个不错;steady = 正换着设置,只问贴着的有没有被别的字盖掉
	const check = (steady = false)=>[].concat(...batches.map((x)=>(x.geometry.instanceCount ? differ(lists.get(x)[steady ? 'got' : 'want'], read(x)) : []))).slice(0, 4);
	// 走一帧;zoom > 1 = 开着放大镜,朝 az 度看
	const go = (dt = 1 / 72, { zoom = 1, az = 0, alt = 25 } = {})=>{
		const D = Math.PI / 180, dir = { x: Math.cos(alt * D) * Math.sin(az * D), y: Math.sin(alt * D), z: -Math.cos(alt * D) * Math.cos(az * D) }, was = inked;
		ctx.lens = zoom; ctx.gaze = dir;
		w.step(dt); arm.layoutLens(ctx.now, zoom > 1.04 ? dir : null);
		return inked - was;
	};
	const full = ()=>{ let area = 0; spots.forEach((s)=>{ area += s.w * s.h; }); return area / (arm.letters.texture.image.width * arm.letters.tall); };
	return { ...w, go, check, full, spots };
}
const run = (b, n, o, each)=>{ let most = 0; for(let i = 0; i < n; i += 1){ most = Math.max(most, b.go(1 / 72, typeof o === 'function' ? o(i) : o)); if(each){ each(i); } } return most; };

describe.each(LANGS)('%s:每种搭配 × 字号', (lang)=>{
	test.each(SETS)('%s', (name, layers)=>{
		setLang(lang);
		SIZES.forEach((textSize)=>[true, false].forEach((inside)=>{
			const tag = `${name} ${textSize} ${inside ? '里' : '外'}`, b = bench({ inside, layers, set: { textSize, speed: 'two' } }), { e, arm } = b;
			expect([tag, '进来', b.check()]).toEqual([tag, '进来', []]);
			// 播放四秒半 = 九小时:天转了小半圈,排了十几回
			e.playing = true;
			const laid = arm.stats.layout, bad = [];
			let late = 0;
			run(b, 324, {}, (i)=>{ if(i % 18 === 0 && !bad.length){ bad.push(...b.check()); } if(i === 216){ late = inked; } });
			expect([tag, '播放', bad]).toEqual([tag, '播放', []]);
			expect(arm.stats.layout - laid).toBeGreaterThan(10);
			expect(inked - late).toBeLessThan(inside ? 160 : 110);      // 该写的字有数:越往后越没有新字
			if(inside){
				// 开着放大镜边放边扫一圈
				const seen = arm.inLens.geometry;
				[2, 8].forEach((zoom)=>{ let some = 0; run(b, 90, (i)=>({ zoom, az: i * 4, alt: 20 + (i % 40) }), (i)=>{ some += seen.instanceCount > 0 ? 1 : 0; if(i % 12 === 0 && !bad.length){ bad.push(...b.check()); } }); expect([tag, zoom, some > 0]).toEqual([tag, zoom, true]); });
				expect([tag, '放大镜', bad]).toEqual([tag, '放大镜', []]);
			}
			b.close();
		}));
	});
});

describe('当场换设置', ()=>{
	const settle = (b, tag)=>{ const was = b.arm.stats.layout, bad = [], most = run(b, 72, {}, ()=>{ if(!bad.length){ bad.push(...b.check(true)); } }); expect([tag, bad]).toEqual([tag, []]); expect([tag, b.arm.stats.layout > was]).toEqual([tag, true]); expect([tag, b.check()]).toEqual([tag, []]); return most; };
	test('字号、搭配、语言来回换:一秒之内都排好,旧字号的字一个不剩,一帧不会写一大把字', ()=>{
		const b = bench({}), { e, arm } = b;
		let most = 0;
		LANGS.concat(LANGS).forEach((lang)=>{
			setLang(lang); arm.relabel(); most = Math.max(most, settle(b, lang));
			SIZES.concat([1]).forEach((textSize)=>SETS.concat([['full', layersOfSet('full')]]).forEach(([name, layers])=>{
				e.setSettings({ ...e.set, textSize, layers: { ...layers } });
				most = Math.max(most, settle(b, `${lang} ${textSize} ${name}`));
				const px = new Set(); arm.fixed.shown.forEach((v)=>{ if(v.to === 1){ v.hit.g.runs.forEach((r)=>px.add(r.px)); } });
				px.forEach((p)=>expect(p).toBeGreaterThanOrEqual(10.5 * textSize - 0.3));
			}));
		});
		expect(most).toBeLessThanOrEqual(18);
		b.close();
	});
	test('最大的字号下关掉宿带与地平环:它们的字一秒内就没了', ()=>{
		const b = bench({ set: { textSize: 1.5 } }), { e, arm } = b, left = ()=>Array.from(arm.fixed.shown.values()).filter((v)=>v.to === 1 && /^[mw]/.test(v.hit.g.id) && !/^md/.test(v.hit.g.id)).length;
		expect(left()).toBeGreaterThan(20);
		e.setSettings({ ...e.set, layers: { ...e.set.layers, mansions: false, horizon: false } });
		settle(b, '关'); expect(left()).toBe(0);
		b.close();
	});
	test('最挤的一种(全开、最大的字、开着放大镜):正写着的几批字占不到字图的一多半', ()=>{
		LANGS.forEach((lang)=>{
			setLang(lang);
			const b = bench({ layers: ALL, set: { textSize: 1.5, speed: 'two' } });
			b.e.playing = true;
			run(b, 240, (i)=>({ zoom: 8, az: i * 1.5 }));
			expect(b.check()).toEqual([]);
			const { letters } = b.arm;
			letters.sweep();
			expect(letters.used()).toBeLessThan(0.65);
			b.close();
		});
	});
});
