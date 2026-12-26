// 平面盘的测试用:jsdom 不排版、也没有画布。这里给一块会记账的画布(记着变换矩阵,每一笔落在哪都算得出来),
// 再替 SVG 元素补上量尺寸、量矩阵的几个方法(只认 transform 属性里的 translate / rotate / scale 与宿主写死的像素)。
const mul = (a, b)=>[a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const asObj = (m)=>({ a: m[0], b: m[1], c: m[2], d: m[3], e: m[4], f: m[5] });
const asArr = (m)=>[m.a, m.b, m.c, m.d, m.e, m.f];
const ONE = [1, 0, 0, 1, 0, 0];

function own(el){
	let m = ONE;
	for(const [, k, v] of (el.getAttribute('transform') || '').matchAll(/(translate|rotate|scale)\(([^)]*)\)/g)){
		const n = v.split(/[\s,]+/).filter(Boolean).map(Number), r = n[0] * Math.PI / 180;
		m = mul(m, k === 'translate' ? [1, 0, 0, 1, n[0], n[1] || 0] : k === 'scale' ? [n[0], 0, 0, n[1] === undefined ? n[0] : n[1], 0, 0] : [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]);
	}
	return m;
}
const matrixOf = (el)=>{ let m = ONE; for(let n = el; n && n.namespaceURI === 'http://www.w3.org/2000/svg'; n = n.parentNode){ m = mul(own(n), m); } return asObj(m); };
const px = (el, k)=>{ for(let n = el; n; n = n.parentElement){ const v = parseFloat(n.style && n.style[k]); if(v){ return v; } } return 0; };

// jsdom 不把 SVG 的画法属性算进 computed style:照浏览器补上(自己没写就用上层的;opacity 不往下传)
const FACE = { fill: 'black', stroke: 'none', 'stroke-width': '1', 'fill-opacity': '1', 'stroke-opacity': '1', opacity: '1', 'text-anchor': 'start', 'dominant-baseline': 'auto', 'font-family': 'X', 'font-size': '16', 'font-weight': '400', 'stroke-dasharray': 'none' };
function faceOf(el){
	const out = { display: 'inline', fontStyle: 'normal', width: '', height: '' };
	Object.keys(FACE).forEach((k)=>{
		let v = null;
		for(let n = el; n && n.getAttribute && v === null; n = k === 'opacity' ? null : n.parentNode){ v = n.getAttribute(k); }
		out[k.replace(/-(\w)/g, (m, c)=>c.toUpperCase())] = k === 'font-size' ? `${parseFloat(v || FACE[k])}px` : v || FACE[k];
	});
	return out;
}

/** 装上;返回卸下的函数 */
export function flatPaper(){
	const E = window.Element.prototype, S = window.SVGElement.prototype, kept = [];
	const put = (o, k, d)=>{ kept.push([o, k, Object.getOwnPropertyDescriptor(o, k)]); Object.defineProperty(o, k, { configurable: true, ...d }); };
	const styles = window.getComputedStyle.bind(window);
	put(window, 'getComputedStyle', { writable: true, value: (el, ...a)=>(el instanceof window.SVGElement ? faceOf(el) : styles(el, ...a)) });
	put(E, 'clientWidth', { get(){ return px(this, 'width'); } });
	put(E, 'clientHeight', { get(){ return px(this, 'height'); } });
	put(E, 'getBoundingClientRect', { writable: true, value(){ const width = px(this, 'width') || 10, height = px(this, 'height') || 10; return { left: 0, top: 0, right: width, bottom: height, width, height }; } });
	put(S, 'getScreenCTM', { writable: true, value(){ return matrixOf(this); } });
	put(S, 'getCTM', { value(){ return matrixOf(this); } });
	put(S, 'getBBox', { value(){ return { x: 0, y: 0, width: 10, height: 10 }; } });
	put(window, 'Path2D', { writable: true, value: class { constructor(d){ this.d = d || ''; this.cmds = []; ['arc', 'ellipse', 'moveTo', 'lineTo', 'rect', 'roundRect', 'closePath'].forEach((k)=>{ this[k] = (...a)=>this.cmds.push([k, ...a]); }); } } });
	put(document, 'fonts', { writable: true, value: { load: jest.fn(async ()=>[{}]) } });
	put(window.HTMLCanvasElement.prototype, 'getContext', { writable: true, value(){ if(!this.paper){ this.paper = paperCtx(); } return this.paper; } });
	return ()=>kept.reverse().forEach(([o, k, d])=>{ if(d){ Object.defineProperty(o, k, d); } else { delete o[k]; } });
}

/** 会记账的画布:log = [{ op, m, ...那一刻的画笔 }] */
export function paperCtx(){
	const start = { m: ONE, font: '10px sans-serif', fillStyle: '#000', strokeStyle: '#000', globalAlpha: 1, lineWidth: 1, textAlign: 'left', textBaseline: 'alphabetic', globalCompositeOperation: 'source-over', lineCap: 'butt', lineJoin: 'miter' };
	const g = { ...start, dash: [], log: [], stack: [] }, keys = Object.keys(start).concat('dash');
	const note = (op, more)=>g.log.push({ op, m: g.m, font: g.font, fill: g.fillStyle, stroke: g.strokeStyle, alpha: g.globalAlpha, width: g.lineWidth, align: g.textAlign, mix: g.globalCompositeOperation, dash: g.dash, ...more });
	const size = (f)=>parseFloat(/([\d.]+)px/.exec(f)[1]);
	return Object.assign(g, {
		save(){ g.stack.push(keys.map((k)=>g[k])); }, restore(){ const v = g.stack.pop(); if(v){ keys.forEach((k, i)=>{ g[k] = v[i]; }); } },
		transform(...n){ g.m = mul(g.m, n); }, setTransform(m){ g.m = asArr(m); }, getTransform(){ return asObj(g.m); },
		scale(x, y){ g.m = mul(g.m, [x, 0, 0, y, 0, 0]); }, translate(x, y){ g.m = mul(g.m, [1, 0, 0, 1, x, y]); },
		setLineDash(d){ g.dash = d; }, beginPath(){}, roundRect(...a){ g.box = a; },
		fill(p){ note('fill', { path: p, box: p ? null : g.box }); }, stroke(p){ note('stroke', { path: p, box: p ? null : g.box }); }, fillRect(...a){ note('fillRect', { box: a }); },
		fillText(text, x, y){ note('fillText', { text, x, y }); }, strokeText(text, x, y){ note('strokeText', { text, x, y }); },
		// 一个字宽 0.6、笔画从基线上 0.8 到下 0.2(字号的几成)
		measureText(t){ const s = size(g.font), w = t.length * 0.6 * s, l = { left: 0, center: 0.5, right: 1 }[g.textAlign]; return { width: w, fontBoundingBoxAscent: s, fontBoundingBoxDescent: s * 0.25, actualBoundingBoxAscent: s * 0.8, actualBoundingBoxDescent: s * 0.2, actualBoundingBoxLeft: w * l, actualBoundingBoxRight: w * (1 - l) }; },
	});
}
/** 那一笔的某个点落在画布哪里 */
export const placeOf = (o, x = o.x, y = o.y)=>[o.m[0] * x + o.m[2] * y + o.m[4], o.m[1] * x + o.m[3] * y + o.m[5]];
