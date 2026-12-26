// 信息卡上的高度曲线能拖:拖到哪儿天就到哪一刻,松手定下,中途断了回到原来的时刻。照片与署名画在卡片上。
// 天空、星历、时钟都是真的;换面、转身由假的记着。
import * as THREE from 'three';
import { fromSpherical, R2D } from '../../components/planetarium/sky/vec';
import { setLang } from '../questI18n';
import * as profile from '../questProfile';
import { CARD_H, CARD_W, layoutCard } from '../xr/holo';
import { createInspector } from '../xr/inspector';
import { leaveSky, planetariumInspect } from '../xr/planetariumInspect';
import { createTargets } from '../xr/skyTargets';
import { skyTargetOf } from '../xr/skyTarget';
import { textWidth } from '../xr/xrPanel';
import { jdOf, loadCatalog, skyWorld } from './helpers/skyWorld';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);      // 转换器把 .cjs 当成图片,只能自己读
	return m.exports;
});
let cat;
beforeAll(async ()=>{ HTMLCanvasElement.prototype.getContext = ()=>({ measureText: (t)=>({ width: t.length * 12 }) }); cat = await loadCatalog(); });
beforeEach(()=>setLang('zh'));
afterAll(()=>setLang('en'));

// 北京 2026-12-21 晚上九点:这一昼夜从 21 日正午到 22 日正午
function world(id = 'body:Moon', o = {}){
	const w = skyWorld(THREE, cat, o), hear = jest.fn(), face = jest.fn(), ins = planetariumInspect(w.sky, { hear, face }), t = createTargets(w.sky).target(id);
	let ms = 0;
	const now = jest.spyOn(performance, 'now').mockImplementation(()=>ms), tick = (d)=>{ ms += d; };
	const ready = ()=>{ for(let i = 0; i < 500; i += 1){ tick(5); ins.position(t); ins.detail(t); } };
	ins.select(t); ready();
	const jd0 = w.engine.jd;
	w.page.goTo.mockClear(); w.page.play.mockClear();
	return { ...w, ins, t, hear, face, tick, ready, jd0, hours: ()=>(w.engine.jd - jd0) * 24, done: ()=>now.mockRestore() };
}
const NOON = '2026-12-21 12:00:00';
// 从那天正午算起几成 → 时刻
const at = (x)=>jdOf(NOON) + x;

