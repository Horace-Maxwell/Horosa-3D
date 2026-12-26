// 把排好版的 DOM 逐节点画到画布上(xr/flat/domPaint):认得的都画、位置跟着变换走;不认得的报出来,不悄悄漏掉
import { BUDGET_MS, paintDom, paintPaced, paintSteps } from '../xr/flat/domPaint';
import { flatPaper, paperCtx, placeOf } from './helpers/flatPaper';

let off;
beforeAll(()=>{ off = flatPaper(); });
afterAll(()=>off());
afterEach(()=>{ document.body.innerHTML = ''; });
const board = (inner, size = 100)=>{ document.body.innerHTML = `<div style="width:${size}px;height:${size}px"><svg xmlns="http://www.w3.org/2000/svg" style="width:${size}px;height:${size}px">${inner}</svg></div>`; return document.body.firstChild; };
const paint = (inner, opts, scale = 2)=>{ const g = paperCtx(), r = paintDom(g, board(inner), scale, opts); return { g, r, log: g.log }; };

test('认得的图形一样不漏,位置、线宽、虚线照变换走', ()=>{
	const { log, r } = paint('<g transform="translate(10,20)" stroke="red" stroke-width="3" fill="none"><path d="M0,0L5,5"/><line x1="0" y1="0" x2="4" y2="4"/><circle cx="1" cy="1" r="2"/><ellipse cx="1" cy="1" rx="2" ry="1"/><rect x="0" y="0" width="4" height="4" rx="1"/><polygon points="0,0 1,1 2,0"/><polyline points="0,0 1,1" stroke-dasharray="3,2"/></g><circle r="4" fill="blue"/>');
	expect(r.unknown).toEqual([]);
	expect(log.map((o)=>o.op)).toEqual([...Array(7).fill('stroke'), 'fill']);
	expect(log.slice(0, 7).every((o)=>o.width === 3 && o.stroke === 'red' && placeOf(o, 0, 0).join() === '20,40')).toBe(true);
	expect(log[6].dash).toEqual([3, 2]);
	expect(log[4].path.cmds[0][0]).toBe('roundRect');
	expect(log[7].fill).toBe('blue');
});

test('藏起来的、全透明的、定义块不画;不认得的元素与渐变底报出来', ()=>{
	const { log, r } = paint('<defs><path d="M0,0"/></defs><title>名</title><rect visibility="hidden" width="1" height="1"/><rect opacity="0" width="1" height="1"/><rect fill="none" width="1" height="1"/><image/><use/><rect fill="url(#g)" width="1" height="1"/>');
	expect(log).toEqual([]);
	expect(r.unknown).toEqual(['image', 'use', 'paint']);
});

test('字:居中、靠右、压在字框正中;几截连写的整串一起居中', ()=>{
	const { log } = paint('<text x="50" y="40" text-anchor="middle" dominant-baseline="central" font-size="20">日</text><text x="90" y="10" text-anchor="end">右</text><text x="50" y="80" text-anchor="middle">ab<tspan font-size="32" fill="red">CD</tspan><tspan x="10" dy="5">e</tspan></text>', { font: ()=>'Y' });
	expect([log[0].align, log[0].x, log[0].font]).toEqual(['center', 50, '400 20px Y']);
	expect(log[0].y).toBeCloseTo(40 + (20 - 5) / 2);
	expect([log[1].align, log[1].x, log[1].y]).toEqual(['right', 90, 10]);
	// ab 宽 19.2,CD 宽 38.4:整串 57.6,从 50 − 28.8 写起;另给了 x 的是新的一串,自己居中(e 宽 9.6)
	expect(log.slice(2).map((o)=>[o.text, +o.x.toFixed(2), o.y, o.fill])).toEqual([['ab', 21.2, 80, 'black'], ['CD', 40.4, 80, 'red'], ['e', 5.2, 85, 'black']]);
});

test('记落点:笔画正中、斜着的角度、字号都换成画布上的;要求按笔画居中时正中就在该在的那一点', ()=>{
	const inner = '<g transform="translate(60,30) rotate(90)"><text id="t" text-anchor="middle" dominant-baseline="central" font-size="20" fill="gold">A</text></g>';
	const run = (centre)=>{ const g = paperCtx(), root = board(inner), r = paintDom(g, root, 2, { centre, watch: new Map([[root.querySelector('#t'), 'Sun']]) }); return { p: r.placed.Sun, o: g.log[0] }; };
	const a = run(null), b = run(()=>true);
	expect(a.p).toMatchObject({ px: 40, text: 'A', color: 'gold', weight: '400', font: 'X' });
	expect(a.p.angle).toBeCloseTo(Math.PI / 2);
	// 字框正中在 y=0,笔画正中在基线上 0.3 × 20:比该在的点偏下 7.5 − 6 = 1.5,转了直角就偏到左边
	expect([a.p.x, a.p.y].map((v)=>+v.toFixed(3))).toEqual([120 - 3, 60]);
	expect([b.p.x, b.p.y].map((v)=>+v.toFixed(3))).toEqual([120, 60]);
	expect(placeOf(b.o)[0]).toBeCloseTo(120 - 12);        // 落笔点跟着挪,画出来的与报的是同一处
});

