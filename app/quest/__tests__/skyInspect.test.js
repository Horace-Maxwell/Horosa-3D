// 天文馆「指向与查看」:挑哪一颗、名牌与资料卡写什么、卡片上的按钮、量角度、摘到手上的样子(天空是真的,见 helpers/skyWorld)
import * as THREE from 'three';
import { BODY_ORDER } from '../../components/planetarium/sky/ephemeris';
import { altitudeTrack, bodyPass, fixedPass } from '../../components/planetarium/sky/almanac';
import { angleBetween, fromSpherical, horizonAngles, D2R, R2D } from '../../components/planetarium/sky/vec';
import { resolveTarget } from '../../components/planetarium/sky/search';
import { PICK_MAG, leaveSky, planetariumInspect, planetariumName } from '../xr/planetariumInspect';
import { createInspector } from '../xr/inspector';
import { CARD_H, layoutCard } from '../xr/holo';
import { createHeld, FILL, LOOK } from '../xr/skyHeld';
import { showerName } from '../xr/skyEvents';
import { createNight, PER_DAY } from '../xr/skyNight';
import { createTargets, keyOf, targetOf } from '../xr/skyTargets';
import { cardLabel } from '../xr/skyWords';
import { setLang } from '../questI18n';
import { BEIJING, jdOf, loadCatalog, rayAt, rayTo, skyWorld } from './helpers/skyWorld';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);      // 转换器把 .cjs 当成图片,只能自己读
	return m.exports;
});

const HAN = /[㐀-鿿]/;
let cat;
beforeAll(async ()=>{ HTMLCanvasElement.prototype.getContext = ()=>({ measureText: (t)=>({ width: t.length * 12 }) }); cat = await loadCatalog(); });
beforeEach(()=>setLang('zh'));
afterAll(()=>setLang('en'));
const world = (o)=>{ const w = skyWorld(THREE, cat, o), ins = planetariumInspect(w.sky), targets = createTargets(w.sky); return { ...w, ins, t: targets.target }; };
const flat = (card)=>[card.kicker, card.title, card.subtitle, ...card.rows.flat(), card.list.title, ...card.list.items.map((x)=>x.text), ...(card.curve ? [card.curve.title, ...card.curve.marks.map((m)=>m.text)] : [])];
const allFaces = (w, t)=>{ const first = w.ins.detail(t), out = [first]; for(let i = 1; i < first.pages; i += 1){ w.ins.act('more', t); out.push(w.ins.detail(t)); } w.ins.act('more', t); return out; };
const nightDone = (w, t)=>{ const now = performance.now; let ms = 0; performance.now = ()=>{ ms += 5; return ms; }; for(let i = 0; i < 400; i += 1){ w.ins.position(t); w.ins.detail(t); } performance.now = now; };