describe('在曲线上拖', ()=>{
	test('卡片说能拖;按下就到那一刻,跟着手走;松手定下,替人转回眼前', ()=>{
		const w = world();
		try{
			const c0 = w.ins.detail(w.t).curve;
			expect(c0.drag).toBe(true);
			w.ins.slide(0.5, 'start');
			expect(w.ins.dragging).toBe(true);
			expect(w.engine.jd).toBeCloseTo(at(0.5), 3);
			w.tick(200);
			let card = w.ins.detail(w.t);
			expect(card.curve.now).toBeCloseTo(0.5, 2);
			expect(card.curve.title).toMatch(/^松手拨到 2026-12-2[12] \d\d:\d\d$/);
			w.ins.slide(0.75, 'move');
			expect(w.engine.jd).toBeCloseTo(at(0.75), 3);
			w.tick(200); card = w.ins.detail(w.t);
			expect(card.curve.now).toBeCloseTo(0.75, 2);
			expect(w.page.goTo).not.toHaveBeenCalled();      // 还没定
			w.ins.slide(0.75, 'end');
			expect(w.page.goTo).toHaveBeenCalledTimes(1);
			expect(w.engine.jd).toBeCloseTo(at(0.75), 3);
			expect(w.ins.dragging).toBe(false);
			expect(w.sky.timeHeld).toBe(false);
			expect(w.hear).toHaveBeenLastCalledWith('select');
			expect(w.face).toHaveBeenCalledTimes(1);
			expect(w.face.mock.calls[0][0].key).toBe('b:Moon');
			expect(w.ins.detail(w.t).curve.title).toBe('这一昼夜的高度');
		}finally{ w.done(); }
	});
	test('时刻与卡片上写的升落对得上:拖到最高处,它就在最高', ()=>{
		const w = world('star:32349');
		try{
			const { top } = w.ins.detail(w.t).curve;
			w.ins.slide(top.x, 'start'); w.ins.slide(top.x, 'end');
			expect(Math.asin(w.sky.seen(w.t.target)[2]) * R2D).toBeCloseTo(top.alt, -0.5);
			expect(Math.abs(Math.asin(w.sky.seen(w.t.target)[2]) * R2D - top.alt)).toBeLessThan(1);
		}finally{ w.done(); }
	});
	test('跟丢了、系统菜单盖上来:回到原来的时刻;本来在播的接着播', ()=>{
		const w = world();
		try{
			w.page.play(600); w.page.play.mockClear();
			w.ins.slide(0.2, 'start');
			expect(w.engine.rate).toBe(0);
			w.ins.slide(0.1, 'move');
			expect(w.hours()).toBeLessThan(-5);
			w.ins.slide(null, 'cancel');
			expect(w.hours()).toBeCloseTo(0, 6);
			expect(w.page.play).toHaveBeenLastCalledWith(600);
			expect(w.page.goTo).not.toHaveBeenCalled();
			expect(w.face).not.toHaveBeenCalled();
			w.ins.slide(0.2, 'start'); w.ins.letGo();
			expect(w.hours()).toBeCloseTo(0, 6);
			w.ins.slide(0.4, 'move');      // 作罢以后手还捏着:不再理
			expect(w.hours()).toBeCloseTo(0, 6);
		}finally{ w.done(); }
	});
	test('松手定下以后停在那里,不接着播', ()=>{
		const w = world();
		try{
			w.page.play(3600); w.page.play.mockClear();
			w.ins.slide(0.9, 'start'); w.ins.slide(0.9, 'end');
			expect(w.engine.rate).toBe(0);
			expect(w.engine.jd).toBeCloseTo(at(0.9), 3);
		}finally{ w.done(); }
	});
	test('拖到一半卡片收了、换了一颗、退出沉浸:都回原处', ()=>{
		[(w)=>w.ins.select(null), (w)=>w.ins.select(createTargets(w.sky).target('body:Mars')), (w)=>leaveSky(w.sky)].forEach((f)=>{
			const w = world();
			try{
				w.ins.slide(0.8, 'start');
				expect(Math.abs(w.hours())).toBeGreaterThan(1);
				f(w);
				expect(w.hours()).toBeCloseTo(0, 6);
				expect(w.ins.dragging).toBe(false);
				expect(w.sky.timeHeld).toBe(false);
			}finally{ w.done(); }
		});
	});
	test('拖到两头还在同一昼夜里:曲线不换成前一天、后一天的', ()=>{
		const w = world();
		try{
			const same = w.ins.detail(w.t).curve.alt;
			w.ins.slide(0, 'start'); w.tick(200);
			expect(w.ins.detail(w.t).curve.alt).toEqual(same);
			w.ins.slide(1, 'move'); w.tick(200);
			expect(w.ins.detail(w.t).curve.alt).toEqual(same);
			expect(w.engine.jd).toBeLessThan(at(1));
			w.ins.slide(1, 'end');
			for(let i = 0; i < 3; i += 1){ w.tick(200); expect(w.ins.detail(w.t).curve.alt).toEqual(same); }
		}finally{ w.done(); }
	});
	test('另一只手正拖着太阳、走在星空里、没有曲线的(一处天区):不拖', ()=>{
		const w = world();
		try{
			w.sky.timeHeld = true; w.ins.slide(0.2, 'start');
			expect(w.ins.dragging).toBe(false);
			w.sky.timeHeld = false; w.sky.deep = { active: true, position: ()=>null }; w.ins.slide(0.2, 'start');
			expect(w.ins.dragging).toBe(false);
			w.sky.deep = null;
			w.ins.select({ key: 'p', readout: true, target: w.engine.pointTarget(w.sky.j2000OfSeen(fromSpherical(40, 50))) });
			expect(()=>{ w.ins.slide(0.2, 'start'); w.ins.slide(0.2, 'end'); }).not.toThrow();
			w.ins.select(null); w.ins.slide(0.2, 'start'); w.ins.slide(0.2, 'end');
			expect(w.hours()).toBeCloseTo(0, 6);
		}finally{ w.done(); }
	});
	test('出了可看的年代(1200–2999):停在边上不去,卡片上说明,松手回原处接着播', ()=>{
		const w = world(), real = jest.requireActual('../questProfile').momentInRange;
		expect(typeof real).toBe('function');
		const spy = jest.spyOn(profile, 'momentInRange').mockImplementation((t)=>t.jdn < at(0.6));
		try{
			w.page.play(60); w.page.play.mockClear();
			w.ins.slide(0.55, 'start');
			expect(w.engine.jd).toBeCloseTo(at(0.55), 3);
			w.ins.slide(0.8, 'move'); w.tick(200);
			expect(w.engine.jd).toBeCloseTo(at(0.55), 3);
			expect(w.ins.detail(w.t).curve.title).toBe(profile.yearLimitText());
			w.ins.slide(0.8, 'end');
			expect(w.bridge.allow).toHaveBeenCalled();
			expect(w.hours()).toBeCloseTo(0, 6);
			expect(w.page.play).toHaveBeenLastCalledWith(60);
			expect(w.face).not.toHaveBeenCalled();
		}finally{ spy.mockRestore(); w.done(); }
	});
	test('捏着不动点一下 = 直接去那一刻;就点在此刻上 = 没挪,接着播', ()=>{
		const w = world();
		try{
			w.page.play(60); w.page.play.mockClear();
			const x = w.engine.jd - at(0);
			w.ins.slide(x, 'start'); w.ins.slide(x, 'end');
			expect(w.page.goTo).not.toHaveBeenCalled();
			expect(w.page.play).toHaveBeenLastCalledWith(60);
			w.ins.slide(0.25, 'start'); w.ins.slide(0.25, 'end');
			expect(w.engine.jd).toBeCloseTo(at(0.25), 3);
		}finally{ w.done(); }
	});
	test('拖着时天每帧跟手;卡片上的竖线与时刻一秒跟二十来回,别的字更慢;每过一个整点响一下', ()=>{
		const w = world();
		try{
			w.ins.slide(0.3, 'start'); w.tick(200);
			const a = w.ins.detail(w.t);
			w.tick(14); w.ins.slide(0.35, 'move');
			expect(w.ins.detail(w.t)).toBe(a);      // 一两帧之内不重画卡片
			expect(w.engine.jd).toBeCloseTo(at(0.35), 3);      // 天已经跟上了
			w.tick(40);
			const b = w.ins.detail(w.t);
			expect(b.rows).toBe(a.rows);
			expect(b.curve.now).not.toBe(a.curve.now);
			expect(b.curve.title).not.toBe(a.curve.title);
			w.tick(200);
			expect(w.ins.detail(w.t).rows).not.toEqual(a.rows);
			w.hear.mockClear();
			for(let x = 0.35; x < 0.6; x += 0.005){ w.ins.slide(x, 'move'); }
			expect(w.hear.mock.calls.filter((c)=>c[0] === 'tick').length).toBe(6);
			w.ins.letGo();
		}finally{ w.done(); }
	});
	test('经信息卡的板子去拖:按在曲线上就开始,手挪出去也跟得住;松手落定', ()=>{
		const w = world();
		try{
			const ins = createInspector(w.ins);
			ins.show(w.t);
			ins.cardHoverAt({ u: 0.5, v: 0.98 }); ins.paintCard && ins.paintCard();
			const box = ins.layout.curve, y = CARD_H - (box.y + box.h * 0.6);
			// 板子上的位置按画布算:横着几成、曲线中间
			const uv = (x)=>({ u: (box.x + box.w * x) / CARD_W, v: y / CARD_H });
			expect(ins.slideStart({ u: uv(0.6).u, v: 0.99 })).toBe(false);      // 按在抬头上:不是拖
			expect(ins.slideStart(uv(0.6))).toBe(true);
			expect(w.engine.jd).toBeCloseTo(at(0.6), 2);
			ins.slideMove(uv(0.7));
			expect(w.engine.jd).toBeCloseTo(at(0.7), 2);
			ins.slideEnd();
			expect(w.page.goTo).toHaveBeenCalledTimes(1);
			expect(ins.selected.key).toBe('b:Moon');
			ins.slideStart(uv(0.2)); ins.slideEnd(true);      // 手跟丢了
			expect(w.engine.jd).toBeCloseTo(at(0.7), 2);
		}finally{ w.done(); }
	});
	test('英文与南半球:标题换语言;曲线照当地的一昼夜', ()=>{
		setLang('en');
		const w = world('body:Sun', { place: { lat: -33.9, lon: 151.2, height: 0 } });
		try{
			w.ins.slide(0.5, 'start'); w.tick(200);
			expect(w.ins.detail(w.t).curve.title).toMatch(/^Release for 2026-12-2\d \d\d:\d\d$/);
			w.ins.slide(0.5, 'end');
			expect(w.page.goTo).toHaveBeenCalledTimes(1);
		}finally{ w.done(); }
	});
});

