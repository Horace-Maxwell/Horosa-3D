// 浑天仪(立体)· 字图。一个字一格,不是一个词一格:要写的词上千个,用到的字只有几百个,图层全开、字最大、放大镜扫遍全天,一张图也装得下。
// 词里字与字的疏密照字体自己的补上(kern),拼出来与整词写的一样;度数在走时只换贴哪几格。只存笔画的浓淡(单通道),颜色在画的时候给。
// 正写着的字占着自己的格子,谁也不能盖:换了字号、语言写满时,只清掉没人用的。
import * as THREE from 'three';
import { getLang } from '../../questI18n';
import { uiFont } from '../uiFont';
import { rareSafeCanvasText } from '../../../utils/rareChars';
import { AstroChartFont } from '../../../constants/AstroConst';

const WIDE = 2048;
// 一个桌面像素写几个点。头显上一个桌面像素不到两点:小字写到三倍,笔画才利落;大字两倍出头就够
export const dense = (px)=>Math.min(3, Math.max(2.2, 48 / px));
const PAD = 3;
const EDGE = 1;                         // 贴的时候四边各让一点:旁边空地上留着从前的笔画,取样时会蹭到
const REF = 100;                        // 量字用的字号:字宽与字号成正比,量一次管所有字号
const UI = uiFont('-apple-system, BlinkMacSystemFont, "SF Pro Text", "Noto Sans CJK SC", "PingFang SC", "HorosaRareCJK"');
const cssOf = (run, px)=>`${run.bold ? '600 ' : ''}${px}px ${run.glyph ? AstroChartFont : UI}`;
export const fontOf = (run)=>cssOf(run, run.px);
// 常规、粗、星体符号,英文界面的常规、粗:英文用另一种西文字体(见 uiFont.js),换了语言,量过的宽、写过的格子都不能接着用
const KINDS = 5;
const kindOf = (run)=>(run.glyph ? 2 : (run.bold ? 1 : 0) + (getLang() === 'en' ? 3 : 0));
const HAN = /[⺀-鿿豈-﫿]|[\ud840-\ud8bf]/;
const DIGITS = Array.from('0123456789°′');
// 一条线上除去占着的几段(各 [从, 到]),剩下哪些空
const gapsOf = (taken, end)=>{ const out = []; let at = 0; taken.sort((a, b)=>a[0] - b[0]).forEach(([a, b])=>{ if(a > at){ out.push([at, a]); } at = Math.max(at, b); }); if(end > at){ out.push([at, end]); } return out; };

export class Letters{
	constructor(renderer, { tall = 2048, canvas = null } = {}){
		this.renderer = renderer;
		this.tall = tall;
		this.pen = canvas || document.createElement('canvas');
		this.pen.width = 1200; this.pen.height = 160;
		this.ctx = this.pen.getContext('2d', { willReadFrequently: true });
		this.sizes = Array.from({ length: KINDS }, ()=>new Map());      // 一个字、一对字有多宽(字号 = 1)
		this.books = Array.from({ length: KINDS * 2 }, ()=>new Map());
		this.texture = new THREE.DataTexture(new Uint8Array(WIDE * tall), WIDE, tall, THREE.RedFormat);
		this.texture.minFilter = THREE.LinearFilter; this.texture.magFilter = THREE.LinearFilter; this.texture.unpackAlignment = 1;
		this.texture.needsUpdate = true;
		this.faces = new Map();         // 字体字号 → { 字 → 格子 }
		this.rows = []; this.spare = [[0, tall]];
		this.users = [];
		this.made = 0;                  // 一共写过多少格
	}

	// ---------- 量 ----------
	size(t, run){
		const book = this.sizes[kindOf(run)];
		let w = book.get(t);
		if(w === undefined){ this.ctx.setTransform(1, 0, 0, 1, 0, 0); this.ctx.font = cssOf(run, REF); w = (this.ctx.measureText(t).width || 0) / REF; book.set(t, w); }
		return w;
	}

	/** 一段字 → { c: 各字(空格不算), x: 各字离段首多远, w: 全段多宽 },都以字号为 1。数字不补疏密:走时不左右晃 */
	spell(run){
		const t = `${run.t}`, book = this.books[kindOf(run) + (run.num ? KINDS : 0)];
		let s = book.get(t);
		if(!s){
			if(book.size > 6000){ book.clear(); }
			s = { c: [], x: [], w: 0 };
			let last = '';
			(run.glyph ? [t] : Array.from(t)).forEach((c)=>{
				if(last && !run.num && !HAN.test(last) && !HAN.test(c)){ s.w += this.size(last + c, run) - this.size(last, run) - this.size(c, run); }
				if(c.trim()){ s.c.push(c); s.x.push(s.w); }
				s.w += this.size(c, run); last = c;
			});
			book.set(t, s);
		}
		return s;
	}

	// ---------- 谁在用 ----------
	/** 登记一位用字的;它拿到的格子,到它换下一批为止都是它的 */
	user(){ const u = { i: this.users.length, turn: 0 }; this.users.push(u); return u; }
	/** 这一批拿齐了:上一批里没再拿的松手 */
	turnOver(u){ u.turn += 1; this.stuck = false; }
	/** 全松手 */
	release(u){ u.turn += 2; this.stuck = false; }
	held(cell){ return this.users.some((u)=>cell.by[u.i] >= u.turn); }