describe('挑', ()=>{
	test('指着什么就是什么;同一颗的编号与面板单子一致', ()=>{
		const w = world();
		['body:Mars', 'body:Moon', 'body:Jupiter', 'star:32349', 'star:24436'].forEach((id)=>{
			const t = w.t(id);
			if(!t || w.sky.seen(t.target)[2] < 0.05){ return; }
			expect(w.ins.pick(rayAt(w.sky, t)).key).toBe(t.key);
		});
		expect(w.t('body:Mars').key).toBe('b:Mars');
		expect(w.t('star:32349').key).toBe('s:32349');
	});
	test('指偏了几度也认日月行星:旁边有更近的小星时仍是它;指得离小星近得多就是那颗小星;镜子里照旧要指准', ()=>{
		const w = world();
		let tried = 0;
		['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn'].forEach((id)=>{
			const seen = w.sky.seen({ kind: 'body', id });
			if(!seen || seen[2] < 0.15){ return; }
			tried += 1;
			const [az, alt] = horizonAngles(seen), at = (a, b)=>{ const c = Math.cos(b * D2R); return rayTo(w.sky, [c * Math.sin(a * D2R), c * Math.cos(a * D2R), Math.sin(b * D2R)]); };
			const wide = 2.6 / Math.cos(alt * D2R);
			[[wide, 0], [-wide, 0], [0, 2.6], [0, -2.6]].forEach(([x, y])=>{
				const ray = at(az + x, alt + y), got = w.ins.pick(ray), dir = w.sky.enuOf(ray.direction);
				// 射线几乎正对着一颗小星(近到按折过的偏角算仍赢)时才让给它;别的大行星挨着也可以是它
				const star = got.target.kind === 'star' ? angleBetween(w.sky.seen(got.target), dir) * R2D : null;
				if(star === null){ expect(got.key).toMatch(/^b:/); }else{ expect(star).toBeLessThan(2.6 * 0.35 + 0.02); }
			});
			const ray = at(az, alt + 2.6), inLens = w.ins.pick(ray, 0.2);
			expect(inLens && inLens.key).not.toBe(`b:${id}`);
		});
		expect(tried).toBeGreaterThan(0);
	});
	test('随手一指不认暗星;放大镜里越放大认得越暗', ()=>{
		const w = world();
		const d = cat.tiers[0];
		let faint = null;
		// 找一颗五等多、四周两度内没有四等以上的星、高高挂着的
		for(let i = 0; i < d.count && !faint; i += 1){
			if(d.mag[i] < 5.2){ continue; }
			const s = cat.star(0, i), h = w.sky.seenOfJ2000(s.pos);
			if(h[2] < 0.6){ continue; }
			let clear = true;
			for(let k = 0; k < d.count && d.mag[k] <= PICK_MAG + 0.3 && clear; k += 1){ clear = s.pos[0] * d.pos[k * 3] + s.pos[1] * d.pos[k * 3 + 1] + s.pos[2] * d.pos[k * 3 + 2] < Math.cos(3 * D2R); }
			if(clear && !Object.values(w.sky.scn.bodies).some((b)=>angleBetween(b.seen, h) < 4 * D2R)){ faint = s; }
		}
		expect(faint).toBeTruthy();
		const ray = rayTo(w.sky, w.sky.seenOfJ2000(faint.pos));
		const plain = w.ins.pick(ray);
		expect(plain && plain.item.kind === 'star' ? plain.item.mag : 0).toBeLessThanOrEqual(PICK_MAG);
		expect(w.ins.pick(ray, 0.2).key).toBe(targetOf(w.engine.starTarget(faint)).key);
	});
	test('近旁有更暗的星时认亮的那颗;近距双星只认亮的一颗', ()=>{
		const w = world(), d = cat.tiers[0];
		let hits = 0, tried = 0;
		for(let i = 0; i < 120; i += 1){
			const s = cat.star(0, i), h = w.sky.seenOfJ2000(s.pos);
			if(h[2] < 0.1){ continue; }
			tried += 1;
			const got = w.ins.pick(rayTo(w.sky, h));
			if(got && got.item.kind === 'star'){ expect(got.item.mag).toBeLessThanOrEqual(PICK_MAG); }
			if(got && got.key === targetOf(w.engine.starTarget(s)).key){ hits += 1; }
		}
		expect(tried).toBeGreaterThan(30);
		expect(hits / tried).toBeGreaterThan(0.9);
		// 双子座 α、半人马座 α 这样挨成一点的:从哪颗身上指过去都是同一颗
		const cos = Math.cos(0.015 * D2R), pairs = [];
		for(let i = 0; i < 500; i += 1){ for(let k = i + 1; k < 500; k += 1){ if(d.pos[i * 3] * d.pos[k * 3] + d.pos[i * 3 + 1] * d.pos[k * 3 + 1] + d.pos[i * 3 + 2] * d.pos[k * 3 + 2] > cos && d.mag[k] > d.mag[i] + 0.005){ pairs.push([i, k]); } } }
		pairs.forEach(([i, k])=>{
			const a = cat.star(0, i), b = cat.star(0, k);
			[a, b].forEach((s)=>{ const h = w.sky.seenOfJ2000(s.pos); if(h[2] > 0.1){ expect(w.ins.pick(rayTo(w.sky, h)).key).toBe(targetOf(w.engine.starTarget(a)).key); } });
		});
	});
	test('点空处给那一处的读数;指着地面没有', ()=>{
		const w = world(), h = fromSpherical(40, 50);
		const p = w.ins.emptyPick(rayTo(w.sky, h));
		expect(p).toMatchObject({ readout: true, lockable: false });
		const at = w.ins.position(p), dir = rayTo(w.sky, h).direction, len = Math.hypot(at.x - w.sky.head.x, at.y - w.sky.head.y, at.z - w.sky.head.z);
		expect(((at.x - w.sky.head.x) * dir.x + (at.y - w.sky.head.y) * dir.y + (at.z - w.sky.head.z) * dir.z) / len).toBeCloseTo(1, 6);
		expect(w.ins.emptyPick(rayTo(w.sky, fromSpherical(40, -20)))).toBeNull();
		expect(w.ins.pick(rayTo(w.sky, fromSpherical(40, -20)))).toBeNull();
	});
	test('走进星空时按真位置认:照那边给的星来', ()=>{
		const w = world(), sirius = cat.starByHip(32349);
		w.sky.deep = { active: true, pick: jest.fn(()=>sirius), position: jest.fn(()=>({ x: 1, y: 2, z: 3 })) };
		const t = w.ins.pick({ origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: -1 } }, 0.5);
		expect(t.key).toBe('s:32349');
		expect(w.sky.deep.pick).toHaveBeenCalledWith(expect.anything(), 0.5);
		expect(w.ins.position(t)).toEqual({ x: 1, y: 2, z: 3 });
		expect(w.ins.emptyPick({ origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 1, z: 0 } })).toBeNull();
		// 弧画在天幕上,星已经不在那儿:卡片上不给「量角度」,回来了再给
		const has = ()=>w.ins.detail(t).list.items.some((x)=>x.id === 'measure');
		expect(has()).toBe(false);
		w.sky.deep.active = false;
		expect(has()).toBe(true);
	});
});

