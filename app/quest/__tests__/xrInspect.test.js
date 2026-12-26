// 头显「指向与查看」:查看状态机(选中 / 双击锁定 / 握把 / 点空处 / 卡片按钮)、HUD 摆位、四元数、角度拾取、天文馆星名双语。
import { createInspector, DOUBLE_SECONDS } from '../xr/inspector';
import { hudFrame, reticlePose, tagPose, cardPose, tagSide, cardSide, hintClear, onPanel, TAG_DEG, CARD_DEG } from '../xr/hudLayout';
import { v3, add, sub, scale, len, norm, dot, qrot, qyaw, qarc, qmul, qconj, qlevel, qslerp, qangle, qaxis, QI } from '../xr/vecMath';
import { angularPick } from '../xr/paneInspect';
import { wrapText, lastParts, layoutCard, hitCard, cardStopsToss, onCardBody, drawTag, drawCard, CARD_W, CARD_H, TAG_W, TAG_M, CARD_M } from '../xr/holo';
import { setLang } from '../questI18n';

const near = (a, b, eps = 1e-9)=>{
	expect(Math.abs(a.x - b.x)).toBeLessThan(eps);
	expect(Math.abs(a.y - b.y)).toBeLessThan(eps);
	expect(Math.abs(a.z - b.z)).toBeLessThan(eps);
};

describe('四元数(两种引擎共用的纯数据)', ()=>{
	test('绕竖轴转 90°:+Z 转到 +X(右手定则);共轭是逆', ()=>{
		const q = qyaw(Math.PI / 2);
		near(qrot(q, v3(0, 0, 1)), v3(1, 0, 0), 1e-12);
		near(qrot(qconj(q), qrot(q, v3(0.3, -2, 5))), v3(0.3, -2, 5), 1e-12);
		near(qrot(qmul(q, q), v3(0, 0, 1)), v3(0, 0, -1), 1e-12);
	});
	test('qarc 把 from 转到 to(含反向的退化情形)', ()=>{
		[[v3(0, 0, 1), v3(1, 1, 0)], [v3(1, 0, 0), v3(-1, 0, 0)], [v3(0, 1, 0), v3(0, -1, 0)], [v3(2, 3, -1), v3(2, 3, -1)]].forEach(([a, b])=>{
			near(qrot(qarc(norm(a), norm(b)), norm(a)), norm(b), 1e-9);
		});
	});
	test('qlevel 只留水平朝向(去俯仰、横滚),朝向不变', ()=>{
		const q = qmul(qyaw(0.7), qaxis(v3(1, 0, 0), 0.4));
		const lv = qlevel(q);
		near(qrot(lv, v3(0, 1, 0)), v3(0, 1, 0), 1e-9);
		const f0 = qrot(q, v3(0, 0, 1));
		const f1 = qrot(lv, v3(0, 0, 1));
		expect(Math.atan2(f1.x, f1.z)).toBeCloseTo(Math.atan2(f0.x, f0.z), 9);
	});
	test('qslerp 两端与中点;qangle', ()=>{
		const a = qyaw(0);
		const b = qyaw(1);
		expect(qangle(qslerp(a, b, 0), a)).toBeLessThan(1e-9);
		expect(qangle(qslerp(a, b, 1), b)).toBeLessThan(1e-6);
		expect(qangle(qslerp(a, b, 0.5), qyaw(0.5))).toBeLessThan(1e-6);
		expect(qangle(QI, qyaw(0.3))).toBeCloseTo(0.3, 9);
	});
	test('人节点:世界 = T + R·(S·本地),T = −R·S·P 时本地点 P 落在世界原点(天球中心)', ()=>{
		const R = qmul(qyaw(1.1), qaxis(v3(1, 0, 0), 0.2));
		const S = 1366;
		const P = v3(0.2, 1.3, 1.1);
		const T = scale(qrot(R, scale(P, S)), -1);
		const toWorld = (l)=>add(T, qrot(R, scale(l, S)));
		const toLocal = (w)=>scale(qrot(qconj(R), sub(w, T)), 1 / S);
		near(toWorld(P), v3(0, 0, 0), 1e-9);
		near(toLocal(toWorld(v3(1, 2, 3))), v3(1, 2, 3), 1e-9);
		// 天球内容绕 P 转 D:R' = R·D⁻¹ —— 本地看,原来在 P + v 方向的星挪到 P + D·v
		const D = qyaw(0.5);
		const R2 = qmul(R, qconj(D));
		const T2 = scale(qrot(R2, scale(P, S)), -1);
		const star = toWorld(add(P, v3(0, 0, 0.6)));   // 世界里一颗星(不动)
		const local2 = scale(qrot(qconj(R2), sub(star, T2)), 1 / S);
		near(sub(local2, P), qrot(D, v3(0, 0, 0.6)), 1e-9);
	});
});

