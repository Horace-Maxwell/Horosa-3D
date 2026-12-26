// 把一棵已经排好版的 DOM(桌面版的盘:SVG 或 HTML)逐个节点画到画布上,当场画完,不走「序列化成图片再等它加载」。
// 只认盘上用得着的几样:g / path / line / circle / ellipse / rect / polygon / polyline / text(带 tspan)与 HTML 的底色、边框、文字。
// 遇到不认识的不悄悄漏掉:记在返回的 unknown 里(元素名;渐变底记 'paint'、背景图记 'background-image'、斜着的 HTML 字记 'rotate'),单测据此报错。
//   paintDom(g, root, scale, opts)      一口气画完
//   paintSteps(g, root, scale, opts)    生成器:每画几个节点停一下,头显上不会一口气占住一整帧
//   paintPaced(g, root, scale, opts, { pace, signal })   照节拍画:占满 BUDGET_MS 就让出一帧
//     scale = 画布像素 ÷ 排版像素(整页缩放在这里抵掉,不用管)
//     opts.font(原来的字体, 粗细) → 换成哪一套(头显上没有宋体、Helvetica Light)
//     opts.halo(字元素, 样式) → 这行字四周擦出多宽的空(排版像素;0 = 不擦)。给了它,字就一律等图形全画完再落笔:线从字底下断开,不压着字
//     opts.wipe = Set(元素):这些图形不是画,是把底下的擦掉(只描线,线宽照它自己的)
//     opts.centre(字元素, 样式) → 真 = 把笔画正中摆在它该在的那一点上(占星符号在字框里偏上偏下各不相同,照字框摆一行就高高低低);只管居中的字
//     opts.watch = Map(元素 → 名字):这些字落在哪记下来
//   返回 { marks 画了几笔, unknown, placed: { 名字: { x, y 笔画正中(画布像素), px 字号(画布像素), angle, text, font, weight, color } } }
const SKIP = new Set(['defs', 'title', 'desc', 'style', 'script', 'metadata', 'clippath', 'mask', 'lineargradient', 'radialgradient', 'filter', 'symbol', 'marker']);
const EVERY = 12;             // 走过这么多个节点问一次要不要让
export const BUDGET_MS = 6;
const INK = 8;                // 量字的笔画范围时放大这么多倍:小字号的量数是取整过的
const none = (c)=>!c || c === 'none' || c === 'transparent' || /^rgba\([^)]*,\s*0(\.0+)?\)$/.test(c);
const num = (el, k)=>parseFloat(el.getAttribute(k)) || 0;
const pointsOf = (el)=>(el.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number);
const alphaOf = (v)=>(v === undefined || v === '' ? 1 : Number(v));
const bigger = (font, k)=>font.replace(/([\d.]+)px/, (m, v)=>`${v * k}px`);
const aborted = ()=>Object.assign(new Error('aborted'), { name: 'AbortError' });
/** 中途作废了就抛出去 */
export const stillOn = (signal)=>{ if(signal && signal.aborted){ throw aborted(); } };

function shapeOf(tag, el){
	if(tag === 'path'){ return new Path2D(el.getAttribute('d') || ''); }
	const p = new Path2D();
	if(tag === 'circle'){ p.arc(num(el, 'cx'), num(el, 'cy'), num(el, 'r'), 0, Math.PI * 2); }
	else if(tag === 'ellipse'){ p.ellipse(num(el, 'cx'), num(el, 'cy'), num(el, 'rx'), num(el, 'ry'), 0, 0, Math.PI * 2); }
	else if(tag === 'line'){ p.moveTo(num(el, 'x1'), num(el, 'y1')); p.lineTo(num(el, 'x2'), num(el, 'y2')); }
	else if(tag === 'rect'){ const r = num(el, 'rx') || num(el, 'ry'); if(r){ p.roundRect(num(el, 'x'), num(el, 'y'), num(el, 'width'), num(el, 'height'), r); } else { p.rect(num(el, 'x'), num(el, 'y'), num(el, 'width'), num(el, 'height')); } }
	else if(tag === 'polygon' || tag === 'polyline'){ const v = pointsOf(el); for(let i = 0; i + 1 < v.length; i += 2){ if(i){ p.lineTo(v[i], v[i + 1]); } else { p.moveTo(v[i], v[i + 1]); } } if(tag === 'polygon'){ p.closePath(); } }
	else { return null; }
	return p;
}