describe('从外面看着一颗球', ()=>{
	test('两颗在视线上重合:认朝着人的那半球上的;前面没有才认背面的;球外面没有', ()=>{
		const w = world(), { sky } = w, d = cat.tiers[0];
		sky.view = 'outside';
		sky.ball = { center: new THREE.Vector3(0, 1.2, -1.4), radius: 0.6 };
		// 找一对亮星:连线指着的方向上,前面这颗正好挡在后面那颗前头
		const at = (i)=>sky.worldAt(sky.seenOfJ2000(cat.star(0, i).pos)), from = (p, q)=>{ const v = { x: q.x - p.x, y: q.y - p.y, z: q.z - p.z }, l = Math.hypot(v.x, v.y, v.z), u = { x: v.x / l, y: v.y / l, z: v.z / l }; return { origin: { x: p.x - u.x, y: p.y - u.y, z: p.z - u.z }, direction: u }; };
		const front = cat.star(0, 0), back = cat.star(0, 1);
		expect(d.count).toBeGreaterThan(2);
		expect(w.ins.pick(from(at(0), at(1))).key).toBe(targetOf(w.engine.starTarget(front)).key);
		expect(w.ins.pick(from(at(1), at(0))).key).toBe(targetOf(w.engine.starTarget(back)).key);
		// 前面那一处附近没有亮星、没有天体:认背面的
		let seen = null;
		for(let az = 0; az < 360 && !seen; az += 7){ for(let alt = -80; alt < 80 && !seen; alt += 9){
			const h = fromSpherical(az, alt), far = angleBetween(h, sky.seen(w.engine.starTarget(back)));
			if(far < 1.4 || sky.pickAt(h, 1, false)){ continue; }
			seen = h;
		} }
		expect(seen).toBeTruthy();
		expect(w.ins.pick(from(sky.worldAt(seen), at(1))).key).toBe(targetOf(w.engine.starTarget(back)).key);
		expect(w.ins.pick({ origin: { x: 0, y: 1.6, z: 0 }, direction: { x: 0, y: 1, z: 0 } })).toBeNull();
	});
});