describe('提示板让开信息卡', ()=>{
	const head = { x: 0, y: 1.6, z: 0 }, hint = { width: 0.6, height: 0.15, dist: 1.2, drop: 0.3 }, D = Math.PI / 180;
	const cardAt = (yaw, y = 1.3)=>({ center: { x: -Math.sin(yaw * D) * 1.4, y, z: -Math.cos(yaw * D) * 1.4 }, width: 0.75, height: 0.6 });
	const gap = (a, yaw)=>Math.abs(a.yaw - yaw * D) / D - (Math.atan(0.375 / Math.hypot(1.4, 0.3)) + Math.atan(0.25)) / D;
	test('叠着就往近的那边挪到刚好不碰;没叠、卡片在高处、没有卡片都不动', ()=>{
		[[-20, 1], [15, -1], [-3, 1]].forEach(([yaw, side])=>{ const a = hintClear(head, 0, hint, cardAt(yaw)); expect(a.side).toBe(side); expect(gap(a, yaw)).toBeCloseTo(1.5, 4); });
		[cardAt(60), cardAt(10, 3), null].forEach((c)=>expect(hintClear(head, 0.02, hint, c)).toEqual({ yaw: 0.02, side: 0 }));
	});
	test('让着的时候卡片晃过正中、稍稍抬高:不换边、不弹回去;绕过正后方也算得对', ()=>{
		let a = hintClear(head, 0, hint, cardAt(-2)); expect(a.side).toBe(1);
		a = hintClear(head, 0, hint, cardAt(2), a.side); expect(a.side).toBe(1);
		expect(hintClear(head, 0, hint, cardAt(2, 1.9), 1).side).toBe(1);
		const b = hintClear(head, 179 * D, hint, cardAt(-170)); expect(b.side).toBe(-1); expect(Math.cos(b.yaw - 179 * D)).toBeGreaterThan(0.5);
	});
});

describe('HUD 摆位', ()=>{
	test('右手系(three):正前方 −Z 的目标,「右」是 +X、「上」是 +Y;准星角大小固定、与星一样远', ()=>{
		const head = v3(0, 1.6, 0);
		const f = hudFrame(head, v3(0, 1.6, -500));
		near(f.right, v3(1, 0, 0), 1e-12);
		near(f.up, v3(0, 1, 0), 1e-12);
		expect(f.D).toBe(500);
		const r = reticlePose(f, 3.2);
		near(r.pos, v3(0, 1.6, -500), 1e-9);
		expect(r.size / f.D).toBeCloseTo(2 * Math.tan(1.6 * Math.PI / 180), 12);
		const near1 = hudFrame(head, v3(0, 1.6, -0.5));
		expect(near1.D).toBeCloseTo(0.5, 12);
		expect(reticlePose(near1, 3.2).size / near1.D).toBeCloseTo(r.size / f.D, 12);
	});
	test('左手系(Babylon):正前方 +Z 的目标,「右」仍是 +X;名牌在准星右上,卡片在目标右边、离眼不超过 1.45 米', ()=>{
		const head = v3(0, 1.6, 0);
		const f = hudFrame(head, v3(0, 1.6, 800), { handed: 'left' });
		near(f.right, v3(1, 0, 0), 1e-12);
		near(f.up, v3(0, 1, 0), 1e-12);
		const r = reticlePose(f);
		const t = tagPose(f, r.size, TAG_M);
		expect(t.pos.x).toBeGreaterThan(r.pos.x);
		expect(t.pos.y).toBeGreaterThan(r.pos.y);
		const c = cardPose(f, CARD_M, 0.5);
		expect(c.pos.x).toBeGreaterThan(0);
		expect(len(sub(c.pos, head))).toBeLessThan(1.6);
		expect(c.to.x).toBeLessThan(c.pos.x);   // 引线终点在卡片左缘
	});
	test('正对天顶:右向量退化时取水平 +X,不出 NaN', ()=>{
		const f = hudFrame(v3(0, 0, 0), v3(0, 100, 0));
		[f.right, f.up].forEach((u)=>{ expect(Number.isFinite(u.x + u.y + u.z)).toBe(true); });
		expect(Math.abs(dot(f.right, f.dir))).toBeLessThan(1e-9);
	});
});