test('擦底:图形先画完,再把每行字四周擦开,最后一起写字(谁也不擦掉谁);整条要擦的照样是擦', ()=>{
	const g = paperCtx(), root = board('<text id="a">甲</text><path d="M0,0" stroke="red" fill="none"/><text id="b">乙</text><line id="w" x1="0" y1="0" x2="9" y2="0" stroke-width="12"/>');
	paintDom(g, root, 1, { halo: (el)=>(el.id === 'a' ? 3 : 0), wipe: new Set([root.querySelector('#w')]) });
	expect(g.log.map((o)=>[o.op, o.text || '', o.mix, o.width])).toEqual([
		['stroke', '', 'source-over', 1], ['stroke', '', 'destination-out', 12],
		['strokeText', '甲', 'destination-out', 6], ['fillText', '甲', 'destination-out', 6],
		['fillText', '甲', 'source-over', 1], ['fillText', '乙', 'source-over', 1],
	]);
});

test('整页缩放:量出来的位置放大了,画到画布上不变', ()=>{
	const read = (z)=>{
		const root = board('<g transform="translate(10,20)"><circle r="3"/></g>'), own = root.getBoundingClientRect(), dot = root.querySelector('circle'), m = dot.getScreenCTM();
		root.getBoundingClientRect = ()=>({ ...own, left: own.left * z, width: own.width * z, height: own.height * z });
		dot.getScreenCTM = ()=>({ a: m.a * z, b: 0, c: 0, d: m.d * z, e: m.e * z, f: m.f * z });
		const g = paperCtx(); paintDom(g, root, 4); return g.log[0].m.map((v)=>+v.toFixed(6));
	};
	expect(read(1.4)).toEqual(read(1));
});

test('HTML:底色、四边一样的框、单边的框、字;背景图报出来', ()=>{
	document.body.innerHTML = '<div style="width:100px;height:100px"><div style="background-color:rgb(1,2,3);border:2px solid red;border-top-left-radius:50%;width:40px;height:20px"></div><div style="border-bottom:3px solid blue"></div><div style="background-image:url(x.png);color:green;font:700 12px Z">字</div></div>';
	const range = { selectNodeContents(){}, getClientRects: ()=>[1], getBoundingClientRect: ()=>({ left: 10, top: 20, right: 30, bottom: 40, width: 20, height: 20 }) }, was = document.createRange;
	document.createRange = ()=>range;
	const g = paperCtx(), r = paintDom(g, document.body.firstChild, 1);
	document.createRange = was;
	expect(g.log.map((o)=>o.op)).toEqual(['fill', 'stroke', 'fillRect', 'fillText']);
	expect(g.log[0].box[4]).toEqual({ x: 20, y: 10 });       // 扁盒子的一半是椭圆
	expect(g.log[1].box[4]).toEqual({ x: 19, y: 9 });
	expect([g.log[2].fill, g.log[3].text, g.log[3].x, g.log[3].fill]).toEqual(['blue', '字', 20, 'green']);
	expect(r.unknown).toEqual(['background-image']);
});

test('一段一段画:停得够勤;照节拍画时占满了才让一帧,中途作废就停手、画布的状态还回去', async ()=>{
	const many = Array(60).fill('<circle r="1"/>').join(''), g = paperCtx(), it = paintSteps(g, board(many), 1);
	let n = 0;
	while(!it.next().done){ n += 1; }
	expect([n, g.log.length]).toEqual([5, 60]);

	let t = 0;
	const clock = ()=>{ t += 2; return t; }, pace = { turn: jest.fn(async ()=>{}) }, paced = paperCtx();
	const r = await paintPaced(paced, board(many), 1, {}, { pace, clock });
	expect([r.marks, pace.turn.mock.calls.length > 0, pace.turn.mock.calls.length < 5]).toEqual([60, true, true]);
	expect(BUDGET_MS).toBeLessThanOrEqual(8);

	const signal = { aborted: false }, stop = paperCtx();
	await expect(paintPaced(stop, board(many), 1, {}, { clock, signal, pace: { turn: async ()=>{ signal.aborted = true; } } })).rejects.toMatchObject({ name: 'AbortError' });
	expect([stop.stack.length, stop.log.length < 60]).toEqual([0, true]);
});