describe('接在会话上', ()=>{
	const start = ()=>{
		const w = skyWorld(THREE, cat), rig = { panel: { act: jest.fn() }, card: { hear: jest.fn(), face: jest.fn() }, onView: jest.fn(), onAway: jest.fn(), onStart(){} };
		w.sky.yieldFlat = ()=>{};
		const target = skyTargetOf({ sky: w.sky, rig, renderer: {}, camera: {}, close(){} }), ins = target.inspect(), t = createTargets(w.sky).target('body:Moon');
		w.sky.leaping = ()=>false; w.sky.spin = ()=>0;
		target.onStart({ ins: { locked: false, selected: t } });
		let ms = 0;
		const now = jest.spyOn(performance, 'now').mockImplementation(()=>ms);
		ins.select(t);
		for(let i = 0; i < 500; i += 1){ ms += 5; ins.position(t); ins.detail(t); }
		return { ...w, rig, target, ins, jd0: w.engine.jd, done: ()=>now.mockRestore() };
	};
	test('拖着时锁定先不跟;换站法、系统菜单:作罢,再交给各样功能', ()=>{
		['onView', 'onAway'].forEach((hook)=>{
			const w = start();
			try{
				expect(w.target.still()).toBe(false);
				w.ins.slide(0.7, 'start');
				expect(w.target.still()).toBe(true);
				w.target[hook]('outside', 'ground');
				expect(w.target.still()).toBe(false);
				expect(w.engine.jd).toBeCloseTo(w.jd0, 9);
				expect(w.rig[hook]).toHaveBeenCalledWith('outside', 'ground');
			}finally{ w.done(); }
		});
	});
	test('松手后由面板那边转身、出声;点名字仍转过去', ()=>{
		const w = start();
		try{
			w.ins.slide(0.7, 'start'); w.ins.slide(0.7, 'end');
			expect(w.rig.card.face).toHaveBeenCalledTimes(1);
			expect(w.rig.card.hear).toHaveBeenCalledWith('select');
			const t = createTargets(w.sky).target('body:Moon');
			w.ins.act('con:Ori', t);
			expect(w.rig.panel.act).toHaveBeenCalledWith('find:con:Ori');
		}finally{ w.done(); }
	});
});

