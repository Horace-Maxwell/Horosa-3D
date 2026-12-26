// 有名字的恒星(几千颗),由亮到暗。主仓标注层(overlay.js 的 namedStars)要用时一口气建好再排:第二档星取到的那一帧、
// 头一回推开放大镜的那一帧都要停一下。这里一小段一小段地建,眼睛与放大镜共用一份;没建好之前先用着上一份。
// 内容与次序同主仓那一份逐条相同(namedStars.test.js 看着)。
import { inSlices } from '../slices';

const PART = 40, RANK = 2 ** 20;
export class NamedStars{
	constructor(catalog, onReady = null){
		this.catalog = catalog;
		this.onReady = onReady;
		this.list = [];
		this.tier = null;               // 手上这份(或正在建的这份)建的时候第二档到了没有
		this.turn = 0;
	}

	get(){
		const c = this.catalog, tier = !!c.tiers[1];
		if(c.names && c.tiers[0] && this.tier !== tier){ this.tier = tier; this.build(); }
		return this.list;
	}

	build(){
		const c = this.catalog, mine = this.turn += 1, it = c.names.entries(), made = [];
		let order = null, out = null;
		const step = ()=>{
			if(!order){
				for(let k = 0; k < PART; k += 1){
					const { value, done } = it.next();
					if(done){
						// 按星等排:一颗一个数(星等在前、先后在后)交给数值数组排,几千颗也不到一毫秒;一样亮的照原来先后
						order = Float64Array.from(made, (s, i)=>Math.round((s.mag + 10) * 1000) * RANK + i).sort();
						out = [];
						return false;
					}
					const [hip, n] = value, star = c.starByHip(hip);
					if(star){ made.push({ hip, star, mag: star.mag, proper: n.names.length || n.zh.length, letter: n.bayer.length }); }
				}
				return false;
			}
			for(let k = 0; k < 1000 && out.length < order.length; k += 1){ out.push(made[order[out.length] % RANK]); }
			return out.length >= order.length;
		};
		return inSlices(step, { gone: ()=>mine !== this.turn }).then((ok)=>{ if(ok){ this.list = out; if(this.onReady){ this.onReady(); } } });
	}

	// 标注层改用这一份
	serve(overlay){ overlay.namedStars = ()=>this.get(); return overlay; }

	dispose(){ this.turn += 1; this.onReady = null; this.list = []; }
}