describe('角度拾取', ()=>{
	const items = [{ key: 'a', pos: v3(0, 0, -100) }, { key: 'b', pos: v3(3, 0, -100) }, { key: 'c', pos: v3(0, 0, 100) }];
	test('取与射线夹角最小、不超过上限的那个;背后的不算;没射线 / 零方向返回 null', ()=>{
		expect(angularPick({ origin: v3(), direction: v3(0, 0, -1) }, items).key).toBe('a');
		expect(angularPick({ origin: v3(), direction: norm(v3(0.028, 0, -1)) }, items).key).toBe('b');
		expect(angularPick({ origin: v3(), direction: v3(0, 1, 0) }, items)).toBe(null);
		expect(angularPick({ origin: v3(), direction: norm(v3(0.06, 0, -1)) }, items, 1)).toBe(null);
		expect(angularPick(null, items)).toBe(null);
		expect(angularPick({ origin: v3(), direction: v3(0, 0, 0) }, items)).toBe(null);
	});
});

describe('查看状态机', ()=>{
	let t = 0;
	const clock = ()=>t;
	const star = (key, extra)=>({ key, ...extra });
	const mk = (over = {})=>{
		const log = [];
		const adapter = {
			label: (x)=>({ title: `名 ${x.key}`, kicker: 'k' }),
			detail: (x)=>({ title: `名 ${x.key}`, rows: [['星等', '1.0']], list: x.list ? { title: '方向', items: [{ id: '0', text: '一' }, { id: '1', text: '二' }] } : null }),
			position: (x)=>v3(0, 0, -10),
			hover: (x)=>log.push(['hover', x && x.key]),
			select: (x)=>log.push(['select', x && x.key]),
			act: (id, x)=>log.push(['act', id, x.key]),
			...over,
		};
		return { ins: createInspector(adapter, { clock }), log };
	};
	beforeAll(()=>setLang('zh'));
	afterAll(()=>setLang('en'));
	beforeEach(()=>{ t = 100; });

	test('指着:名牌带提示、通知模块提亮;同一个对象不重复通知', ()=>{
		const { ins, log } = mk();
		expect(ins.aim(star('a'))).toBe(true);
		expect(ins.tag.title).toBe('名 a');
		expect(ins.tag.hint).toMatch(/扳机/);
		expect(ins.dirty.tag).toBe(true);
		expect(ins.aim(star('a'))).toBe(false);
		expect(ins.aim(null)).toBe(true);
		expect(ins.tag).toBe(null);
		expect(log.filter((l)=>l[0] === 'hover')).toEqual([['hover', 'a'], ['hover', null]]);
	});

	test('扳机:选中出卡;再点同一个(隔得久)= same;很快连按两下 = 锁定,再连按两下 = 解锁;三连按只算一次双击', ()=>{
		const { ins, log } = mk();
		expect(ins.trigger(star('a'))).toBe('select');
		expect(ins.card.title).toBe('名 a');
		expect(ins.layout.buttons.map((b)=>b.id)).toEqual(['card:close', 'card:lock']);
		expect(log).toContainEqual(['select', 'a']);
		t += 1;
		expect(ins.trigger(star('a'))).toBe('same');
		t += DOUBLE_SECONDS / 2;
		expect(ins.trigger(star('a'))).toBe('lock');
		expect(ins.locked).toBe(true);
		expect(ins.card.locked).toBe(true);
		t += 0.1;
		expect(ins.trigger(star('a'))).toBe('same');   // 第三下不再翻转
		t += 0.1;
		expect(ins.trigger(star('a'))).toBe('unlock');
	});

	test('选了别的:锁定解除;点空处:关卡(模块给了天区读数就改成选中那片天区,不可锁定)', ()=>{
		const { ins } = mk();
		ins.trigger(star('a'));
		ins.grip();
		expect(ins.locked).toBe(true);
		t += 1;
		expect(ins.trigger(star('b'))).toBe('select');
		expect(ins.locked).toBe(false);
		t += 1;
		expect(ins.trigger(null, { origin: v3(), direction: v3(0, 0, 1) })).toBe('close');
		expect(ins.selected).toBe(null);
		expect(ins.trigger(null)).toBe('none');
		const sky = mk({ emptyPick: ()=>({ key: 'sky:1', lockable: false }) });
		expect(sky.ins.trigger(null, { origin: v3(), direction: v3(0, 0, 1) })).toBe('select');
		expect(sky.ins.layout.buttons.map((b)=>b.id)).toEqual(['card:close']);   // 天区不可锁:没有锁定键
		expect(sky.ins.grip()).toBe('none');
		t += 0.1;
		expect(sky.ins.trigger(null, { origin: v3(), direction: v3(0, 0, 1) })).toBe('none');   // 连按两下也不锁
		expect(sky.ins.locked).toBe(false);
	});

	test('握把:没选中时选中指着的那个并锁定;再按解锁', ()=>{
		const { ins } = mk();
		expect(ins.grip()).toBe('none');
		ins.aim(star('c'));
		expect(ins.grip()).toBe('lock');
		expect(ins.selected.key).toBe('c');
		expect(ins.grip()).toBe('unlock');
	});

	test('卡片按钮:悬停、关闭、锁定、列表项交给模块执行;按下亮一下再恢复', ()=>{
		const { ins, log } = mk();
		ins.trigger(star('pd', { list: true }));
		const uvOf = (id)=>{ const b = ins.layout.buttons.find((x)=>x.id === id); return { u: (b.x + b.w / 2) / CARD_W, v: 1 - (b.y + b.h / 2) / CARD_H }; };
		expect(ins.cardHoverAt(uvOf('card:item:1'))).toBe(true);
		expect(ins.cardHover).toBe('card:item:1');
		expect(ins.cardHoverAt(uvOf('card:item:1'))).toBe(false);
		expect(ins.cardClick(uvOf('card:item:1'))).toBe('card:item:1');
		expect(log).toContainEqual(['act', '1', 'pd']);
		expect(ins.pressed).toBe('card:item:1');
		ins.tick(0.2);
		expect(ins.pressed).toBe(null);
		expect(ins.cardClick(uvOf('card:lock'))).toBe('card:lock');
		expect(ins.locked).toBe(true);
		expect(ins.cardClick({ u: 0.5, v: 0.001 })).toBe(null);   // 卡片下面透明处
		expect(onCardBody(ins.layout, 0.001)).toBe(false);
		expect(onCardBody(ins.layout, 0.99)).toBe(true);
		expect(ins.cardClick(uvOf('card:close'))).toBe('card:close');
		expect(ins.selected).toBe(null);
	});

	test('卡片随读数刷新(按指纹,没变不重画);换语言 relabel 后按钮字跟着换', ()=>{
		let mag = '1.0';
		const { ins } = mk({ detail: (x)=>({ title: x.key, rows: [['星等', mag]] }) });
		ins.trigger(star('a'));
		ins.dirty.card = false;
		ins.tick(0.5);
		expect(ins.dirty.card).toBe(false);
		mag = '1.1';
		ins.tick(0.5);
		expect(ins.dirty.card).toBe(true);
		expect(ins.card.rows[0][1]).toBe('1.1');
		expect(ins.layout.buttons.find((b)=>b.id === 'card:lock').label).toMatch(/锁定/);
		setLang('en');
		ins.relabel();
		expect(ins.layout.buttons.find((b)=>b.id === 'card:lock').label).toBe('Lock to center');
		setLang('zh');
	});

	test('模块接口出错:不拖垮状态机', ()=>{
		const boom = ()=>{ throw new Error('x'); };
		const { ins } = mk({ label: boom, detail: boom, position: boom, hover: boom, select: boom });
		expect(ins.aim(star('a'))).toBe(true);
		expect(ins.tag.title).toBe('a');
		expect(ins.trigger(star('a'))).toBe('select');
		expect(ins.card.title).toBe('a');
		expect(ins.selectedPosition()).toBe(null);
	});
});

