// 主限法的时间带:点的大小与桌面版同一套分级、离拖到的岁数最近的挑的是桌面版那一条;挤在一处的留要紧的,找的时候一条不少;
// 几千条也排得快、画得少;面板状态里只交一个编号。
import fs from 'fs';
import path from 'path';
import { STRIP_ID, STRIP_PX, LANE_PX, TODAY, dotSpecOf, isMajor, nearestAt, placeDots, createPdStrip } from '../xr/pdStrip';
import { rowsByAge } from '../xr/pdInspect';
import { layoutPanel, panelSignature, textWidth } from '../xr/xrPanel';
import { setLang } from '../questI18n';
import { isConverseRow, nearestRowIndexByAge, rowDateMs } from '../../components/astro3d/pdSphereMath';
import FIXTURE from '../../components/astro3d/__tests__/__fixtures__/pd3d.alcabitius.json';

const BIRTH = rowDateMs('1990-03-13 12:30:00');
const { rows } = FIXTURE;
const order = rowsByAge(rows, BIRTH);
// 编一张更挤的:n 条,岁数集中在几段
const crowd = (n)=>Array.from({ length: n }, (_, i)=>({ arc: (i % 2 ? -1 : 1) * (1 + (i * 37 % 900) / 10), prom: ['N_Sun_0', 'D_Mars_60', 'N_Jupiter_180', 'T_Mars_Aries', 'N_Pluto_0', 'S_Moon_90'][i % 6], sig: 'N_Asc_0', date: '' }));
beforeEach(()=>setLang('zh'));
afterAll(()=>setLang('zh'));

test('一次推运有多要紧:与桌面版时间轴的分级逐字一样', ()=>{
	const src = fs.readFileSync(path.join(process.cwd(), 'src/components/astro3d/AstroPDSphere.js'), 'utf8');
	const body = /function dotSpecOf\(row\)\{([\s\S]*?)\n\}/.exec(fs.readFileSync(path.join(process.cwd(), 'src/components/astro3d/pdTimelineModel.js'), 'utf8'));
	expect(body).toBeTruthy();
	const theirs = new Function('row', body[1]);
	rows.concat(crowd(60), [{ prom: '' }, { prom: 'A_Venus' }, { prom: 'C_Sun' }, { prom: 'N_Saturn_180' }, { prom: 'Mercury' }, { prom: '★Regulus' }]).forEach((r)=>expect(dotSpecOf(r)).toEqual(theirs(r)));
	expect(src).toContain("DIRECT_HEX = '#ffd700'"); expect(src).toContain("CONVERSE_HEX = '#00e0e0'"); expect(src).toContain(`stroke="${TODAY}"`);
	expect([isMajor({ prom: 'N_Sun_0' }), isMajor({ prom: 'N_Saturn_180' }), isMajor({ prom: 'N_Neptune_0' }), isMajor({ prom: 'D_Sun_60' })]).toEqual([true, true, false, false]);
});

test('离一个岁数最近的那条:与桌面版挑的同一条(一样近、同一天的也是)', ()=>{
	const pick = (list, o, a)=>{ const i = nearestAt(o, a); return i < 0 ? -1 : o[i].idx; };
	for(let a = -2; a <= 130; a += 0.83){ expect([a, pick(rows, order, a)]).toEqual([a, nearestRowIndexByAge(rows, a, BIRTH)]); }
	const ties = [5, 3, 3, 8, 5, 3].map((arc)=>({ arc, prom: 'N_Sun_0', sig: 'N_Moon_0', date: '' })), o = rowsByAge(ties, NaN);
	[-1, 3, 4, 4.0001, 5, 6.5, 6.4999, 99].forEach((a)=>expect([a, pick(ties, o, a)]).toEqual([a, nearestRowIndexByAge(ties, a, NaN)]));
	expect([nearestAt([], 3), nearestAt(null, 3), nearestAt(o, NaN)]).toEqual([-1, -1, -1]);
});

