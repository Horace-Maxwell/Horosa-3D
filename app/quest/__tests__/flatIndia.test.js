// 平面盘 · 印度盘:格子的几何与第几宫照桌面版三种盘式逐格核对;入参与桌面版取盘用的同一份缺省;一格里几颗星都摆得下、不出格、不压号;
// 报出来的落点在该在的那一格;资料卡中英两种写法。画面另在无头浏览器里看过。
jest.mock('dva', ()=>({ fetch: jest.fn(()=>Promise.reject(new Error('network must not be touched'))) }));
jest.mock('../../utils/backendIdentity', ()=>({ renegotiateLocalServerRoot: jest.fn(async ()=>null) }));

import fs from 'fs';
import path from 'path';
import * as AstroText from '../../constants/AstroText';
import { NORTH_HOUSE_POLYGONS } from '../../components/astro/IndiaNorthChart';
import { EAST_SLOT_POLYGONS, eastSlotOfSign } from '../../components/astro/IndiaEastChart';
import { SIGN_NAMES, getAscSignNumber, getHouseNumberForSign, getObjectLabel, getObjectsBySign } from '../../components/astro/IndiaSouthChart';
import { fieldsToParams } from '../../components/astro/indiaChart/request';
import { getLang, setLang } from '../questI18n';
import { placeRecord, profileToFields } from '../questProfile';
import { INDIA_OPTIONAL_KEYS, indiaParams } from '../engine/javaWire';
import * as India from '../xr/flat/wheelIndia';
import BOARDS from './helpers/indiaBoards.json';

const { KEY, LABEL, STYLES, POINTS, askBoard, boardParams, cellsOf, dm, draw, edgesOf, facts, packCell, readBoard, spanOf } = India;
const IDS = Object.keys(POINTS);
const fieldsOf = ()=>profileToFields({ id: 'p1', name: '甲', gender: 1, date: '1990-05-17', time: '13:20:00', zone: '+08:00', place: placeRecord({ name: '上海', gpsLat: 31.22, gpsLon: 121.47 }), hsys: 1, zodiacal: 0, siderealAyanamsa: '' });
const inside = ([x, y], poly, slack = 0)=>edgesOf(poly, -slack).every(([nx, ny, d])=>nx * x + ny * y >= d - 1e-9);
const sameShape = (a, b)=>{
	const key = (poly)=>poly.map((p)=>p.map((n)=>Math.round(n * 100) / 100 + 0).join(',')).sort();
	expect(key(a)).toEqual(key(b));
};
const parsed = (text)=>text.split(' ').map((p)=>p.split(',').map(Number));

const was = getLang();
afterEach(()=>setLang(was));

