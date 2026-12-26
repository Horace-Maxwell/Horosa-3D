// 大东西一帧只交给显卡一小段:行星的高清表面图、星座图像、深空照片、放大镜才用的四十万颗暗星。
// 平面页面偶尔慢半拍看不出来;头显里一帧超过十几毫秒,整个世界就抖一下。
import * as THREE from 'three';
import { TextureStore } from '../../../components/planetarium/sky/gl';

const TILE = 1024;
const STRIP = 1024 * 1024;               // 贴图一帧交多少字节
const CHUNK = 768 * 1024;                // 顶点一帧交多少字节
export const AGAIN = [5000, 10000, 20000, 40000, 60000];      // 没取到:隔多久再要一回(毫秒);断网几秒不该让一张图缺到底
const bitmap = (url)=>fetch(url).then((r)=>{ if(!r.ok){ throw Object.assign(new Error(url), { gone: r.status === 404 }); } return r.blob(); }).then((b)=>createImageBitmap(b, { premultiplyAlpha: 'none' }));

// 与主仓的贴图仓库同样的取法、同样的淘汰,只是解码不占画面那条线、上传按横条分几帧
export class SlowTextures extends TextureStore{
	constructor(gl, onReady, keep){
		super(gl, onReady, keep);
		this.line = [];
	}

	get(url, opts = {}){
		const now = performance.now(), hit = this.map.get(url);
		if(hit && !this.due(hit, now)){ hit.used = now; return hit.ready ? hit : null; }
		if(this.loading >= 6){ return null; }                                    // 钉住的也排队:一次开四十张星座图像,不挤在一起
		const rec = hit || { url, ready: false, tex: null, pinned: !!opts.pinned, born: 0 };
		rec.used = now; rec.again = 0;
		this.map.set(url, rec);
		this.loading += 1;
		bitmap(url).then((bmp)=>{
			if(this.disposed || this.map.get(url) !== rec){ this.loading -= 1; bmp.close(); return; }
			this.line.push({ rec, bmp, x: 0, y: 0, row: 0, opts });
		}, (e)=>{ this.loading -= 1; this.failed(rec, e); });
		return null;
	}

	// 站上就没有这一张(404)不再要;别的失败隔一阵再要,越隔越久
	failed(rec, e){
		const now = performance.now();
		if(e && e.gone){ rec.again = Infinity; return; }
		if(rec.again > now){ return; }      // 同一张大图的几块一起没到,只算一回
		rec.tries = (rec.tries || 0) + 1;
		rec.again = now + AGAIN[Math.min(rec.tries, AGAIN.length) - 1];
	}

	due(rec, now){ return !rec.ready && rec.again > 0 && now >= rec.again; }

	sheet(rec, x, y){
		bitmap(`${rec.url}-${x}-${y}.webp`).then((bmp)=>{ if(this.disposed || this.sheets.get(rec.url) !== rec){ bmp.close(); return; } this.line.push({ rec, bmp, x: x * TILE, y: y * TILE, row: 0, sheet: true }); }, (e)=>{ rec.miss.push([x, y]); this.failed(rec, e); });
	}

	fine(url, w, h){
		const now = performance.now(), hit = this.sheets.get(url);
		if(hit){
			hit.used = now;
			if(this.due(hit, now)){ const miss = hit.miss; hit.miss = []; hit.again = 0; miss.forEach(([x, y])=>this.sheet(hit, x, y)); }      // 八块里只补没到的
			return hit.ready ? hit : null;
		}
		const rec = { url, ready: false, used: now, tex: null, born: 0, w, h, left: (w / TILE) * (h / TILE), miss: [] };
		this.sheets.set(url, rec);
		for(let y = 0; y < h / TILE; y += 1){ for(let x = 0; x < w / TILE; x += 1){ this.sheet(rec, x, y); } }
		// 只留最近看的几张;还在排队的一起丢
		Array.from(this.sheets.values()).sort((a, b)=>b.used - a.used).slice(3).forEach((r)=>{ if(r.tex){ this.gl.deleteTexture(r.tex); r.tex = null; } this.sheets.delete(r.url); this.drop(r); });
		return null;
	}

	drop(rec){ this.line = this.line.filter((j)=>{ if(j.rec !== rec){ return true; } j.bmp.close(); return false; }); }