describe('名牌', ()=>{
	test('开着一颗的信息卡、指向另一颗:写上两者相距几度;指着它自己 / 没开卡片时不写', ()=>{
		const w = world(), ins = createInspector(w.ins), moon = w.t('body:Moon'), sirius = w.t('star:32349');
		const gap = (angleBetween(w.sky.seen(moon.target), w.sky.seen(sirius.target)) * R2D).toFixed(1);
		setLang('en');
		ins.aim(sirius);
		expect(ins.tag.kicker).toBe('mag -1.5');
		ins.show(moon);
		ins.aim(null);
		ins.aim(sirius);
		expect(ins.tag.kicker).toBe(`mag -1.5 · ${gap}° from Moon`);
		ins.aim(moon);
		expect(ins.tag.kicker).toMatch(/^mag -?\d+\.\d$/);
		setLang('zh');
		ins.aim(sirius);
		expect(ins.tag.kicker).toBe(`星等 -1.5 · 距月亮 ${gap}°`);
	});
	test('星云:平时写编号,写着相距几度时就不写了(英文一行放不下);菜单里的「量角度」开着时一捏是记一点', ()=>{
		const w = world(), ins = createInspector(w.ins), neb = w.t('deep:M 27'), code = neb.target.o.ids[0]; setLang('en');
		ins.aim(neb); const plain = ins.tag.kicker; expect(ins.tag.marks).toBe(false); ins.show(w.t('body:Moon')); ins.aim(null); ins.aim(neb); expect(ins.tag.kicker).toMatch(/° from Moon$/); expect(ins.tag.kicker).not.toContain(code); expect(plain).toMatch(/^mag/);
		ins.aim(null); w.sky.engine.measure = { a: null, b: null, hover: null }; ins.aim(neb); expect(ins.tag.hint).toMatch(/mark this point/); w.sky.engine.measure = null; setLang('zh');
	});
	test('名字:中文界面用中文名,英文界面不出汉字;二十八宿英文 = 拼音 + 译名', ()=>{
		const w = world(), ids = [...BODY_ORDER.filter((x)=>x !== 'Node').map((b)=>`body:${b}`), 'star:32349', 'star:11767', 'star:69673', 'con:Ori', 'mansion:亢', 'deep:M 42', 'deep:M 31', 'deep:core'];
		ids.forEach((id)=>{
			setLang('zh'); expect(planetariumName(w.t(id), cat)).toMatch(HAN);
			setLang('en'); const en = planetariumName(w.t(id), cat); expect(en).toBeTruthy(); expect(en).not.toMatch(HAN);
		});
		expect(planetariumName(w.t('star:32349'))).toBe('Sirius');
		expect(planetariumName(w.t('mansion:亢'))).toBe('Kang · Neck');
		setLang('zh');
		expect(planetariumName(w.t('mansion:亢'))).toBe('亢宿');
		expect(w.t('mansion:角').key).toBe('m:角');
	});
	test('最亮的三百颗:英文界面没有一颗漏出汉字、没有一颗空着', ()=>{
		setLang('en');
		for(let i = 0; i < 300; i += 1){ const n = planetariumName({ kind: 'star', star: cat.star(0, i) }); expect(n).toBeTruthy(); expect(n).not.toMatch(HAN); }
	});
});