describe('卡片版面', ()=>{
	const longList = (n, active = -1)=>Array.from({ length: n }, (_, i)=>({ id: `${i}`, text: `顺向 ${i}°00′ 太阳 → 木星 120° 右`, sub: `2031-04-${String(1 + (i % 28)).padStart(2, '0')} 08:33:20`, active: i === active }));
	test('长名单分页:每页不越出画布,翻页键能翻到每一条;翻到头的键点不动', ()=>{
		const items = longList(32);
		const lay0 = layoutCard({ title: 't', rows: [['a', 'b'], ['c', 'd']], list: { title: 'l', items }, footer: 'f' });
		expect(lay0.list.pages).toBeGreaterThan(1);
		expect(lay0.list.page).toBe(0);
		expect(lay0.overflow).toBe(false);
		expect(lay0.list.pager.text).toMatch(/^1–\d+ \/ 32$/);
		const seen = new Set();
		for(let pg = 0; pg < lay0.list.pages; pg += 1){
			const lay = layoutCard({ title: 't', rows: [['a', 'b'], ['c', 'd']], list: { title: 'l', items, page: pg }, footer: 'f' });
			expect(lay.overflow).toBe(false);
			expect(lay.height).toBeLessThanOrEqual(CARD_H);
			lay.list.items.forEach((b)=>seen.add(b.id));
			const prev = lay.buttons.find((b)=>b.id === 'card:page:prev');
			const next = lay.buttons.find((b)=>b.id === 'card:page:next');
			expect(prev.off).toBe(pg === 0);
			expect(next.off).toBe(pg === lay0.list.pages - 1);
			const at = (b)=>hitCard(lay, (b.x + b.w / 2) / CARD_W, 1 - (b.y + b.h / 2) / CARD_H);
			expect(at(prev)).toBe(pg === 0 ? null : prev);
		}
		expect(seen.size).toBe(32);
		expect(hitCard(lay0, NaN, 0.5)).toBe(null);
	});
	test('射线偏出一点点照样点得中,认最近的一颗;落在两项正中间也有归属;离得远的不算', ()=>{
		const lay = layoutCard({ title: 'x', rows: [], list: { title: 't', items: [{ id: 'a', text: '甲' }, { id: 'b', text: '乙' }] } }), [a, b] = ['a', 'b'].map((k)=>lay.buttons.find((x)=>x.id === `card:item:${k}`));
		const at = (x, y)=>{ const h = hitCard(lay, x / CARD_W, 1 - y / CARD_H); return h ? h.id : null; }, gap = b.y - a.y - a.h;
		expect(gap).toBeGreaterThanOrEqual(12); expect(a.h).toBeGreaterThanOrEqual(76);
		expect([at(a.x + 90, a.y + a.h + 2), at(a.x + 90, b.y - 2), at(a.x - 8, a.y + 9), at(a.x - 30, a.y + 9)]).toEqual(['card:item:a', 'card:item:b', 'card:item:a', null]);
	});
	test('名牌底下那句与卡片脚注:两种语言、手与手柄,一行都放得下,不带省略号', ()=>{
		['zh', 'en'].forEach((lang)=>{ setLang(lang); [true, false].forEach((hands)=>{
			const ins = createInspector({ pick: ()=>null, label: (t)=>({ title: t.key }), detail: ()=>({ title: 'x', rows: [] }), position: ()=>({ x: 0, y: 0, z: -1 }), hands: ()=>hands });
			ins.aim({ key: 'b:Sun' }); ins.show({ key: 'b:Sun' });
			expect(wrapText(ins.tag.hint, 36, TAG_W - 148, 1)).toEqual([ins.tag.hint]); expect(wrapText(ins.card.footer, 26, CARD_W - 88, 1)).toEqual([ins.card.footer]);
		}); });
		setLang('en');
	});
	test('每条的日期时刻单独一行、不截断;没指定页就翻到正在播的那条', ()=>{
		const items = longList(32, 27);
		const lay = layoutCard({ title: 't', rows: [], list: { title: 'l', items } });
		const act = lay.list.items.find((b)=>b.on);
		expect(act && act.id).toBe('card:item:27');
		expect(act.sub).toEqual(['2031-04-28 08:33:20']);
		expect(act.lines.join('')).not.toMatch(/…/);
	});
	test('星摘在手上:卡片上方出「放回天上」', ()=>{
		const lay = layoutCard({ title: 't', rows: [['a', 'b']], held: true, actions: { ret: '放回天上' } });
		const b = lay.buttons.find((x)=>x.id === 'card:return');
		expect(b && b.label).toBe('放回天上');
		expect(layoutCard({ title: 't', rows: [] }).buttons.some((x)=>x.id === 'card:return')).toBe(false);
		// 拿起 / 放回时分页不变(第 3 页还是那几条)
		const items = Array.from({ length: 40 }, (_, i)=>({ id: `card:item:${i}`, text: `方向 ${i} 一条比较长的说明文字`, sub: '2030-01-01 12:00:00' }));
		const a = layoutCard({ title: 't', rows: [['a', 'b']], list: { title: 'L', items, page: 2 } });
		const h = layoutCard({ title: 't', rows: [['a', 'b']], held: true, actions: { ret: 'r' }, list: { title: 'L', items, page: 2 } });
		expect(h.list.pages).toBe(a.list.pages);
		expect(h.list.items.map((x)=>x.id)).toEqual(a.list.items.map((x)=>x.id));
	});
});

