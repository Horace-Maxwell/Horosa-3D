// 在 jsdom 里把天文馆页真挂起来要的几样:画法与名牌换成空的(没有显卡、没有画布),星表读随包的文件,星历给一段现成的。
import fs from 'fs';
import path from 'path';
import golden from '../../../components/planetarium/sky/__tests__/fixtures/skyGolden.json';

const SKY = path.resolve(__dirname, '../../../../public/planetarium/sky');
const floats = (text)=>{ const b = Buffer.from(text, 'base64'); return new Float64Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
const text64 = (arr)=>Buffer.from(arr.buffer).toString('base64');

// 问哪一段给哪一段:各取样点用同一份位置(日月行星不动),格式与计算服务相同
export function ephemerisOf({ from, to, step }){
	const src = golden.cases[0].block, n = Math.round((to - from) / step) + 1, many = Math.ceil(to - from) + 2, count = src.order.length;
	const repeat = (text, stride, times)=>{ const one = floats(text).slice(0, stride), out = new Float64Array(stride * times); for(let i = 0; i < times; i += 1){ out.set(one, i * stride); } return text64(out); };
	return {
		jd0: from, step, n, order: src.order, pos: repeat(src.pos, count * 6, n), sidereal: src.sidereal,
		nodes: { jd0: from, step: 1, n: many, rot: repeat(src.nodes.rot, 9, many), gst: repeat(src.nodes.gst, 1, many), dt: repeat(src.nodes.dt, 1, many), eps: repeat(src.nodes.eps, 1, many), mag: repeat(src.nodes.mag, count, many) },
	};
}

export function skyFiles(url){
	const file = path.join(SKY, `${url}`.split('/planetarium/sky/')[1] || '-'), ok = fs.existsSync(file);
	return Promise.resolve({ ok, json: async ()=>JSON.parse(fs.readFileSync(file, 'utf8')), arrayBuffer: async ()=>{ const b = fs.readFileSync(file); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); } });
}

export class BlankRenderer{
	constructor(canvas){ this.canvas = canvas; this.limit = 6; this.drawnStars = 0; this.tierBuf = []; BlankRenderer.made += 1; }
	draw(){}
	resize(){}
	restore(){}
	fineMap(){}
	dispose(){ this.disposed = true; }
}
BlankRenderer.made = 0;
export class BlankOverlay{
	lines(){ return []; }
	words(){ return []; }
	measure(){}
	draw(){ return false; }
}