describe('点怎么排', ()=>{
	test('上一道顺推、下一道逆推;位置按岁数;超出年限的不画;同一行里的不叠成一团', ()=>{
		[50, 100, 360].forEach((years)=>{
			const p = placeDots(rows, order, years), inside = order.filter((o)=>o.age <= years);
			expect(p.at.size).toBe(inside.length);
			expect(p.dots[0].length + p.dots[1].length + p.merged).toBe(inside.length);
			inside.forEach((o)=>{ const s = p.at.get(o.idx); expect(s.lane).toBe(isConverseRow(rows[o.idx]) ? 1 : 0); expect(Math.abs(s.d.t - o.age / years) * STRIP_PX).toBeLessThan(0.52); });
			p.dots.forEach((list)=>{
				[-9, 9, 27, -27].forEach((dy)=>{
					const xs = list.filter((d)=>d.dy === dy).sort((a, b)=>a.t - b.t);
					for(let i = 1; i < xs.length; i += 1){ expect((xs[i].t - xs[i - 1].t) * STRIP_PX).toBeGreaterThan((xs[i].r + xs[i - 1].r) * 0.55); }
				});
				list.filter((d)=>d.t * STRIP_PX - d.r < 123).forEach((d)=>expect(LANE_PX / 2 + d.dy - d.r).toBeGreaterThan(37));      // 让开左上角那两个字
				list.forEach((d)=>{ expect(LANE_PX / 2 + d.dy - d.r).toBeGreaterThan(0); expect(LANE_PX / 2 + d.dy + d.r).toBeLessThan(LANE_PX); });
			});
		});
	});
	test('挤在一处的留要紧的:日月、行星的合与冲一个不丢,让位的都是小的;要紧的画在上面', ()=>{
		const p = placeDots(rows, order, 100), drawn = new Set([].concat(...p.dots)), lost = order.filter((o)=>o.age <= 100 && !drawn.has(p.at.get(o.idx).d));
		expect(lost.length).toBe(p.merged);
		expect([p.merged, p.merged < rows.length * 0.15]).toEqual([p.merged, true]);
		expect(lost.some((o)=>isMajor(rows[o.idx]))).toBe(false);
		p.dots.forEach((list)=>{ for(let i = 1; i < list.length; i += 1){ expect(list[i].r).toBeGreaterThanOrEqual(list[i - 1].r); } });
	});
	test('今天那条线右边的字写得清:小点让开,要紧的一个不丢;别处的点一个不挪', ()=>{
		[12, 36.8, 41.7, 88].forEach((age)=>{
			const now = Math.round(age / 100 * STRIP_PX), p = placeDots(rows, order, 100, now), q = placeDots(rows, order, 100), drawn = new Set([].concat(...p.dots));
			const over = p.dots[0].filter((d)=>d.t * STRIP_PX + d.r > now + 9 && d.t * STRIP_PX - d.r < now + 79 && d.dy - d.r < -15.5);
			expect(over.every((d)=>d.r >= 3.6 * 2.2 - 0.1)).toBe(true);
			expect([age, over.length <= 2]).toEqual([age, true]);
			order.filter((o)=>o.age <= 100 && isMajor(rows[o.idx])).forEach((o)=>expect(drawn.has(p.at.get(o.idx).d)).toBe(true));
			expect(p.dots[1]).toEqual(q.dots[1]);
		});
	});
	test('几千条也不多画、也不慢', ()=>{
		const many = crowd(6000), o = rowsByAge(many, NaN);
		placeDots(many, o, 100);
		const t = Date.now();
		let p = null;
		for(let i = 0; i < 10; i += 1){ p = placeDots(many, o, 100); }
		expect((Date.now() - t) / 10).toBeLessThan(25);
		expect(p.dots[0].length + p.dots[1].length).toBeLessThan(1300);
		expect(p.at.size).toBe(6000);
	});
});