test('拿着星往外抛:射线扫过「放回天上」照样算抛,指在卡片别的按钮上才当作要去点它', ()=>{
	const card = { title: 'x', rows: [['a', 'b']], lockable: true, held: true, actions: { lock: 'L', ret: 'R' }, footer: '' };
	const lay = layoutCard(card);
	const on = (id)=>{ const b = lay.buttons.find((x)=>x.id === id); return cardStopsToss(lay, (b.x + b.w / 2) / CARD_W, 1 - (b.y + b.h / 2) / CARD_H); };
	expect(on('card:return')).toBe(false);
	expect(on('card:lock')).toBe(true);
	expect(cardStopsToss(lay, 0.5, 0.01)).toBe(false);
});

test('英文的宿名 = 拼音 + 译名,二十八个都有、互不相同;星表里的内部写法换成通行写法', ()=>{
	const { mansionName, starCode, englishName } = require('../questI18n');
	const all = [...'角亢氐房心尾箕斗牛女虚危室壁奎娄胃昴毕觜参井鬼柳星张翼轸'].map((c)=>`${c}宿`);
	setLang('zh');
	expect(all.map(mansionName)).toEqual(all);
	setLang('en');
	const en = all.map(mansionName);
	expect(new Set(en).size).toBe(28);
	en.forEach((n)=>expect(n).toMatch(/^[A-Zü][a-zü]+ · [A-Z][A-Za-z ]+$/));
	expect(mansionName('亢宿')).toBe('Kang · Neck');
	expect(mansionName('危')).toBe('Wei · Rooftop');
	expect([',kaVir', ',41Ari', ',omiCet', ',omeCap', ',th-1Eri', ',xi-2Cet', ',M44', ',NGC869', 'bsc5-424', 'Sirius', '', null].map(starCode))
		.toEqual(['κ Vir', '41 Ari', 'ο Cet', 'ω Cap', 'θ¹ Eri', 'ξ² Cet', 'M 44', 'NGC 869', 'HR 424', 'Sirius', '', '']);
	expect(englishName(',41Ari', '胃宿一')).toBe('41 Ari');
	setLang('zh');
});