describe('资料卡', ()=>{
	const IDS = ['body:Sun', 'body:Moon', 'body:Mercury', 'body:Venus', 'body:Mars', 'body:Jupiter', 'body:Saturn', 'body:Uranus', 'body:Neptune', 'body:Pluto', 'body:Ceres', 'body:Vesta', 'body:Node', 'star:32349', 'star:11767', 'star:14576', 'star:36850', 'star:27989', 'star:65474',
		'con:Ori', 'con:Oct', 'mansion:昴', 'ast:12', 'deep:M 42', 'deep:M 31', 'deep:M 57', 'deep:M 45', 'deep:core'];
	test('每一面都排得进卡片;英文界面从头到尾没有汉字', ()=>{
		const w = world(), bad = [];
		IDS.forEach((id)=>{
			const t = w.t(id);
			['zh', 'en'].forEach((lang)=>{
				setLang(lang);
				allFaces(w, t).forEach((card, i)=>{
					expect(card.rows.length).toBeGreaterThan(0);
					card.rows.forEach((r)=>{ expect(r).toHaveLength(2); expect(`${r[0]}`).toBeTruthy(); expect(`${r[1]}`).toBeTruthy(); expect(`${r[1]}`).not.toMatch(/undefined|NaN|null|\[object/); });
					expect(layoutCard({ ...card, held: true, lockable: true, footer: 'x', actions: { lock: 'L', ret: 'R' } }).height).toBeLessThanOrEqual(CARD_H);
					if(lang === 'en'){ flat(card).filter((x)=>HAN.test(`${x}`)).forEach((x)=>bad.push(`${id} #${i}: ${x}`)); }
				});
			});
		});
		expect(bad).toEqual([]);
	});
	// 行标签取自主仓:那边添了一条而这里没有英文,英文界面就会漏出中文
	test('桌面版资料卡的每个行标签都有英文', ()=>{
		const fs = jest.requireActual('fs'), path = jest.requireActual('path');
		const src = fs.readFileSync(path.resolve(__dirname, '../../components/planetarium/sky/info.js'), 'utf8').replace(/\/\/.*$/gm, '');
		const labels = [...new Set([...src.matchAll(/\[\s*'([^'\n]*[一-鿿][^'\n]*)'\s*,\s*[^'\s]/g)].map((m)=>m[1]))];
		expect(labels.length).toBeGreaterThan(45);
		setLang('en');
		expect(labels.filter((x)=>HAN.test(cardLabel(x)))).toEqual([]);
	});
	test('流星雨的辐射点也有一张卡:每小时几颗、多快、哪几天看得到', ()=>{
		const w = world(), ev = { id: 'URS', ra: 217, dec: 76, zhr: 10, speed: 33, days: ()=>'12-17 – 12-26' };
		['zh', 'en'].forEach((lang)=>{
			setLang(lang);
			const t = createTargets(w.sky, { radiant: ()=>({ ...ev, label: ()=>showerName('URS') }) }).target('radiant'), faces = allFaces(w, t), text = faces.flatMap(flat).join('\n');
			expect(t.key).toBe('r:URS');
			expect(faces[0].title).toBe(lang === 'zh' ? '小熊座流星雨' : 'Ursids');
			expect(text).toContain('33');
			expect(text).toContain('12-17 – 12-26');
			expect(text).not.toMatch(/undefined|NaN/);
			expect(HAN.test(text)).toBe(lang === 'zh');
			expect(w.ins.label(t).title).toBe(faces[0].title);
			w.ins.select(t);
			expect(w.engine.selected).toBeNull();
			// 卡片开着换语言:还是这一个对象,写法跟着换
			setLang(lang === 'zh' ? 'en' : 'zh');
			expect(w.ins.detail(t).title).toBe(lang === 'zh' ? 'Ursids' : '小熊座流星雨');
			expect(w.ins.label(t).title).toBe(lang === 'zh' ? 'Ursids' : '小熊座流星雨');
		});
	});
	test('极昼极夜:日月行星「今天」不升,不说成永远;星说的是在这个地方', ()=>{
		const w = world({ place: { lat: 89.9, lon: 116.4, height: 0 } });
		[['zh', '今天整天都在地平线下', '在这里看,它不会升起'], ['en', 'Below the horizon all day', 'Never rises here']].forEach(([lang, sun, star])=>{
			setLang(lang);
			const row = (id)=>{ const t = w.t(id); nightDone(w, t); return w.ins.detail(t).rows.find((r)=>r[0] === (lang === 'zh' ? '升落' : 'Rise and set'))[1]; };
			expect(row('body:Sun')).toBe(sun);
			expect(row('star:32349')).toBe(star);
		});
	});
	test('桌面版资料卡上有的都在:星盘位置、大小距离、物理数据、照片出处', ()=>{
		const w = world(), rows = (id)=>allFaces(w, w.t(id)).flatMap((c)=>c.rows), text = (id)=>rows(id).map((r)=>r.join(' ')).join('\n');
		const jup = text('body:Jupiter');
		['星盘位置', '距离', '光走', '赤经', '黄经'].forEach((k)=>expect(jup).toContain(k));
		expect(text('star:32349')).toMatch(/光年/);
		expect(text('star:14576')).toMatch(/变光周期/);
		expect(w.ins.detail(w.t('deep:M 42')).photo.note).toBeTruthy();
		expect(text('con:Ori')).toBeTruthy();
	});
	test('星座卡列出最亮的几颗;点一颗就换成它(没接上「转过去」时在原卡上换)', ()=>{
		const w = world(), t = w.t('con:Ori'), card = w.ins.detail(t), stars = card.list.items.filter((x)=>/^star:/.test(x.id));
		expect(card.list.title).toBe('最亮的几颗');
		expect(stars.length).toBeGreaterThan(3);
		expect(stars[0].text).toMatch(/参宿/);
		w.ins.act(stars[0].id, t);
		expect(t.key).toBe(`s:${stars[0].id.slice(5)}`);
		expect(w.engine.selected.kind).toBe('star');
		expect(w.ins.detail(t).title).toMatch(/参宿/);
	});
	test('接上「转过去」时交给面板去转', ()=>{
		const w = skyWorld(THREE, cat), go = jest.fn(), ins = planetariumInspect(w.sky, { go }), t = createTargets(w.sky).target('star:27989');
		ins.act('con:Ori', t);
		expect(go).toHaveBeenCalledWith('con:Ori');
		expect(t.key).toBe('s:27989');
	});
	test('翻面只管这一颗:换一颗又从头一面起', ()=>{
		const w = world(), a = w.t('body:Mars'), b = w.t('body:Jupiter');
		const one = w.ins.detail(a).rows;
		w.ins.act('more', a);
		expect(w.ins.detail(a).rows).not.toEqual(one);
		w.ins.detail(b);
		expect(w.ins.detail(b).curve || w.ins.detail(b).rows[0][0]).toBeTruthy();
		expect(w.ins.detail(b).rows[0][0]).toBe('此刻');
	});
	test('播放中看的是画面上这一帧;没算完升落时先写「…」', ()=>{
		const w = world(), t = w.t('body:Moon'), was = w.ins.detail(t);
		expect(was.list.items.find((x)=>x.id === 'rise').text).toContain('…');
		expect(was.curve).toBeUndefined();
		w.engine.setTime(w.engine.jd + 1 / 24);
		expect(w.ins.detail(t).rows[0][1]).not.toBe(was.rows[0][1]);
	});
	test('升、最高、落:与桌面版差不到一分钟,点了就去那一刻', ()=>{
		const w = world(), t = w.t('body:Jupiter');
		nightDone(w, t);
		const card = w.ins.detail(t), it = (k)=>card.list.items.find((x)=>x.id === k).text;
		expect(it('rise')).toMatch(/^(昨天 |明天 )?\d\d:\d\d 升起$/);
		expect(it('top')).toMatch(/^(昨天 |明天 )?\d\d:\d\d 最高 · \d+°$/);
		const want = bodyPass(w.store.at, BEIJING, w.engine.jd, 'Jupiter');
		w.ins.act('top', t);
		expect(Math.abs(w.engine.jd - want.transit) * 1440).toBeLessThan(1);
		expect(w.page.goTo).toHaveBeenCalledTimes(1);
	});
	test('高度曲线:正午到次日正午七十三点;「现在」与最高处对得上', ()=>{
		const w = world(), t = w.t('star:32349');
		nightDone(w, t);
		const { curve } = w.ins.detail(t);
		expect(curve.alt).toHaveLength(PER_DAY + 1);
		expect(curve.sun).toHaveLength(PER_DAY + 1);
		expect(curve.now).toBeCloseTo(9 / 24, 2);
		expect(curve.top.alt).toBe(Math.round(90 - BEIJING.lat - 16.72));      // 天狼星赤纬 −16.72°
		expect(curve.marks.map((m)=>m.text)).toEqual(['18:00', '00:00', '06:00']);
		curve.alt.forEach((a)=>expect(Number.isInteger(a)).toBe(true));
		expect(w.ins.detail(w.ins.emptyPick(rayTo(w.sky, fromSpherical(0, 60)))).curve).toBeUndefined();
	});
});

describe('一昼夜的高度', ()=>{
	const run = (w)=>{ let ms = 0; const night = createNight(w.sky, { clock: ()=>{ ms += 3; return ms; } }); let n = 0; while(!night.work() && n < 5000){ n += 1; } return { night, n }; };
	test('升落与桌面版的算法差不到一分钟(日月行星与恒星、昼夜各时)', ()=>{
		const w = world();
		[0, 0.3, 0.6].forEach((d)=>{
			w.engine.setTime(jdOf('2026-12-21 13:00:00') + d);
			const { night } = run(w);
			['Sun', 'Moon', 'Venus', 'Mars', 'Jupiter', 'Saturn'].forEach((id)=>{
				const got = night.pass({ kind: 'body', id }, w.engine.jd), want = bodyPass(w.store.at, BEIJING, w.engine.jd, id);
				['rise', 'transit', 'set'].forEach((k)=>{ if(want[k]){ expect(Math.abs(got[k] - want[k]) * 1440).toBeLessThan(1); } });
				expect(Math.abs(got.top - want.top)).toBeLessThan(0.1);
			});
			[32349, 11767, 30438].forEach((hip)=>{
				const star = cat.starByHip(hip), got = night.pass({ kind: 'star', star }, w.engine.jd), want = fixedPass(w.store.at, BEIJING, w.engine.jd, { dir: w.engine.dirOf(w.engine.starTarget(star)) });
				expect(got.state).toBe(want.state);
				['rise', 'transit', 'set'].forEach((k)=>{ if(want[k]){ expect(Math.abs(got[k] - want[k]) * 1440).toBeLessThan(1); } });
			});
		});
	});
	test('曲线与桌面版的高度取样差不到一度', ()=>{
		const w = world(), { night } = run(w), h = w.engine.bodyTarget('Moon'), c = night.curve(h);
		const track = altitudeTrack(w.store.at, BEIJING, c.from, c.to, h, PER_DAY);
		expect(track.length).toBe(PER_DAY + 1);
		track.forEach((p, i)=>expect(Math.abs(p.alt - c.alt[i])).toBeLessThanOrEqual(1.1));
	});
	test('一次只做一点;换了地方重算;时刻快放时不算;星历盖不住时只多要一次', ()=>{
		const w = world(), { night, n } = run(w);
		expect(n).toBeGreaterThan(20);
		expect(night.ready()).toBe(true);
		w.engine.setObserver({ lat: 10 });
		expect(night.ready()).toBe(false);
		expect(night.pass({ kind: 'body', id: 'Sun' }, w.engine.jd)).toBeNull();
		w.engine.rate = 1;
		expect(night.work()).toBe(false);
		w.engine.rate = 0;
		w.engine.setTime(jdOf('2026-12-24 21:00:00'));
		let ms = 1e6;
		const late = createNight(w.sky, { clock: ()=>{ ms += 3; return ms; } });
		for(let i = 0; i < 400; i += 1){ late.work(); }
		expect(w.store.ensure).toHaveBeenCalledTimes(1);
		expect(late.ready()).toBe(false);
	});
});

describe('从一处量到另一处', ()=>{
	test('点「从这里量角度」→ 弧跟着指着的走 → 选另一颗:两张卡之间写着相距多少;关掉就收', ()=>{
		const w = world(), moon = w.t('body:Moon'), sirius = w.t('star:32349');
		w.ins.select(moon);
		w.ins.act('measure', moon);
		expect(w.engine.measure).toMatchObject({ aName: '月亮', b: null });
		expect(w.ins.detail(moon).list.items.find((x)=>x.id === 'measure').active).toBe(true);
		w.ins.hover(sirius);
		expect(w.engine.measure.hover).toEqual(w.engine.dirOf(sirius.target));
		w.ins.select(sirius);
		expect(w.engine.measure).toMatchObject({ aName: '月亮' });
		expect(w.engine.measure.b).toEqual(w.engine.dirOf(sirius.target));
		const row = w.ins.detail(sirius).rows.find((r)=>r[0] === '相距');
		expect(row[1]).toMatch(/^距月亮 \d+°/);
		const deg = angleBetween(w.engine.dirOf(moon.target), w.engine.dirOf(sirius.target)) * R2D;
		expect(Number(row[1].match(/(\d+)°/)[1])).toBe(Math.floor(deg));
		w.engine.setTime(w.engine.jd + 0.1);      // 月亮自己在走:数字跟着走
		expect(w.ins.detail(sirius).rows.find((r)=>r[0] === '相距')[1]).not.toBe(row[1]);
		w.ins.select(null);
		expect(w.engine.measure).toBeNull();
	});
	test('再点一次作罢;面板的「量角度」接手后不再碰它', ()=>{
		const w = world(), a = w.t('body:Mars');
		w.ins.select(a);
		w.ins.act('measure', a); w.ins.act('measure', a);
		expect(w.engine.measure).toBeNull();
		w.ins.act('measure', a);
		const theirs = { a: null, b: null, hover: null };
		w.engine.measure = theirs;
		w.ins.select(w.t('body:Moon'));
		w.ins.select(null);
		expect(w.engine.measure).toBe(theirs);
	});
});

test('选中不惊动平面页面;沉浸结束告诉它一次、收起弧线', ()=>{
	const w = world(), t = w.t('body:Mars');
	w.ins.select(t);
	expect(w.engine.selected).toBe(t.target);
	expect(w.engine.on.onSelect).not.toHaveBeenCalled();
	w.ins.act('measure', t);
	leaveSky(w.sky); leaveSky(w.sky);
	expect(w.engine.on.onSelect).toHaveBeenCalledTimes(1);
	expect(w.engine.on.onSelect.mock.calls[0][0]).toBe(t.target);
	expect(w.engine.measure).toBeNull();
});

describe('摘到手上', ()=>{
	test('恒星、行星、有照片的星云各给一件;星座、一处空地没有(引擎画一粒光);同一样再摘是同一件', ()=>{
		const w = world(), held = createHeld({ load: ()=>new Promise(()=>{}) }), of = (id)=>held.of(w.t(id).target);
		const s = of('star:27989'), sat = of('body:Saturn'), m42 = of('deep:M 42');
		expect(s.object).toBeInstanceOf(THREE.Object3D);
		expect(s.tint.color[0]).toBeGreaterThan(s.tint.color[2]);      // 参宿四是红的
		expect(sat.radius).toBe(LOOK.Saturn.r);
		expect(of('body:Saturn').object === sat.object).toBe(true);
		expect(m42.object.userData.facing).toBe(true);
		expect(held.of(w.ins.emptyPick(rayTo(w.sky, fromSpherical(10, 60))).target)).toBeNull();
		expect(of('con:Ori')).toBeNull();
		held.dispose();
	});
	test('光从真太阳此刻在的那一边来;天亮着、看得见房间时暗面留一点亮;着色器样品进场时就给得出', ()=>{
		const w = world(), made = [];
		const ins = planetariumInspect(w.sky, { makeHeld: (o)=>{ made.push(o); return createHeld({ ...o, load: ()=>new Promise(()=>{}) }); } });
		expect(ins.samples().children).toHaveLength(6);
		let left = 0, right = 0;
		['Moon', 'Mars', 'Jupiter', 'Saturn', 'Venus', 'Uranus'].forEach((id)=>{
			const f = ins.figure(w.t(`body:${id}`)), a = w.sky.seen(w.t(`body:${id}`).target), sun = w.sky.seen(w.t('body:Sun').target);
			// 往右转多少度能对着太阳(方位角自北往东数)
			const turn = ((horizonAngles(sun)[0] - horizonAngles(a)[0]) % 360 + 540) % 360 - 180;
			expect(f.object.userData.side).toBe(turn > 0 ? 1 : -1);
			if(turn > 0){ right += 1; }else{ left += 1; }
		});
		expect(left).toBeGreaterThan(0); expect(right).toBeGreaterThan(0);
		expect(made).toHaveLength(1);
		expect(w.sky.scn.sunAlt).toBeLessThan(-20);
		expect(made[0].fill()).toBe(0);
		w.sky.stage.room = true; expect(made[0].fill()).toBe(FILL); w.sky.stage.room = false;
		w.engine.setTime(jdOf('2026-12-21 12:00:00')); expect(made[0].fill()).toBe(FILL);
		leaveSky(w.sky);
	});
});

test('编号两头对得上:面板的编号、指着时的编号、引擎的写法', ()=>{
	const w = world();
	expect(w.t('deep:M 42').key).toBe(keyOf(w.engine.dsoTarget(cat.dso.find((o)=>o.ids.includes('M 42')))));
	expect(w.t('con:Ori').key).toBe('c:Ori');
	expect(targetOf(resolveTarget({ kind: 'constellation', id: 'Ori' }, w.engine)).key).toBe('c:Ori');
	expect(w.t('star:99999999')).toBeNull();
	expect(w.t('radiant')).toBeNull();
	const [az] = horizonAngles(w.sky.seen(w.t('deep:core').target));
	expect(Number.isFinite(az)).toBe(true);
});