describe('交给面板的那一行', ()=>{
	const row = (o = {})=>createPdStrip().track({ rows, order, years: 100, today: 36.8, ...o });
	test('两道写着顺推 / 逆推,年岁从 0 到年限、写得开;红线是今天,出了年限就没有', ()=>{
		[50, 80, 100, 120, 150, 200, 300, 360].forEach((years)=>{
			const t = row({ years });
			expect(t.id).toBe(STRIP_ID);
			expect(t.lanes.map((l)=>l.label)).toEqual(['顺推', '逆推']);
			expect(t.ticks[0]).toEqual({ t: 0, label: '0' });
			for(let i = 1; i < t.ticks.length; i += 1){ expect((t.ticks[i].t - t.ticks[i - 1].t) * STRIP_PX).toBeGreaterThan(textWidth(t.ticks[i].label, 30) + 30); }
			expect(t.ticks.length).toBeGreaterThan(5);
			expect(t.ticks[t.ticks.length - 1].t).toBeLessThanOrEqual(1);
			expect(t.marks).toEqual([{ t: Math.round(36.8 / years * 1e4) / 1e4, color: '#ff6b6b', label: '今' }]);
		});
		expect(row({ years: 30 }).marks).toEqual([]); expect(row({ today: -3 }).marks).toEqual([]); expect(row({ today: NaN }).marks).toEqual([]);
		setLang('en');
		const t = row();
		expect([...t.lanes.map((l)=>l.label), t.marks[0].label]).toEqual(['Direct', 'Converse', 'Now']);
		expect(textWidth('Now', 30)).toBeLessThan(70);
	});
	test('正看着的、正拖到的亮着(挤掉没画的也亮得出来);竖线只在有岁数时有,不出两头', ()=>{
		const p = placeDots(rows, order, 100), hidden = order.find((o)=>o.age < 100 && ![].concat(...p.dots).includes(p.at.get(o.idx).d)).idx, a = order[10].idx;
		const t = row({ lit: [a, hidden, 99999], value: 1.4 }), lit = [].concat(...t.lanes.map((l)=>l.dots)).filter((d)=>d.lit);
		expect(lit).toHaveLength(2);
		expect(t.value).toBe(1);
		expect('value' in row()).toBe(false); expect('value' in row({ value: NaN })).toBe(false);
	});
	test('没变就还是原来那份;换了选中只加亮点;换了类 / 年限 / 语言才重排', ()=>{
		const s = createPdStrip(), get = (o)=>s.track({ rows, order, years: 100, today: 30, lit: [], ...o });
		const a = get();
		expect(get().lanes).toBe(a.lanes); expect(get().ticks).toBe(a.ticks);
		expect(get({ value: 0.3 }).lanes).toBe(a.lanes);
		const b = get({ lit: [order[3].idx] });
		expect(b.lanes).not.toBe(a.lanes);
		expect(panelSignature({ a: get({ lit: [order[3].idx] }) })).toBe(panelSignature({ a: b }));
		const sigs = [get(), b, get({ years: 50 }), get({ order: order.slice(0, 5) })].map((x)=>panelSignature({ over: { events: [{ track: x }] } }));
		expect(new Set(sigs).size).toBe(4);
		setLang('en');
		expect(sigs).not.toContain(panelSignature({ over: { events: [{ track: get() }] } }));
	});
	test('面板状态里只写一个编号:几百个点不逐个写出来(每秒要转成文字比几次)', ()=>{
		const t = row(), n = panelSignature(t).length;
		expect(t.lanes[0].dots.length + t.lanes[1].dots.length).toBeGreaterThan(400);
		expect(n).toBeLessThan(900);
		expect(Object.keys(t.lanes)).toEqual(['0', '1']);
	});
	test('排进面板:整行宽、两道加年岁共 210', ()=>{
		const l = layoutPanel({ title: 'x', tab: 'events', events: { tab: 'x', cats: [], items: [] }, over: { events: [{ track: row() }] } }), b = l.buttons.find((x)=>x.id === STRIP_ID);
		expect([b.w - b.track.pad * 2, b.h, b.kind]).toEqual([STRIP_PX, 210, 'track']);
	});
	test('空表:带子还在,没有点', ()=>{
		const t = createPdStrip().track({ rows: [], order: [], years: 100, today: 30, lit: [-1] });
		expect(t.lanes.map((l)=>l.dots.length)).toEqual([0, 0]);
	});
});