export function* paintSteps(g, root, scale = 1, { font = (f)=>f, halo = null, wipe = null, centre = null, watch = null } = {}){
	// 整页缩放(界面大小,documentElement 的 zoom)之下,量出来的位置放大了,字号、线宽没放大:位置一律除回去
	const own = root.offsetWidth || root.clientWidth, wide = root.getBoundingClientRect(), z = own && wide.width ? wide.width / own : 1;
	const boxOf = (o)=>{ const r = o.getBoundingClientRect(); return { left: r.left / z, top: r.top / z, right: r.right / z, bottom: r.bottom / z, width: r.width / z, height: r.height / z }; };
	const base = { left: wide.left / z, top: wide.top / z }, out = { marks: 0, unknown: [], placed: {} }, lifts = new Map(), inks = new Map(), late = [];
	let seen = 0;
	const due = ()=>{ seen += 1; return seen % EVERY === 0; };
	const fontOf = (cs)=>`${cs.fontStyle === 'italic' ? 'italic ' : ''}${cs.fontWeight} ${cs.fontSize} ${font(cs.fontFamily, cs.fontWeight)}`;
	// 字框的正中到基线多高(dominant-baseline: central);middle 是另一条线(小写字母高的一半),照浏览器各算各的
	const lift = (f, kind)=>{
		const key = `${kind}|${f}`;
		let up = lifts.get(key);
		if(up === undefined){
			const m = g.measureText(kind === 'middle' ? 'x' : 'M'), a = m.fontBoundingBoxAscent, px = parseFloat(/([\d.]+)px/.exec(f)[1]);
			if(kind === 'middle'){ up = m.actualBoundingBoxAscent === undefined ? px * 0.25 : m.actualBoundingBoxAscent / 2; }
			else { up = a === undefined ? px * 0.35 : (a - m.fontBoundingBoxDescent) / 2; }
			lifts.set(key, up);
		}
		return up;
	};
	// 这行字的笔画正中离落笔点多远(排版像素,跟着此刻的 font 与 textAlign)
	const inkOf = (text)=>{
		const f = g.font, key = `${g.textAlign}|${f}|${text}`;
		let at = inks.get(key);
		if(!at){
			g.font = bigger(f, INK);
			const t = g.measureText(text);
			g.font = f;
			at = [(t.actualBoundingBoxRight - t.actualBoundingBoxLeft) / 2 / INK || 0, (t.actualBoundingBoxDescent - t.actualBoundingBoxAscent) / 2 / INK || 0];
			inks.set(key, at);
		}
		return at;
	};
	// 一段字落笔。(x, y) = 照字框算的落笔点,(px, py) = 它该在的那一点;要擦底的先记着,等图形画完
	const write = (el, text, x, y, cs, px, py)=>{
		const id = watch && watch.get(el), mid = !!centre && px !== null && centre(el, cs), ink = id || mid ? inkOf(text) : null, ax = mid ? px - ink[0] : x, ay = mid ? py - ink[1] : y;
		if(id && !out.placed[id]){
			const m = g.getTransform(), cx = ax + ink[0], cy = ay + ink[1];
			out.placed[id] = { x: m.a * cx + m.c * cy + m.e, y: m.b * cx + m.d * cy + m.f, px: parseFloat(cs.fontSize) * Math.hypot(m.a, m.b), angle: Math.atan2(m.b, m.a), text, font: `${font(cs.fontFamily, cs.fontWeight)}`, weight: `${cs.fontWeight}`, color: g.fillStyle };
		}
		if(halo){ late.push({ m: g.getTransform(), font: g.font, align: g.textAlign, fill: g.fillStyle, alpha: g.globalAlpha, text, x: ax, y: ay, wide: Math.max(0, Number(halo(el, cs)) || 0) }); } else { g.fillText(text, ax, ay); }
		out.marks += 1;
	};
	const letters = (el, cs, alpha)=>{
		const anchor = { middle: 0.5, end: 1 }[cs.textAnchor] || 0;
		const lean = (mine)=>{ const b = mine.dominantBaseline; return /central/.test(b) ? lift(g.font, 'central') : b === 'middle' ? lift(g.font, 'middle') : 0; };
		const dip = (mine)=>{ g.font = fontOf(mine); g.fillStyle = mine.fill; g.globalAlpha = alpha * alphaOf(mine.fillOpacity); };
		g.textBaseline = 'alphabetic';
		const kids = Array.from(el.childNodes).filter((n)=>(n.nodeType === 3 ? n.textContent.trim() : n.nodeType === 1 && n.tagName.toLowerCase() === 'tspan'));
		const x0 = num(el, 'x') + num(el, 'dx'), y0 = num(el, 'y') + num(el, 'dy');
		if(!kids.some((n)=>n.nodeType === 1)){
			const t = el.textContent.replace(/\s+/g, ' ').trim();
			if(!t || none(cs.fill)){ return; }
			dip(cs); g.textAlign = ['left', 'center', 'right'][anchor * 2];
			write(el, t, x0, y0 + lean(cs), cs, anchor === 0.5 ? x0 : null, y0);
			return;
		}
		// 几截连在一起的:没另给 x 的接着上一截写,整串一起靠左 / 居中 / 靠右
		let x = x0, y = y0, row = [];
		const flush = ()=>{
			let at = x - anchor * row.reduce((s, o)=>s + o.dx + o.w, 0);
			g.textAlign = 'left';
			row.forEach((o)=>{ at += o.dx; if(!none(o.cs.fill)){ dip(o.cs); write(o.el, o.t, at, o.y + lean(o.cs), o.cs, at + o.w / 2, o.y); } at += o.w; });
			row = [];
		};
		kids.forEach((n)=>{
			const tag = n.nodeType === 1, s = tag ? getComputedStyle(n) : cs, t = n.textContent.replace(/\s+/g, ' ');
			if(tag && n.hasAttribute('x')){ flush(); x = num(n, 'x'); }
			if(tag && n.hasAttribute('y')){ y = num(n, 'y'); }
			if(tag){ y += num(n, 'dy'); }
			if(!t.trim()){ return; }
			g.font = fontOf(s);
			row.push({ el: tag ? n : el, t, y, cs: s, dx: tag ? num(n, 'dx') : 0, w: g.measureText(t).width });
		});
		flush();
	};
	const paints = (c)=>{ if(/^url\(/.test(c)){ out.unknown.push('paint'); return false; } return !none(c); };
	function* svg(el, alpha){
		const tag = el.tagName.toLowerCase();
		if(SKIP.has(tag)){ return; }
		const cs = getComputedStyle(el);
		if(cs.display === 'none'){ return; }
		const a = alpha * alphaOf(cs.opacity);
		if(a < 0.01){ return; }
		if(tag === 'g' || tag === 'svg' || tag === 'a'){ for(const c of Array.from(el.children)){ yield* svg(c, a); } return; }
		// 藏在屏幕外的宿主整个是 visibility:hidden 的:只有元素自己写了藏起来才算藏
		if(el.getAttribute('visibility') === 'hidden' || (el.style && el.style.visibility === 'hidden')){ return; }
		const m = el.getScreenCTM();
		if(!m){ return; }
		g.save();
		g.transform(m.a / z, m.b / z, m.c / z, m.d / z, m.e / z, m.f / z);
		if(wipe && wipe.has(el)){ g.globalCompositeOperation = 'destination-out'; g.globalAlpha = 1; g.strokeStyle = '#000'; g.lineWidth = parseFloat(cs.strokeWidth) || 1; g.lineCap = cs.strokeLinecap || 'butt'; g.setLineDash([]); g.stroke(shapeOf(tag, el)); }
		else if(tag === 'text'){ letters(el, cs, a); }
		else{
			const p = shapeOf(tag, el);
			if(!p){ out.unknown.push(tag); }
			else{
				if(tag !== 'line' && paints(cs.fill)){ g.fillStyle = cs.fill; g.globalAlpha = a * alphaOf(cs.fillOpacity); g.fill(p, cs.fillRule === 'evenodd' ? 'evenodd' : 'nonzero'); out.marks += 1; }
				const width = cs.strokeWidth === '' || cs.strokeWidth === undefined ? 1 : parseFloat(cs.strokeWidth);
				if(width > 0 && paints(cs.stroke)){
					const dash = cs.strokeDasharray;
					g.strokeStyle = cs.stroke; g.globalAlpha = a * alphaOf(cs.strokeOpacity);
					g.lineWidth = width / (cs.vectorEffect === 'non-scaling-stroke' ? Math.hypot(m.a, m.b) / z || 1 : 1);
					g.lineCap = cs.strokeLinecap || 'butt'; g.lineJoin = cs.strokeLinejoin || 'miter';
					g.setLineDash(dash && dash !== 'none' ? dash.split(/[ ,]+/).map(parseFloat).filter(Number.isFinite) : []);
					g.stroke(p); out.marks += 1;
				}
			}
		}
		g.restore();
		if(due()){ yield out; }
	}
	// 一段字可能自动折成几行:一个字一个字问它在哪一行,同一行的一起画
	const lines = (node)=>{
		const r = document.createRange(), text = node.textContent, rows = [];
		r.selectNodeContents(node);
		if(r.getClientRects().length < 2){ const q = boxOf(r); return [{ text: text.trim(), x: q.left + q.width / 2, y: q.top + q.height / 2, w: q.width }]; }
		for(let i = 0; i < text.length; i += 1){
			r.setStart(node, i); r.setEnd(node, i + 1);
			const q = boxOf(r), last = rows[rows.length - 1];
			if(!q.width && !q.height){ continue; }
			if(last && Math.abs(last.top - q.top) < q.height / 2){ last.text += text[i]; last.right = q.right; } else { rows.push({ text: text[i], top: q.top, left: q.left, right: q.right, h: q.height }); }
		}
		return rows.map((o)=>({ text: o.text.trim(), x: (o.left + o.right) / 2, y: o.top + o.h / 2, w: o.right - o.left }));
	};
	// 圆角:按百分比给的,横竖各取各的边长(扁盒子的 50% 是个椭圆);less = 描边在盒子里头,圆角跟着小半条线
	const roundOf = (cs, r, less = 0)=>{ const v = cs.borderTopLeftRadius || '', n = parseFloat(v) || 0, of = (side)=>Math.max(0, Math.min(/%$/.test(v) ? side * n / 100 : n, side / 2) - less); return { x: of(r.width), y: of(r.height) }; };
	const edges = (cs, r)=>{
		const side = (n)=>({ w: cs[`border${n}Style`] === 'none' ? 0 : parseFloat(cs[`border${n}Width`]) || 0, c: cs[`border${n}Color`] }), [t, b, l, rr] = ['Top', 'Bottom', 'Left', 'Right'].map(side);
		if(!t.w && !b.w && !l.w && !rr.w){ return; }
		if(t.w === b.w && t.w === l.w && t.w === rr.w && t.c === b.c && t.c === l.c && t.c === rr.c){
			if(none(t.c)){ return; }
			g.beginPath(); g.roundRect(r.left + t.w / 2, r.top + t.w / 2, r.width - t.w, r.height - t.w, roundOf(cs, r, t.w / 2)); g.lineWidth = t.w; g.strokeStyle = t.c; g.setLineDash([]); g.stroke(); out.marks += 1;
			return;
		}
		[[t, r.left, r.top, r.width, t.w], [b, r.left, r.bottom - b.w, r.width, b.w], [l, r.left, r.top, l.w, r.height], [rr, r.right - rr.w, r.top, rr.w, r.height]].forEach(([s, x, y, w, h])=>{ if(s.w && !none(s.c)){ g.fillStyle = s.c; g.fillRect(x, y, w, h); out.marks += 1; } });
	};
	function* html(el, alpha){
		if(el instanceof SVGElement){ yield* svg(el, alpha); return; }
		const cs = getComputedStyle(el);
		if(cs.display === 'none' || (el !== root && el.style.visibility === 'hidden')){ return; }
		const a = alpha * alphaOf(cs.opacity), r = boxOf(el);
		if(a < 0.01){ return; }
		if(r.width && r.height){
			g.globalAlpha = a;
			if(!none(cs.backgroundColor)){ g.beginPath(); g.roundRect(r.left, r.top, r.width, r.height, roundOf(cs, r)); g.fillStyle = cs.backgroundColor; g.fill(); out.marks += 1; }
			if(cs.backgroundImage && cs.backgroundImage !== 'none'){ out.unknown.push('background-image'); }
			edges(cs, r);
		}
		if(due()){ yield out; }
		for(const c of Array.from(el.childNodes)){
			if(c.nodeType === 1){ yield* html(c, a); }
			else if(c.nodeType === 3 && c.textContent.trim()){
				const tilt = /^matrix\(([^)]+)\)/.exec(cs.transform || '');
				if(tilt && Math.abs(Number(tilt[1].split(',')[1])) > 0.01){ out.unknown.push('rotate'); }
				g.globalAlpha = a; g.fillStyle = cs.color; g.font = fontOf(cs); g.textAlign = 'center'; g.textBaseline = 'alphabetic';
				lines(c).forEach((o)=>{ if(o.text){ write(el, o.text, o.x, o.y + lift(g.font, 'central'), cs, o.x, o.y); } });
			}
		}
	}
	// 先把每行字四周的线擦开,再一起写字:后写的字不会把先写的擦掉
	function* settle(){
		for(const erase of [true, false]){
			for(const o of late){
				if(erase && !o.wide){ continue; }
				g.save();
				g.setTransform(o.m); g.font = o.font; g.textAlign = o.align; g.textBaseline = 'alphabetic';
				if(erase){ g.globalCompositeOperation = 'destination-out'; g.globalAlpha = 1; g.strokeStyle = '#000'; g.fillStyle = '#000'; g.lineWidth = o.wide * 2; g.lineJoin = 'round'; g.setLineDash([]); g.strokeText(o.text, o.x, o.y); }
				else { g.globalAlpha = o.alpha; g.fillStyle = o.fill; }
				g.fillText(o.text, o.x, o.y);
				g.restore();
				if(due()){ yield out; }
			}
		}
	}
	g.save();
	g.scale(scale, scale);
	g.translate(-base.left, -base.top);
	try{ yield* html(root, 1); yield* settle(); }finally{ g.restore(); }
	return out;
}

export function paintDom(g, root, scale, opts){
	const it = paintSteps(g, root, scale, opts);
	let r = it.next();
	while(!r.done){ r = it.next(); }
	return r.value;
}

export async function paintPaced(g, root, scale, opts, { pace, signal, clock = ()=>performance.now() }){
	const it = paintSteps(g, root, scale, opts);
	try{
		let since = clock(), r = it.next();
		while(!r.done){
			if(clock() - since >= BUDGET_MS){
				await pace.turn();       // eslint-disable-line no-await-in-loop
				stillOn(signal);
				since = clock();
			}
			r = it.next();
		}
		return r.value;
	}finally{ it.return(); }         // 半路作废:画布的状态也要还回去
}