	// 每帧一小条
	pump(){
		const job = this.line[0];
		if(!job){ return; }
		const gl = this.gl, { rec, bmp } = job, W = job.sheet ? rec.w : bmp.width, H = job.sheet ? rec.h : bmp.height;
		gl.activeTexture(gl.TEXTURE0);
		if(!rec.tex){
			rec.tex = gl.createTexture();
			gl.bindTexture(gl.TEXTURE_2D, rec.tex);
			gl.texStorage2D(gl.TEXTURE_2D, !job.sheet && job.opts.mipmap === false ? 1 : Math.floor(Math.log2(Math.max(W, H))) + 1, gl.RGBA8, W, H);
		}else{ gl.bindTexture(gl.TEXTURE_2D, rec.tex); }
		const rows = Math.min(bmp.height - job.row, Math.max(16, Math.floor(STRIP / (bmp.width * 4))));
		gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
		gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
		gl.pixelStorei(gl.UNPACK_SKIP_ROWS, job.row);
		gl.texSubImage2D(gl.TEXTURE_2D, 0, job.x, job.y + job.row, bmp.width, rows, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
		gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
		job.row += rows;
		if(job.row >= bmp.height){
			this.line.shift();
			bmp.close();
			if(job.sheet){ rec.left -= 1; }else{ this.loading -= 1; rec.aspect = W / Math.max(1, H); }
			if(!job.sheet || !rec.left){ this.finish(rec, job.sheet ? { repeat: true } : job.opts); }
		}
		if(this.onReady){ this.onReady(); }
	}

	finish(rec, opts){
		const gl = this.gl, set = (k, v)=>gl.texParameteri(gl.TEXTURE_2D, k, v);
		if(opts.mipmap !== false){ gl.generateMipmap(gl.TEXTURE_2D); }
		set(gl.TEXTURE_WRAP_S, opts.repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE); set(gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		set(gl.TEXTURE_MAG_FILTER, gl.LINEAR); set(gl.TEXTURE_MIN_FILTER, opts.mipmap === false ? gl.LINEAR : gl.LINEAR_MIPMAP_LINEAR);
		rec.ready = true;
		rec.born = performance.now();
		this.trim();
	}

	dispose(){ this.line.forEach((j)=>j.bmp.close()); this.line = []; super.dispose(); }
}

// 一档暗星:几块缓冲分帧填好,全到齐才给出几何体。colorOf(i, out, k) 把第 i 颗的颜色写进 out[k…k+2]
export class SlowTier{
	constructor(gl, d, colorOf){
		this.gl = gl;
		this.d = d;
		this.colorOf = colorOf;
		this.color = new Uint8Array(d.count * 4);
		this.done = 0;                     // 颜色算到第几颗
		this.parts = [['a_pos', d.pos, 3], ['a_move', d.move, 3], ['a_mag', d.mag, 1], ['a_color', this.color, 4]].map(([name, src, size])=>{
			const buf = gl.createBuffer();
			gl.bindBuffer(gl.ARRAY_BUFFER, buf);
			gl.bufferData(gl.ARRAY_BUFFER, src.byteLength, gl.STATIC_DRAW);
			return { name, src, size, buf, at: 0 };
		});
		gl.bindBuffer(gl.ARRAY_BUFFER, null);
		this.geometry = null;
	}

	// 走一小步;备齐了返回几何体
	step(){
		if(this.geometry){ return this.geometry; }
		const { gl, d } = this, to = Math.min(d.count, this.done + 12000);
		for(let i = this.done; i < to; i += 1){ this.colorOf(i, this.color, i * 4); this.color[i * 4 + 3] = 255; }
		this.done = to;
		const p = this.parts.find((x)=>x.at < x.src.length && (x.src !== this.color || this.done === d.count));
		if(p){
			const n = Math.min(p.src.length - p.at, Math.floor(CHUNK / p.src.BYTES_PER_ELEMENT));
			gl.bindBuffer(gl.ARRAY_BUFFER, p.buf);
			gl.bufferSubData(gl.ARRAY_BUFFER, p.at * p.src.BYTES_PER_ELEMENT, p.src, p.at, n);
			gl.bindBuffer(gl.ARRAY_BUFFER, null);
			p.at += n;
			return null;
		}
		if(this.done < d.count){ return null; }
		const g = this.geometry = new THREE.BufferGeometry();
		this.parts.forEach((x)=>{ const bytes = x.src === this.color; g.setAttribute(x.name, new THREE.GLBufferAttribute(x.buf, bytes ? gl.UNSIGNED_BYTE : gl.FLOAT, x.size, bytes ? 1 : 4, d.count, bytes)); });
		return g;
	}

	dispose(){ this.parts.forEach((p)=>this.gl.deleteBuffer(p.buf)); if(this.geometry){ this.geometry.dispose(); } this.color = null; }
}