describe('信息卡放哪边 / 英文详情不出半中半英', ()=>{
	test('菜单开着:会叠上的卡片抬到面板上沿以上、远近不变;左右错得开的、本来就高的不动', ()=>{
		const head = v3(0, 1.6, 0);
		const alt = (p)=>Math.atan2(p.y - head.y, Math.hypot(p.x, p.z)) * 180 / Math.PI;
		const dist = (p)=>Math.hypot(p.x, p.y - head.y, p.z);
		const over = { center: v3(0, 1.1, -1.1), width: 1.05, height: 0.72 };
		const rim = alt(over.center) + Math.atan(0.36 / dist(over.center)) * 180 / Math.PI;
		const at = (deg, az = 0)=>hudFrame(head, v3(Math.sin(az) * Math.cos(deg * Math.PI / 180) * 800, 1.6 + Math.sin(deg * Math.PI / 180) * 800, -Math.cos(az) * Math.cos(deg * Math.PI / 180) * 800));
		const low = cardPose(at(8), CARD_M, 0.6, { over });
		const plain = cardPose(at(8), CARD_M, 0.6);
		expect(alt(plain.pos) - Math.atan(plain.h / 2 / dist(plain.pos)) * 180 / Math.PI).toBeLessThan(rim);
		expect(alt(low.pos) - Math.atan(low.h / 2 / dist(low.pos)) * 180 / Math.PI).toBeCloseTo(rim + 2, 6);
		expect(dist(low.pos)).toBeCloseTo(dist(plain.pos), 9);
		expect(low.to.y - plain.to.y).toBeCloseTo(low.pos.y - plain.pos.y, 9);
		expect(cardPose(at(8, 2), CARD_M, 0.6, { over }).pos).toEqual(cardPose(at(8, 2), CARD_M, 0.6).pos);
		expect(cardPose(at(60), CARD_M, 0.6, { over }).pos).toEqual(cardPose(at(60), CARD_M, 0.6).pos);
		// 手正指着的卡片平时不动,可压着面板时得让:让开以后就不再算压着(不然它每帧都重摆,手底下的按钮跟着跑)
		expect([plain, low, cardPose(at(8, 2), CARD_M, 0.6), cardPose(at(60), CARD_M, 0.6)].map((p)=>onPanel(head, p.pos, p.w, p.h, over))).toEqual([true, false, false, false]);
	});
	test('side −1:卡片在目标左边,引线终点在卡片右缘', ()=>{
		const f = hudFrame(v3(0, 1.6, 0), v3(0, 1.6, -100));
		const r = cardPose(f, CARD_M, 0.5);
		const l = cardPose(f, CARD_M, 0.5, { side: -1 });
		expect(r.pos.x).toBeGreaterThan(0);
		expect(l.pos.x).toBeLessThan(0);
		expect(l.pos.x).toBeCloseTo(-r.pos.x, 9);
		expect(l.to.x).toBeGreaterThan(l.pos.x);
	});
	test('平面版的整句说明整句换;剩中文的值整行略去,名称行保留', ()=>{
		const { trTerm, trRows } = require('../questI18n');
		setLang('en');
		expect(trTerm('二十八宿图层星点，随当前时间与观测地投影到真实可见天空。')).toBe('A lunar mansion star, projected onto the real visible sky for the current time and place.');
		expect(trTerm('火星的位置来自瑞士星历，并结合当前经纬度换算为地平坐标。')).toMatch(/^Mars: position from the Swiss Ephemeris/);
		expect(trRows([['具体名称', '氐宿一'], ['说明', '一句没有对照的中文'], ['星等', '2.7']])).toEqual([['Name', 'Zubenelgenubi'], ['Magnitude', '2.7']]);
		expect(trRows([['具体名称', '没有译名的一颗'], ['说明', '一句没有对照的中文']])).toEqual([['Name', '没有译名的一颗']]);
		expect(trTerm('尾火虎')).toBe('Wei Fire Tiger');
		expect(trTerm('角木蛟')).toBe('Jiao Wood Jiao-dragon');
		expect(trTerm('轸水蚓')).toBe('Zhen Water Earthworm');
		setLang('zh');
		expect(trRows([['说明', '一句没有对照的中文']])).toEqual([['说明', '一句没有对照的中文']]);
		setLang('en');
	});
});

