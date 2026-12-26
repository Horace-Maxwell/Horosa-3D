// 沉浸里的天空 · 快放时走得太快的那几颗。月亮在「一周一秒」已经每秒绕九十度,「一年一秒」一帧就跨六十多度,照原样画是满天乱闪。
// 走得快的后面拖一段它刚走过的路(真的星历位置);再快,圆面收起来只留那条路:一个月一秒是半圈弧,一年一秒正好是一整圈。名字太快时不写。
import { unit, sub, apply } from '../../../components/planetarium/sky/vec';
import { L } from '../../questI18n';

// 平均每天走几度(对着恒星)
const PACE = { Moon: 13.176, Sun: 0.986, Mercury: 0.986, Venus: 0.986, Mars: 0.524, Jupiter: 0.083 };
const ROUND = { Moon: 27.32 };             // 一圈几天:路最长画这么多。其余的按一年
export const NAME_MOST = 120, DISC_MOST = 300, TAIL_FROM = 50;      // 每秒几度以上:不写名字 / 不画圆面 / 开始拖尾巴
const TAIL_S = 0.35, PARTS = 48;
const COLOR = { Moon: [226, 224, 214], Sun: [255, 214, 120], Mercury: [196, 186, 170], Venus: [240, 228, 190], Mars: [232, 142, 96] };

// 只算一颗的位置(地心,天文单位):整套 sampleBlock 一回算十五颗
export function geoAt(block, j, jd, out = [0, 0, 0]){
	const f = (jd - block.jd0) / block.step, i = Math.min(block.n - 2, Math.max(0, Math.floor(f))), s = f - i, w = block.bodies * 6, a = i * w + j * 6, b = a + w, h = block.step, s2 = s * s, s3 = s2 * s, p = block.pos;
	const p0 = 2 * s3 - 3 * s2 + 1, m0 = (s3 - 2 * s2 + s) * h, p1 = 3 * s2 - 2 * s3, m1 = (s3 - s2) * h;
	for(let k = 0; k < 3; k += 1){ out[k] = p0 * p[a + k] + m0 * p[a + 3 + k] + p1 * p[b + k] + m1 * p[b + 3 + k]; }
	return out;
}

// 照流速(天 / 秒)分:哪几颗不写名字、不画圆面、拖尾巴
export function swiftOf(rate){
	const r = Math.abs(rate), pick = (from)=>Object.keys(PACE).filter((id)=>PACE[id] * r > from);
	return { mute: pick(NAME_MOST), hide: pick(DISC_MOST).filter((id)=>id === 'Moon'), tails: pick(TAIL_FROM).filter((id)=>COLOR[id]) };
}

export class Swift{
	constructor(host){ this.host = host; this.tails = new Map(); this.key = ''; this.odd = false; this.of = swiftOf(0); this.namedAt = 0; }

	// 每帧:rate = 此刻真正的流速(天 / 秒);on = 正按住星空快放
	step(scene, rate, on){
		const { host } = this, of = on ? swiftOf(rate) : swiftOf(0), key = `${of.mute}|${of.hide}|${of.tails}`;
		if(key !== this.key){
			this.key = key; this.of = of;
			host.stage.hiddenBodies = new Set(of.hide);
			[host.labels, host.lensLabels].forEach((l)=>{ l.muted = new Set(of.mute); l.dirty = true; });
			this.tails.forEach((t, id)=>{ if(of.tails.indexOf(id) < 0){ t.visible = false; } });
		}
		this.sign(scene, of.hide.length > 0 && host.engine.layers.bodies !== false);
		if(!of.tails.length || host.engine.layers.bodies === false){ this.tails.forEach((t)=>{ t.visible = false; }); return; }
		this.odd = !this.odd;
		of.tails.forEach((id, i)=>{ if(!this.tails.has(id) || !this.tails.get(id).visible || (i % 2 === 0) === this.odd){ this.draw(scene, id, rate); } });
	}

	// 圆面收起以后,在月亮那圈路上最高的一处写一句是什么,隔两秒才重新挑地方
	sign(scene, on){
		const { host } = this, now = performance.now();
		if(!on){ if(this.namedAt){ this.namedAt = 0; host.tags('swift', null); } return; }
		if(now - this.namedAt < 2000){ return; }
		const body = scene.bodies.Moon, jd = host.flowOf(scene), here = body && body.geo ? sub(body.geo, body.pos) : null;
		let best = null, high = -2;
		for(let k = 0; here && k < 28; k += 1){
			const at = jd + (k - 14) * ROUND.Moon / 28, b = host.engine.store.find(at), j = b && b.order ? b.order.indexOf('Moon') : -1;
			if(j >= 0){ const dir = unit(sub(geoAt(b, j, at), here)), up = apply(scene.toHor, dir)[2]; if(up > high){ high = up; best = dir; } }
		}
		if(!best){ return; }
		this.namedAt = now;
		host.tags('swift', [{ id: 'moon', dir: best, text: L('月亮的路', 'Moon’s path'), size: 13, color: COLOR.Moon, pr: 1, dy: -14 }]);
	}

	draw(scene, id, rate){
		const { host } = this, { store } = host.engine, body = scene.bodies[id], jd = host.flowOf(scene), block = store.find(jd), j = block && block.order ? block.order.indexOf(id) : -1;
		if(!body || !body.geo || j < 0){ return; }
		let t = this.tails.get(id);
		if(!t){ t = host.segments({ frame: 'j2000', color: [255, 255, 255], alpha: 0.6, width: id === 'Moon' ? 2.4 : 1.8 }); this.tails.set(id, t); }
		const long = Math.min(TAIL_S * Math.abs(rate), ROUND[id] || 365.25), back = -Math.sign(rate) * long, here = sub(body.geo, body.pos), whole = long >= (ROUND[id] || 365.25) - 1e-6, c = COLOR[id], p = [0, 0, 0];
		t.list.reset();
		let last = null;
		for(let k = 0; k <= PARTS; k += 1){
			const at = jd + back * k / PARTS, b = at >= block.jd0 && at <= block.end ? block : store.find(at);
			if(!b || !b.order || b.order[j] !== id){ break; }
			const g = geoAt(b, j, at, p), dir = Number.isFinite(g[0]) ? unit(sub(g, here)) : null, f = whole ? 0.8 : (1 - k / PARTS) ** 1.4;
			if(dir && last && f > 0.01){ t.list.add(last, dir, c.map((x)=>Math.max(1, Math.round(x * f))), 1); }
			last = dir;
		}
		t.visible = true;
		t.commit();
	}

	dispose(){ this.sign(null, false); this.tails.forEach((t)=>t.dispose()); this.tails.clear(); this.key = ''; this.of = swiftOf(0); }
}