describe('格子照桌面版', ()=>{
	it('北印:宫位钉死、星座跟着上升走', ()=>{
		for(let asc = 1; asc <= 12; asc += 1){
			const cells = cellsOf('north', asc);
			expect(cells.map((c)=>c.house).sort((a, b)=>a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
			cells.forEach((c)=>{ sameShape(c.poly, parsed(NORTH_HOUSE_POLYGONS[c.house])); expect(getHouseNumberForSign(c.sign, asc)).toBe(c.house); });
		}
	});
	it('东印:星座钉死、宫号跟着上升走', ()=>{
		cellsOf('east', 5).forEach((c)=>{ sameShape(c.poly, parsed(EAST_SLOT_POLYGONS[eastSlotOfSign(c.sign)])); expect(getHouseNumberForSign(c.sign, 5)).toBe(c.house); });
	});
	it('南印:四乘四的格,双鱼在左上角顺时针数;缺省就是它', ()=>{
		const src = fs.readFileSync(path.resolve(__dirname, '../../components/astro/IndiaSouthChart.js'), 'utf8');
		const grid = JSON.parse(/SOUTH_INDIAN_SIGN_GRID = (\[[\s\S]*?\n\]);/.exec(src)[1].replace(/,\s*\]/g, ']'));
		const cells = cellsOf(undefined, 9);
		expect(cells).toHaveLength(12);
		cells.forEach((c)=>{ const [x, y] = c.poly[0]; expect(grid[y / 25][x / 25]).toBe(c.sign); expect(getHouseNumberForSign(c.sign, 9)).toBe(c.house); });
		expect(cellsOf('south', 9)).toEqual(cells);
	});
	it('宫号与星座符号都写在自己那一格里', ()=>{
		STYLES.forEach((s)=>cellsOf(s.id, 4).forEach((c)=>{ expect(inside(c.no, c.poly, -1.5)).toBe(true); expect(inside(c.glyph, c.poly, -1.5)).toBe(true); }));
	});
});

describe('摆星', ()=>{
	const place = (c, n, from = 98)=>{
		const at = (p)=>p.map((v)=>v * 18.4), poly = c.poly.map(at), [x, y] = at(c.no), [a, b] = at(c.glyph);
		const taken = [[x - 30, y - 32, x + 30, y + 32], [a - 40, b - 38, a + 40, b + 38]], box = { poly, edges: edgesOf(poly, 20), taken };
		return { box, got: packCell(box, n, (size)=>Array.from({ length: n }, (_, i)=>size * (i % 2 ? 2.9 : 2.2)), { from, to: 25 }) };
	};
	it('从一颗到九颗加上升,每种盘式每一格都摆得下;不出格、不压宫号与符号', ()=>{
		STYLES.forEach((s)=>cellsOf(s.id, 1).forEach((c)=>{
			for(let n = 1; n <= 9; n += 1){
				const { box, got } = place(c, n);
				expect([s.id, c.house, n, !!got]).toEqual([s.id, c.house, n, true]);
				expect(got.rows.reduce((k, r)=>k + r.ab[1] - r.ab[0], 0)).toBe(n);
				got.rows.forEach((r, i)=>{
					const run = got.widths.slice(r.ab[0], r.ab[1]).reduce((k, w)=>k + w + got.size * 0.62, -got.size * 0.62), h = got.size * 0.62, [lo, hi] = r.span;
					expect(run).toBeLessThanOrEqual(hi - lo + 1e-6);
					[[lo, r.y - h], [hi, r.y - h], [lo, r.y + h], [hi, r.y + h]].forEach((p)=>expect(inside(p, box.poly)).toBe(true));
					box.taken.forEach((t)=>expect(t[0] < hi - 1e-6 && t[2] > lo + 1e-6 && t[1] < r.y + h - 1e-6 && t[3] > r.y - h + 1e-6).toBe(false));
					if(i){ expect(r.y - got.rows[i - 1].y).toBeGreaterThan(got.size); }
				});
			}
		}));
	});
	it('星越多字越小;实在放不下就说放不下', ()=>{
		const c = cellsOf('south', 1)[0];
		expect(place(c, 1).got.size).toBe(98);
		expect(place(c, 9).got.size).toBeLessThan(place(c, 4).got.size + 1e-9);
		expect(place(c, 60).got).toBeNull();
	});
	it('行与障碍:让开宽的那一边', ()=>{
		const poly = [[0, 0], [100, 0], [100, 100], [0, 100]], cell = { edges: edgesOf(poly, 5), taken: [[0, 0, 30, 20]] };
		expect(spanOf(cell, 40, 50)).toEqual([5, 95]);
		expect(spanOf(cell, 10, 30)).toEqual([30, 95]);
		expect(spanOf(cell, 0, 10)).toBeNull();
	});
});

describe('取数', ()=>{
	it('入参与桌面版取印度盘的同一份:时刻、地点、岁差、宫制、交点', ()=>{
		const mine = boardParams(fieldsOf()), theirs = fieldsToParams(fieldsOf());
		const wire = (q)=>{ const p = indiaParams(q); INDIA_OPTIONAL_KEYS.concat('_jyotishRev', 'tajakaYear', 'chartnum').forEach((k)=>delete p[k]); return p; };
		expect(wire(mine)).toEqual(wire(theirs));
		expect(indiaParams(mine)).toMatchObject({ date: '1990/05/17', time: '13:20:00', indiaAyanamsa: 'lahiri', indiaHsys: 0, nodeType: 'mean', chartnum: 1, gpsLat: 31.22 });
	});
	it('只问本机引擎,放弃的信号带过去;没登记就报错', async ()=>{
		const seen = [], signal = {};
		await askBoard({ a: 1 }, { signal }, (p)=>{ seen.push(p); return (body, o)=>{ seen.push(body, o.signal); return 'ok'; }; });
		expect(seen).toEqual(['/india/board', { a: 1 }, signal]);
		await expect(askBoard({}, {}, ()=>null)).rejects.toMatchObject({ told: true });
		const quiet = jest.spyOn(console, 'error').mockImplementation(()=>{});      // 引擎内部的字样不写给人看
		await expect(askBoard({}, {}, ()=>()=>Promise.reject(new Error('param error')))).rejects.toThrow(/没有算出来|did not compute/);
		await expect(askBoard({}, {}, ()=>()=>Promise.reject(Object.assign(new Error('x'), { name: 'AbortError' })))).rejects.toMatchObject({ name: 'AbortError' }); quiet.mockRestore();
	});
	it('只收九曜与上升;第几宫、在哪一座与桌面版盘面同一个算法', ()=>{
		Object.keys(BOARDS).forEach((k)=>{
			const res = BOARDS[k], b = readBoard(res), bySign = getObjectsBySign(res, IDS, []);
			expect(Object.keys(b.points).sort()).toEqual(IDS.slice().sort());
			expect(b.asc).toBe(getAscSignNumber(res));
			Object.keys(bySign).forEach((n)=>bySign[n].forEach((o)=>{ expect(b.points[o.id].signNo).toBe(Number(n)); expect(b.points[o.id].houseNo).toBe(getHouseNumberForSign(Number(n), b.asc)); }));
		});
		expect(()=>readBoard({ chart: { objects: [] } })).toThrow();
	});
});

// 量字给个大概的宽高就够:字怎么落、报的是不是同一处
function fakeCanvas(){
	const said = [], g = { said, font: '' };
	['save', 'restore', 'beginPath', 'closePath', 'moveTo', 'lineTo', 'fill', 'stroke', 'strokeRect', 'translate', 'rotate', 'arc', 'quadraticCurveTo'].forEach((k)=>{ g[k] = ()=>{}; });
	g.createLinearGradient = ()=>({ addColorStop(){} });
	const px = ()=>Number(/([\d.]+)px/.exec(g.font)[1]);
	g.measureText = (t)=>{ const w = Array.from(t).reduce((s, c)=>s + (/[㐀-鿿]/.test(c) ? 1 : 0.6), 0) * px(); return { width: w, actualBoundingBoxLeft: -0.05 * px(), actualBoundingBoxRight: w - 0.05 * px(), actualBoundingBoxAscent: 0.75 * px(), actualBoundingBoxDescent: 0.05 * px() }; };
	g.fillText = (text, x, y)=>{ const m = g.measureText(text); said.push({ text, px: px(), color: g.fillStyle, font: g.font, x: x + (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2, y: y - (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2 }); };
	return { width: 2048, height: 2048, getContext: ()=>g, said };
}

describe('画', ()=>{
	const fonts = Object.getOwnPropertyDescriptor(document, 'fonts');
	let got = [1];
	beforeEach(()=>{ got = [1]; Object.defineProperty(document, 'fonts', { configurable: true, value: { load: async ()=>got } }); });
	afterAll(()=>{ if(fonts){ Object.defineProperty(document, 'fonts', fonts); } else { delete document.fonts; } });
	const slow = ()=>{ let t = 0; return ()=>{ t += 10; return t; }; };       // 每看一次钟都过了十毫秒:回回都该让
	const paint = async (o = {})=>{ const canvas = fakeCanvas(), pace = { turn: jest.fn(async ()=>{}) }; const out = await draw({ fields: fieldsOf(), canvas, pace, ask: async ()=>BOARDS.d1990, clock: slow(), ...o }); return { ...out, canvas, pace }; };

	it('缺省南印;符号的字体没到就写星座名、不留一盘字母,下回再取', async ()=>{
		const symbols = Object.keys(SIGN_NAMES).map((n)=>AstroText.AstroMsg[SIGN_NAMES[n]]);
		setLang('zh');
		got = [];
		const bare = await paint(), words = bare.canvas.said.map((t)=>t.text);
		expect(bare.data.style).toBe('south');
		expect(words).toContain('白羊');
		expect(words.filter((t)=>symbols.includes(t))).toEqual([]);
		got = [1];
		const full = (await paint()).canvas.said.map((t)=>t.text);
		symbols.forEach((s)=>expect(full).toContain(s));
	});
	it('三种盘式、两种语言:九曜与上升都报了落点,落在自己那一格,与盘上那个字是同一处同一个样子', async ()=>{
		for(const lang of ['zh', 'en']){
			setLang(lang);
			for(const s of STYLES){
				for(const k of Object.keys(BOARDS)){
					const { bodies, ring, data, canvas, pace } = await paint({ style: s.id, ask: async ()=>BOARDS[k] });   // eslint-disable-line no-await-in-loop
					expect(ring).toBeNull();
					expect(pace.turn.mock.calls.length).toBeGreaterThan(3);
					expect(Object.keys(bodies).sort()).toEqual(IDS.slice().sort());
					const foot = s.id === 'north' ? 0.045 : 0, side = 0.93 - foot, cells = cellsOf(s.id, data.asc);
					Object.keys(bodies).forEach((id)=>{
						const b = bodies[id], cell = cells.find((c)=>c.sign === data.points[id].signNo);
						expect(inside([(b.u - (1 - side) / 2) / side * 100, (b.v - (1 - side - foot) / 2) / side * 100], cell.poly)).toBe(true);
						expect(b.text).toBe(POINTS[id][lang === 'zh' ? 0 : 1]);
						expect(b.size).toBeGreaterThan(0.02);
						const drawn = canvas.said.find((t)=>t.text === b.text && t.color === b.color);
						expect([drawn.x / 2048, drawn.y / 2048, drawn.px / 2048].map((v)=>v.toFixed(6))).toEqual([b.u, b.v, b.size].map((v)=>v.toFixed(6)));
						expect(drawn.font).toBe(`${b.weight} ${b.size * 2048}px ${b.font}`);
					});
					expect(Math.min(...canvas.said.map((t)=>t.px)) / 2048).toBeGreaterThan(0.011);        // 两米外认得出
					if(lang === 'en'){ expect(canvas.said.filter((t)=>/[㐀-鿿]/.test(t.text))).toEqual([]); }
				}
			}
		}
	});
	it('占满几毫秒才让一帧:画得快就一口气画完', async ()=>{
		expect((await paint({ clock: ()=>5 })).pace.turn).not.toHaveBeenCalled();
	});
	it('中途作废 = AbortError,不再往下画', async ()=>{
		const ctl = new AbortController();
		const pace = { turn: async ()=>{ ctl.abort(); } };
		await expect(paint({ pace, signal: ctl.signal })).rejects.toMatchObject({ name: 'AbortError' });
		await expect(paint({ signal: ctl.signal })).rejects.toMatchObject({ name: 'AbortError' });
	});
	it('预热:不问引擎、只做一回;中途作废了下回再来', async ()=>{
		const make = jest.spyOn(document, 'createElement').mockImplementation(()=>fakeCanvas()), pace = { turn: async ()=>{} }, off = new AbortController();
		off.abort();
		expect(await India.warm({ pace, signal: off.signal })).toBe(false);
		const first = India.warm({ pace });
		expect(India.warm({ pace })).toBe(first);
		expect(await first).toBe(true);
		expect(make).toHaveBeenCalledTimes(2);
		make.mockRestore();
	});
	it('引擎算不出来就往外报', async ()=>{
		await expect(paint({ ask: async ()=>{ throw new Error('param error'); } })).rejects.toThrow('param error');
	});
});

describe('资料卡', ()=>{
	const said = (id, k = 'd1990')=>facts(id, readBoard(BOARDS[k]));
	it('中文', ()=>{
		setLang('zh');
		expect(said('Sun')).toEqual({ title: '太阳', sub: 'Surya', rows: [['星座', '金牛 Vrishabha 2°19′'], ['宫', '第 10 宫'], ['宿', '昴宿 Krittika 第 2 足'], ['宿主', '太阳'], ['行向', '顺行']] });
		expect(said('North Node')).toMatchObject({ title: '罗睺', sub: 'Rahu · 北交点' });
		expect(said('Jupiter').rows).toContainEqual(['宿主', '罗睺']);
		expect(said('Asc').rows.map((r)=>r[0])).toEqual(['星座', '宫', '宿', '宿主']);
		expect(LABEL()).toBe('印度盘');
	});
	it('英文界面一个汉字不夹;逆行与燃烧照数据写', ()=>{
		setLang('en');
		expect(said('Mercury', 'd1962').rows).toEqual([['Sign', 'Makara (Capricorn) 23°39′'], ['House', '1'], ['Nakshatra', 'Dhanishta, pada 1'], ['Nakshatra lord', 'Mars'], ['Motion', 'Retrograde'], ['Combust', '1°18′ from the Sun']]);
		expect(said('Sun', 'd1962').rows.map((r)=>r[0])).not.toContain('Combust');
		Object.keys(BOARDS).forEach((k)=>IDS.forEach((id)=>expect(JSON.stringify(said(id, k))).not.toMatch(/[㐀-鿿]/)));
		expect([KEY, LABEL(), STYLES.map((s)=>s.label())]).toEqual(['india', 'Indian chart', ['South Indian', 'North Indian', 'East Indian']]);
	});
	it('盘上没有的不说', ()=>{
		expect(said('Uranus')).toBeNull();
		expect(facts('Sun', null)).toBeNull();
	});
	it('度分向下截,不进成 30°', ()=>{
		expect([dm(29.9999), dm(0), dm(23.7226), dm(17.5)]).toEqual(['29°59′', '0°00′', '23°43′', '17°30′']);
	});
	it('写法与桌面版一致:两字母缩写、星座中文名', ()=>{
		IDS.forEach((id)=>expect(getObjectLabel({ id })).toBe(POINTS[id][1]));
		setLang('zh');
		const b = readBoard(BOARDS.d1990);
		Object.keys(b.points).forEach((id)=>expect(facts(id, b).rows[0][1]).toContain(AstroText.AstroMsgCN[SIGN_NAMES[b.points[id].signNo]]));
	});
});