	/** 一个字的格子,记在 u 名下:{ x, y, w, h(图上的点), ox, cw, ch(桌面像素) }。没写过的当场写(may = false 就不写);没有、写不下 = null */
	cell(t, run, u, may = true){
		const id = run.px * 8 + kindOf(run);
		let face = this.faces.get(id);
		if(!face){ face = new Map(); this.faces.set(id, face); }
		let c = face.get(t);
		if(!c){
			c = may ? this.draw(t, run) : null;
			if(!c){ return null; }
			face.set(t, c);
		}
		c.by[u.i] = u.turn + 1;
		return c;
	}

	/** 度数用得着的字,一套先写好 */
	digits(run, each){ for(let i = 0; i < DIGITS.length; i += 1){ if(each(DIGITS[i], run) === false){ return false; } } return true; }

	draw(t, run){
		const c = this.ctx, { px } = run;
		c.setTransform(1, 0, 0, 1, 0, 0);
		c.font = fontOf(run);
		// 星体符号有的字身宽是 0、墨迹却很宽:按墨迹量
		const m = c.measureText(t), l = Math.max(0, m.actualBoundingBoxLeft || 0), need = l + Math.max(m.width || 0, m.actualBoundingBoxRight || 0), S = Math.min(dense(px), (this.pen.width - PAD * 2) / Math.max(1, need));
		const w = Math.ceil(need * S) + PAD * 2, h = Math.ceil((px * 1.36 * dense(px) + PAD * 2) / 8) * 8, at = this.room(w, h) || (this.sweep() ? this.room(w, h) : null);
		if(!at){ return null; }
		c.clearRect(0, 0, w, h);
		c.setTransform(S, 0, 0, S, 0, 0);
		c.font = fontOf(run);
		c.textBaseline = 'middle'; c.textAlign = 'left'; c.fillStyle = '#fff';
		c.fillText(run.glyph ? t : rareSafeCanvasText(t), PAD / S + l, h / 2 / S);
		const img = c.getImageData(0, 0, w, h).data, data = new Uint8Array(w * h);
		for(let i = 0; i < data.length; i += 1){ data[i] = img[i * 4 + 3]; }
		this.upload(data, w, h, at.x, at.row.y);
		this.made += 1;
		return { x: at.x + EDGE, y: at.row.y + EDGE, w: w - EDGE * 2, h: h - EDGE * 2, ox: (PAD - EDGE) / S + l, cw: (w - EDGE * 2) / S, ch: (h - EDGE * 2) / S, row: at.row, by: [] };
	}

	// ---------- 地方 ----------
	// 一排只放一样高的字;没有合适的排就开一排,再不行才借高一点的排
	room(w, h){
		let row = null, gap = null;
		this.rows.forEach((r)=>{ if(r.h >= h && (!row || r.h < row.h)){ const g = r.gaps.find((x)=>x[1] - x[0] >= w); if(g){ row = r; gap = g; } } });
		if(!row || row.h > h){
			const s = this.spare.find((x)=>x[1] - x[0] >= h);
			if(s){ gap = [0, WIDE]; row = { y: s[0], h, gaps: [gap] }; s[0] += h; this.rows.push(row); }
		}
		if(!row){ return null; }
		const x = gap[0];
		gap[0] += w;
		return { row, x };
	}

	/** 清掉没人用的字,空出来的地方归拢;返回清出东西没有 */
	sweep(){
		if(this.stuck){ return false; }      // 刚清过一遍,没有谁松过手
		let n = 0;
		const kept = new Map();
		this.faces.forEach((face)=>face.forEach((c, t)=>{
			if(!this.held(c)){ face.delete(t); n += 1; return; }
			const taken = kept.get(c.row), span = [c.x - EDGE, c.x - EDGE + c.w + EDGE * 2];
			if(taken){ taken.push(span); } else { kept.set(c.row, [span]); }
		}));
		if(!n){ this.stuck = true; return false; }
		this.rows = Array.from(kept.keys());
		kept.forEach((taken, row)=>{ row.gaps = gapsOf(taken, WIDE); });
		this.spare = gapsOf(this.rows.map((r)=>[r.y, r.y + r.h]), this.tall);
		return true;
	}

	/** 写了字的占整张图几成 */
	used(){ let s = 0; this.faces.forEach((face)=>face.forEach((c)=>{ s += (c.w + EDGE * 2) * (c.h + EDGE * 2); })); return s / (WIDE * this.tall); }

	upload(data, w, h, x, y){
		const all = this.texture.image.data;
		for(let j = 0; j < h; j += 1){ all.set(data.subarray(j * w, j * w + w), (y + j) * WIDE + x); }
		if(!this.live || !this.renderer || typeof this.renderer.copyTextureToTexture !== 'function'){ return; }      // 还没上过显卡:头一次整张上
		const part = new THREE.DataTexture(data, w, h, THREE.RedFormat);
		part.unpackAlignment = 1; part.needsUpdate = true;
		this.renderer.copyTextureToTexture(part, this.texture, null, new THREE.Vector2(x, y));
		part.dispose();
	}

	/** 整张先传上显卡;此后新字只补那一小块 */
	send(){ if(!this.live && this.renderer && this.renderer.initTexture){ this.renderer.initTexture(this.texture); this.live = true; } }

	dispose(){ this.texture.dispose(); this.live = false; }
}
export const SHEET = { wide: WIDE };