describe('术语细节:斜杠两侧空格 / 天顶两义', ()=>{
	test('「赤经 / 赤纬」→ RA / Dec;数据里的天顶 = MC,场景标记的天顶 = Zenith', ()=>{
		const { trTerm } = require('../questI18n');
		const { sceneEnglish } = require('../questCanvasLang');
		setLang('en');
		expect(trTerm('赤经 / 赤纬')).toBe('RA / Dec');
		expect(trTerm('升/中天/落(估算)')).toBe('Rise / transit / set (est.)');
		expect(trTerm('天顶')).toBe('MC');
		expect(sceneEnglish('天顶')).toBe('Zenith');
	});
});

describe('名牌 / 信息卡在头显里看得清', ()=>{
	// 记下画布上用过的每个字号(像素),其余绘制调用都吞掉
	const recorder = ()=>{
		const sizes = [];
		const g = new Proxy({}, {
			get: (t, k)=>{
				if(k === 'measureText'){ return (str)=>({ width: `${str}`.length * 20 }); }
				if(k in t){ return t[k]; }
				return ()=>{};
			},
			set: (t, k, v)=>{
				if(k === 'font'){ const m = /(\d+)px/.exec(v); if(m){ sizes.push(Number(m[1])); } }
				t[k] = v;
				return true;
			},
		});
		return { g, sizes };
	};
	const degOf = (px, canvasW, deg)=>px / canvasW * deg;
	test('最小的字也有 0.55° 以上(头显一度约 25 像素;原来名牌 12° 宽时小字只有 0.35°,指向远处的星时发糊)', ()=>{
		const t = recorder();
		drawTag(t.g, { title: 'Sirius', kicker: 'Star', hint: 'Trigger to select' });
		expect(t.sizes.length).toBeGreaterThan(0);
		expect(degOf(Math.min(...t.sizes), TAG_W, TAG_DEG)).toBeGreaterThan(0.55);
		const c = recorder();
		const card = { title: 'Sirius', subtitle: 'α CMa', kicker: 'Star', rows: [['Magnitude', '−1.46']], list: { title: 'l', items: [{ id: '1', text: 'x' }], more: (n)=>`${n}` }, footer: 'f', actions: { lock: 'Lock' } };
		drawCard(c.g, card, layoutCard(card), null, null);
		expect(c.sizes.length).toBeGreaterThan(3);
		expect(degOf(Math.min(...c.sizes), CARD_W, CARD_DEG)).toBeGreaterThan(0.55);
	});
	test('抬头的类别写不下就省掉前半截,副名折第二行、底下的行跟着往下让:哪样都不截成半句', ()=>{
		expect(lastParts('Armillary sphere · The nearest star', 28, 480)).toBe('The nearest star');
		expect(lastParts('Armillary sphere · Star', 28, 480)).toBe('Armillary sphere · Star');
		const card = (subtitle)=>({ title: 'Sun', subtitle, kicker: 'x', rows: [['Altitude', '10°']], actions: { lock: 'Lock to center' } });
		const one = layoutCard(card('Circles the zodiac in about 27 days.')), two = layoutCard(card('Above the horizon makes a day chart; below, a night chart.'));
		expect([one.sub.length, two.sub.length]).toEqual([1, 2]);
		expect(two.sub.join(' ')).toBe('Above the horizon makes a day chart; below, a night chart.');
		expect(two.rows[0].y - one.rows[0].y).toBe(42);
	});
	test('名牌 / 卡片在任何深度都保持这个角宽', ()=>{
		[0.5, 2.2].forEach((D)=>{
			const f = hudFrame(v3(0, 1.6, 0), v3(0, 1.6, -D / 0.95));
			const t = tagPose(f, reticlePose(f).size, TAG_M);
			const w = TAG_M.width * t.k;
			expect(2 * Math.atan(w / 2 / f.D) * 180 / Math.PI).toBeCloseTo(TAG_DEG, 6);
		});
		const f = hudFrame(v3(0, 1.6, 0), v3(0, 1.6, -800));
		const c = cardPose(f, CARD_M, 0.5);
		expect(2 * Math.atan(c.w / 2 / 1.45) * 180 / Math.PI).toBeCloseTo(CARD_DEG, 6);
	});
});