describe('照片', ()=>{
	test('头一面有照片,署名写在它角上;后面几面没有;没有照片的不给', ()=>{
		const w = skyWorld(THREE, cat), ins = planetariumInspect(w.sky), get = createTargets(w.sky).target, m42 = get('deep:M 42');
		const card = ins.detail(m42);
		expect(card.photo.url).toMatch(/planetarium\/sky\/photos\/[\w-]+\.webp$/);
		expect(card.photo.url).not.toMatch(/^https?:/);      // 本站的,断网也有
		expect(card.photo.note.length).toBeGreaterThan(4);
		ins.act('more', m42);
		expect(ins.detail(m42).photo).toBeUndefined();
		['body:Moon', 'star:32349', 'con:Ori'].forEach((id)=>expect(ins.detail(get(id)).photo).toBeUndefined());
	});
	test('有照片的每一个:每一面都排得进卡片,两种语言;署名写不下的在资料里写全', ()=>{
		const w = skyWorld(THREE, cat), ins = planetariumInspect(w.sky), get = createTargets(w.sky).target, all = cat.dso.filter((o)=>o.photo);
		expect(all.length).toBeGreaterThan(50);
		let ms = 0;
		const now = jest.spyOn(performance, 'now').mockImplementation(()=>ms);
		try{
			const first = get(`deep:${all[0].ids[0]}`);
			for(let i = 0; i < 500; i += 1){ ms += 5; ins.position(first); ins.detail(first); }
			const over = []; let least = 99;
			['zh', 'en'].forEach((l)=>{
				setLang(l);
				all.filter((o, i)=>i % 5 === 0).forEach((o)=>{
					const t = get(`deep:${o.ids[0]}`);
					if(!t){ return; }
					const n = ins.detail(t).pages; let note = '', said = false;
					for(let i = 0; i < n; i += 1){
						const c = ins.detail(t), lay = layoutCard({ ...c, locked: true, held: true, actions: { lock: 'x', unlock: 'x', ret: 'x' }, footer: 'x' });
						if(lay.overflow){ over.push([l, o.ids[0], i, c.rows.length, lay.height, layoutCard({ ...c, footer: '' }).overflow]); }
						if(i === 0){ least = Math.min(least, c.rows.length); }
						if(i === 0){ note = c.photo.note; said = false; }
						said = said || c.rows.some((r)=>r[1] === note);
						if(i === n - 1){ expect([o.ids[0], said]).toEqual([o.ids[0], textWidth(note, 26) > CARD_W - 120]); }
						ins.act('more', t);
					}
				});
			});
			expect(over).toEqual([]);
			expect(least).toBeGreaterThan(1);
		}finally{ now.mockRestore(); }
	});
});