test('信息卡背着指它的手放;星在眼前挪开较多(锁定后转到正中)再判一次,手在哪边按选中那一刻记', ()=>{
	const head = v3(0, 1.6, 0);
	const at = (yaw)=>hudFrame(head, add(head, v3(Math.sin(yaw * Math.PI / 180) * 800, 0, -Math.cos(yaw * Math.PI / 180) * 800)));
	const hand = v3(0.18, 1.35, -0.3);   // 右手伸在身前:看右前方的星时,手其实在视线左边
	const asked = [];
	const st = {};
	const side = (key, yaw)=>cardSide(st, key, at(yaw), ()=>{ asked.push(key); return hand; });
	expect(side('a', 45)).toBe(1);
	expect(side('a', 40)).toBe(1);     // 挪得不多:不换
	expect(side('a', 0)).toBe(-1);     // 转到正前方:手在右边,卡换到左边
	expect(side('a', 31)).toBe(-1);    // 手几乎正对着它:两边都行就不换
	expect(asked).toEqual(['a']);
	expect(side('b', 0)).toBe(-1);
	expect(cardSide({}, 'c', at(0), ()=>null)).toBe(1);
});

test('名牌背着信息卡放:卡在右边就放左边,卡在左边 / 没有卡片放右边(两种手系都按看上去的左右)', ()=>{
	['right', 'left'].forEach((handed)=>{
		const head = v3(0, 1.6, 0);
		const f = hudFrame(head, v3(0, 1.6, handed === 'left' ? 800 : -800), { handed });
		const ret = reticlePose(f).size;
		const cardRight = add(add(head, scale(f.dir, 1.45)), scale(f.right, 0.4));
		const cardLeft = add(add(head, scale(f.dir, 1.45)), scale(f.right, -0.4));
		expect(tagSide(f, cardRight)).toBe(-1);
		expect(tagSide(f, cardLeft)).toBe(1);
		expect(tagSide(f, null)).toBe(1);
		const centre = add(head, scale(f.dir, f.D));
		const l = tagPose(f, ret, TAG_M, undefined, -1);
		const r = tagPose(f, ret, TAG_M);
		expect(dot(sub(l.pos, centre), f.right)).toBeLessThan(0);
		expect(dot(sub(r.pos, centre), f.right)).toBeGreaterThan(0);
		expect(dot(sub(l.pos, centre), f.up)).toBeCloseTo(dot(sub(r.pos, centre), f.up), 9);
	});
});

test('信息卡:标签放不下折两行,不截断;行高跟着加', ()=>{
	const lay = layoutCard({ title: 't', rows: [['Azimuth / altitude', '1° / 2°'], ['RA', '3h']] });
	expect(lay.rows[0].labelLines).toEqual(['Azimuth /', 'altitude']);
	expect(lay.rows[0].h).toBeGreaterThan(lay.rows[1].h);
	expect(lay.rows[1].y).toBe(lay.rows[0].y + lay.rows[0].h);
});

// 行标签取自主仓的组件(天文馆的卡片见 skyInspect.test.js):那边改了叫法,英文界面就会漏出中文 —— 直接读它们的源码,逐个换成英文看还有没有汉字
test('信息卡每一行的标签都有英文(3D 星盘、天球、主限天球)', ()=>{
	const fs = require('fs');   // eslint-disable-line global-require
	const path = require('path');   // eslint-disable-line global-require
	const i18n = require('../questI18n');   // eslint-disable-line global-require
	const root = path.resolve(__dirname, '../../components');
	const sources = ['astro3d/skyball/detail.js', 'astro3d/astro3dMain/interaction.js', 'astro3d/pdSphere/selection.js', 'astro3d/pdSphere/setupView.js', 'astro3d/AstroPDSphere.js'];
	const labels = new Set();
	sources.forEach((f)=>{
		const src = fs.readFileSync(path.join(root, f), 'utf8').replace(/\/\/.*$/gm, '');
		(src.match(/\[\s*'[^'\n]*[一-鿿][^'\n]*'\s*,\s*[^'\s]/g) || []).forEach((m)=>labels.add(m.match(/'([^']*)'/)[1]));
	});
	expect(labels.size).toBeGreaterThanOrEqual(5);      // 其余的行标签由各自的说明文件给,见 uiEnglish / questCanvasLang 的测试
	i18n.setLang('en');
	const left = [...labels].filter((t)=>/[㐀-鿿]/.test(i18n.trRows([[t, 'x']])[0][0]));
	i18n.setLang('zh');
	expect(left).toEqual([]);
});
test('量角时名牌说的是「记下这一点」,不是「详情」', ()=>{
	const at = (marks)=>{ const ins = createInspector({ hands: ()=>true, label: ()=>({ title: 'x', marks }) }); ins.aim({ key: 'a' }); return ins.tag.hint; };
	expect(at(true)).toMatch(/记下这一点|mark this point/); expect(at(false)).toMatch(/详情|details/);
});
