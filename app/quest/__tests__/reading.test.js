// 面板「解盘」页(信息 / 相位 / 行星 / 希腊点):六张真的盘(北半球、南半球、极区、恒星制、1200 年、2999 年),两种语言,每一页都翻到。
// 查:桌面版写着的每一行都在、数目一个不差;排得下、字不截;点一块转去看它;换盘、换语言、换勾选跟着换;一段一段排不卡。
import { setLang } from '../questI18n';
import { layoutPanel, textWidth, PANEL_W, PANEL_H } from '../xr/xrPanel';
import { createPanelController } from '../xr/panelController';
import { createReading, READ_ID, SLICE_MS, pageProps, alone, listed, flow } from '../xr/skyball/reading';
import { drawn, readTree, readSteps, glyphTable, textOf, nameOf, refOf } from '../xr/skyball/readTree';
import { CHARTS, chartOf, mainOf } from './helpers/readingWorld';
import AstroInfo from '../../components/astro/AstroInfo';
import AstroAspect from '../../components/astro/AstroAspect';
import AstroPlanet from '../../components/astro/AstroPlanet';
import AstroLots from '../../components/astro/AstroLots';
import * as AstroConst from '../../constants/AstroConst';
import * as AstroText from '../../constants/AstroText';
import * as AstroHelper from '../../components/astro/AstroHelper';

const HAN = /[\u3000-\u9fff\uff00-\uffef]/, KEYS = CHARTS, TABS = ['info', 'aspect', 'planet', 'lots'];
beforeAll(async ()=>{ await require('../questCanvasLang').installUiLang(Object.assign(window, { CanvasRenderingContext2D: window.CanvasRenderingContext2D || function Ctx(){} })); });
afterEach(()=>setLang('en'));

function desk(key, { slice = 1e9, more } = {}){
	const at = { main: mainOf(key, more), centre: 'geo', offset: 0, todo: [] };
	const chart = { main: ()=>at.main, reply: ()=>at.main.props.value, turn: jest.fn(), centre: ()=>at.centre, engine: ()=>({ offset: at.offset }) };
	const read = createReading({ chart, slice, later: (f)=>at.todo.push(f) });
	const settle = ()=>{ let n = 0; read.rows(); while(at.todo.length){ at.todo.shift()(); n += 1; if(n > 5000){ throw new Error('排不完'); } } return read.rows(); };
	return { at, chart, read, settle };
}
const TITLE = '3D 星盘 · 名字很长很长的命盘';      // 页名旁边一直写着正看的是哪一盘
const lay = (rows)=>layoutPanel({ title: TITLE, module: 'chart3d', tab: 'read', time: { current: '1990-06-15 12:10', steps: [], own: true }, read: { rows } });
const mine = (l)=>l.buttons.filter((b)=>b.id.startsWith(READ_ID));
const words = (l)=>[...l.labels.map((x)=>x.text).filter((t)=>t !== TITLE), ...mine(l).map((b)=>[b.label, b.sub].filter(Boolean).join(' '))].join('\n');
/** 这一类的每一页(行星、希腊点:名单各页,再一颗一颗翻完) */
function* every(d, tab){
	d.read.act(`read:cat:${tab}`);
	for(let was = '', n = 0; n < 400; n += 1){
		const rows = d.settle(), s = d.read.state, now = `${s.open}|${s.page}`;
		if(now === was){ return; }
		was = now;
		yield { rows, at: `${tab}|${now}`, layout: lay(rows) };
		d.read.act('read:page:1');
	}
}
const flat = (s)=>s.replace(/[\s\u2003·]/g, '');      // 折行处的「·」不留

describe.each(['zh', 'en'])('每一页(%s)', (g)=>{
	beforeEach(()=>setLang(g));
	test.each(KEYS)('%s:排得下、按钮够大、字不截、不留怪字', (key)=>{
		const d = desk(key);
		TABS.forEach((tab)=>{
			const sweep = (it)=>{
				const { layout: l, at } = it, own = mine(l), ids = own.map((b)=>b.id);
				expect([at, l.overflow]).toEqual([at, false]);
				expect(new Set(ids).size).toBe(ids.length);
				own.forEach((b)=>{
					expect(b.h).toBeGreaterThanOrEqual(84); expect(b.x).toBeGreaterThanOrEqual(48); expect(b.x + b.w).toBeLessThanOrEqual(1553); expect(b.y + b.h).toBeLessThanOrEqual(l.height);
					if(b.label){ expect([at, b.label, textWidth(b.label, 38) <= b.w - (b.sub ? 48 : 24)]).toEqual([at, b.label, true]); }
					if(b.sub){ expect([at, b.sub, textWidth(b.sub, 32) <= b.w - 48]).toEqual([at, b.sub, true]); }
				});
				own.forEach((a, i)=>own.slice(i + 1).forEach((b)=>expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).toBe(false)));
				const text = l.labels.filter((x)=>x.y > 360);
				text.forEach((x)=>{ expect(x.text).not.toMatch(/^[\s\u2003]*·|[車參]|\d (双子|金牛|Gemini|Taurus) \d/); expect(x.size).toBeGreaterThanOrEqual(34); expect([at, x.text, textWidth(x.text, x.size) <= x.w + 1]).toEqual([at, x.text, true]); });
				// 同一栏里两行字不叠
				text.forEach((a)=>text.forEach((b)=>{ if(a !== b && a.x === b.x){ expect([at, a.text, b.text, Math.abs(a.y - b.y) >= 44]).toEqual([at, a.text, b.text, true]); } }));
				const said = words(l);
				expect(said).not.toMatch(/undefined|NaN|null|\[object|\{|\}|…/);
				if(g === 'en'){ expect(said.split('\n').filter((x)=>HAN.test(x))).toEqual([]); }
			};
			for(const it of every(d, tab)){ sweep(it); }
			if(tab === 'planet' || tab === 'lots'){ const ids = listed(chartOf(key), tab); expect(ids.length).toBeGreaterThan(10); d.read.act(`read:open:${ids[0]}`); let last = null; for(let n = 0; n < 400; n += 1){ const rows = d.settle(), s = d.read.state, now = `${s.open}|${s.page}`; if(now === last){ break; } last = now; sweep({ layout: lay(rows), at: now }); d.read.act('read:page:1'); } expect(d.read.state.open).toBe(ids[ids.length - 1]); }
		});
	});
	test.each(KEYS)('%s:桌面版那几页写着的字,一行不少、一字不差', (key)=>{
		const d = desk(key), { props } = d.at.main;
		// 桌面版整页画出来的块,与头显里翻到的字对
		const whole = { info: AstroInfo, aspect: AstroAspect };
		Object.keys(whole).forEach((tab)=>{
			let seen = ''; for(const it of every(d, tab)){ seen += columns(it.rows); }
			readTree(drawn(whole[tab], pageProps(props.value, props))).forEach((b)=>{ expect(flat(seen)).toContain(flat(b.title)); b.rows.forEach((r)=>{ if(r.label){ expect(flat(seen)).toContain(flat(r.label)); } expect(flat(seen)).toContain(flat(r.text)); }); });
		});
		[['planet', AstroPlanet], ['lots', AstroLots]].forEach(([tab, Page])=>{
			readTree(drawn(Page, pageProps(props.value, props))).forEach((b)=>{
				d.read.act(`read:cat:${tab}`); d.read.act(`read:open:${b.ref}`);
				let seen = '', was = -1;
				while(d.read.state.open === b.ref && d.read.state.page !== was){ was = d.read.state.page; seen += columns(d.settle()); d.read.act('read:page:1'); }
				b.rows.forEach((r)=>expect(flat(seen)).toContain(flat(`${r.label}${g === 'zh' ? ':' : ': '}${r.text}`)));
			});
		});
	});
});
// 两栏依次读下来的字
function columns(rows){ const s = rows.find((r)=>r.split); return s ? s.split.map((c)=>c.filter((r)=>r.text).map((r)=>r.text.join('')).join('')).join('').replace(/\(接上\)|\(continued\)/g, '') : ''; }

describe('取字', ()=>{
	test('星盘字体的符号都认得,没有两样东西共用一个字母', ()=>{
		const seen = new Map();
		Object.keys(AstroText.AstroMsg).forEach((id)=>{ const c = AstroText.AstroMsg[id]; if(typeof c === 'string' && c.length === 1 && c !== '{'){ seen.set(c, [...(seen.get(c) || []), id]); } });
		const used = [...AstroConst.LIST_OBJECTS, ...AstroConst.LIST_SIGNS];
		used.forEach((id)=>{ const c = AstroText.AstroMsg[id]; if(c && c.length === 1 && c !== '{' && glyphTable().get(c) !== id){ expect([id, glyphTable().get(c)]).toEqual([id, id]); } });
		expect(seen.size).toBeGreaterThan(40);
	});
	test('与真的画到页面上的字对得上:数目一个不少(悬停才看得到的误差,这里多写出来)', ()=>{
		const { renderToStaticMarkup } = require('react-dom/server'), React = require('react'), render = (el, box)=>{ box.innerHTML = renderToStaticMarkup(el); };
		setLang('zh');
		KEYS.forEach((key)=>{
			const { props } = mainOf(key), box = document.createElement('div');
			render(React.createElement(AstroAspect, pageProps(props.value, props)), box);
			const real = (box.innerHTML.replace(/<[^>]*>/g, ' ').match(/误差[\d.]+/g) || []).sort(), got = [].concat(...readTree(drawn(AstroAspect, pageProps(props.value, props))).map((b)=>b.rows.map((r)=>r.text))).join('\n').match(/误差[\d.]+/g).sort();
			const times = (list, x)=>list.filter((y)=>y === x).length;
			real.forEach((x)=>expect(times(got, x)).toBeGreaterThanOrEqual(times(real, x))); expect(Array.from(new Set(got))).toEqual(Array.from(new Set(real))); expect(got.length - real.length).toBeLessThan(20);
			render(React.createElement(AstroLots, pageProps(props.value, props)), box);
			const nums = (x)=>(x.match(/\d+(\.\d+)?/g) || []), said = (blocks)=>nums(blocks.map((b)=>b.rows.map((r)=>r.text).join(' ')).join(' ')), lots = readTree(drawn(AstroLots, pageProps(props.value, props)));
			expect(lots.length).toBe(box.querySelectorAll('.ant-card').length);
			expect(said(lots)).toEqual(nums(box.innerHTML.replace(/<[^>]*>/g, ' ').replace(/&#x27;/g, "'")));
			render(React.createElement(AstroPlanet, pageProps(props.value, props)), box);
			const all = said(readTree(drawn(AstroPlanet, pageProps(props.value, props)))), page = nums(box.innerHTML.replace(/<[^>]*>/g, ' ').replace(/&#x27;/g, "'")), left = all.slice();
			page.forEach((x)=>{ const i = left.indexOf(x); if(i < 0 && glyphTable().has(x)){ return; } expect([key, x, i >= 0]).toEqual([key, x, true]); left.splice(i, 1); });      // 星盘字体里有几个符号就是一位数字
			expect(left.length).toBeLessThan(120);      // 只多出恒星汇合那一栏悬停才看得到的误差
		});
	});
	test('英文:接纳里的「落」是 Fall,不是一个冒号', ()=>{
		setLang('en');
		expect(textOf('落', 'asprec')).toBe('Fall'); expect(textOf('日三分+界+落', 'asprec')).toMatch(/^Day triplicity \+ Bounds \+ Fall$/i); expect(textOf('(日三分+界+落)')).toMatch(/^\(Day triplicity \+ Bounds \+ Fall\)$/i); expect(textOf('(落)')).toBe('(Fall)'); expect(textOf('(本垣+夜三分)')).toMatch(/^\(Domicile \+ Night triplicity\)$/i);
	});
	test('标题、小标题不单独留在栏底:后面那一段要连同中间的空一起放得下', ()=>{
		const pieces = Array.from({ length: 60 }, (_, i)=>(i % 5 === 0 ? { title: `t${i}` } : (i % 5 === 1 || i % 5 === 3 ? { lines: [`h${i}`], head: true } : { lines: Array(1 + i % 4).fill(`x${i}`), ref: 'b:Sun' })));
		for(let room = 400; room <= 560; room += 7){
			const cols = flow(pieces, room).flat().filter((c)=>c.length);
			cols.forEach((c)=>{ const last = c[c.length - 1]; expect([room, last.title || last.head]).toEqual([room, undefined]); });
			expect(cols.flat().length).toBe(pieces.length);
		}
	});
	test('计算服务给的短语:二十八月站的宜忌全都有英文', ()=>{
		setLang('en');
		const file = require('path').join(process.cwd(), '../astropy/astrostudy/classical_tables.py'), src = require('fs').readFileSync(file, 'utf8');
		const rows = Array.from(src.slice(src.indexOf('LUNAR_MANSIONS = ['), src.indexOf('LUNAR_MANSION_WIDTH')).matchAll(/\('([^']+)', '([^']+)', '([^']+)', '([^']+)'\)/g));
		expect(rows.length).toBe(28);
		rows.forEach((m)=>{ expect(textOf(m[3])).not.toMatch(HAN); expect(textOf(m[4])).not.toMatch(HAN); });
	});
	test('只给组件看一颗,排出来与整页里的那张一样;别的星一颗不带', ()=>{
		const value = chartOf('north');
		const all = readTree(drawn(AstroPlanet, pageProps(value, {})));
		['Sun', 'Moon', 'Chiron', 'North Node'].forEach((id)=>{ const one = readTree(drawn(AstroPlanet, pageProps(alone(value, id), {}))).filter((b)=>b.ref); expect(one.map((b)=>b.ref)).toEqual([id]); expect(one[0].rows.map((r)=>[r.label, r.text])).toEqual(all.find((b)=>b.ref === id).rows.map((r)=>[r.label, r.text])); });
	});
});

describe('点与翻', ()=>{
	test('提到星体的一块点得动:转去看打头那颗;同一颗在一页上出现几回也只亮指着的', ()=>{
		setLang('zh');
		const d = desk('north'), known = new Set(AstroConst.LIST_OBJECTS.concat(AstroConst.LOTS, ['Asc', 'Desc', 'MC', 'IC']).map(refOf));
		let n = 0;
		for(const it of every(d, 'aspect')){ mine(it.layout).filter((b)=>b.id.startsWith('read:turn:')).forEach((b)=>{ d.chart.turn.mockClear(); d.read.act(b.id); const [ref] = d.chart.turn.mock.calls[0]; expect(known.has(ref)).toBe(true); expect(AstroHelper.getObject(chartOf('north'), ref.slice(2))).toBeTruthy(); n += 1; }); }
		expect(n).toBeGreaterThan(15);
	});
	test('名单 → 一颗星 → 转过去看 / 上下一颗 / 回到有它的那一页名单', ()=>{
		setLang('en');
		const d = desk('north'), { read } = d, find = (re)=>mine(lay(d.settle())).find((b)=>re.test(b.label));
		read.act('read:cat:planet'); read.act('read:page:1'); expect(read.state.page).toBe(1);
		const ids = listed(chartOf('north'), 'planet'), pickId = ids[13];
		read.act(`read:open:${pickId}`);
		expect(find(/^Turn to /).label).toBe(`Turn to ${nameOf(pickId)}`);
		read.act(find(/^Turn to /).id); expect(d.chart.turn).toHaveBeenLastCalledWith(refOf(pickId));
		read.act('read:page:-1'); expect(read.state.open).toBe(ids[12]);
		read.act('read:back'); expect(read.state).toEqual({ cat: 'planet', page: 1, open: null });
		read.act('read:cat:lots'); expect(read.state).toEqual({ cat: 'lots', page: 0, open: null });
		read.act(`read:open:${listed(chartOf('north'), 'lots')[0]}`); d.settle();
		read.act('read:page:-1'); expect(read.state.open).toBe(listed(chartOf('north'), 'lots')[0]);      // 头一颗:不动
		read.act('read:cat:nothing'); read.act('read:what'); read.act('other'); expect(read.state.cat).toBe('lots');
	});
	test('转过去看的那颗图上没画着:写在按钮上(提示板给面板挡着),做了别的就换回来', ()=>{
		setLang('en');
		const d = desk('north'), label = ()=>mine(lay(d.settle())).find((b)=>b.id.startsWith('read:turn:')).label, id = listed(chartOf('north'), 'lots')[0];
		d.read.act('read:cat:lots'); d.read.act(`read:open:${id}`); expect(label()).toMatch(/^Turn to /);
		d.chart.turn.mockReturnValue(false); d.read.act(`read:turn:${refOf(id)}`); expect(label()).toBe('Lots show only on the armillary');
		d.chart.turn.mockReturnValue(true); d.read.act(`read:turn:${refOf(id)}`); expect(label()).toMatch(/^Turn to /);
		d.chart.turn.mockReturnValue(false); d.read.act(`read:turn:${refOf(id)}`); d.read.act('read:page:1'); expect(label()).toMatch(/^Turn to /);
		d.read.act('read:cat:planet'); d.read.act('read:open:Chiron'); d.read.act('read:turn:b:Chiron'); expect(label()).toBe('Not drawn. Turn it on in Display, Fine-tune');
	});
	test('一节里什么也没有(映点都落在没画的星上):写「暂无」,不留光秃秃的标题', ()=>{
		setLang('zh');
		const d = desk('north'), { props } = d.at.main, v = props.value;
		d.at.main = { ...d.at.main, props: { ...props, value: { ...v, chart: { ...v.chart, antiscias: { antiscia: [['Pholus', 'Vesta', 0.2]], cantiscia: [] } } }, planetDisplay: ['Sun', 'Moon'] } };
		expect(JSON.stringify(d.settle())).toMatch(/映点 \/ 反映点.{0,140}暂无/);
	});
	test('翻过头不出错,头尾的箭头是暗的', ()=>{
		const d = desk('south'), arrows = ()=>mine(lay(d.settle())).filter((b)=>/^read:page/.test(b.id)).map((b)=>!!b.off);
		expect(arrows()).toEqual([true, false]); d.read.act('read:page:-1'); expect(d.read.state.page).toBe(0);
		for(let i = 0; i < 40; i += 1){ d.read.act('read:page:1'); }
		expect(arrows()).toEqual([false, true]);
	});
	test('面板真的那条路:点页签、点类别、点一块', ()=>{
		setLang('zh');
		const d = desk('north'), ctl = createPanelController({
			app: { getState: (t)=>({ title: 'x', module: 'chart3d', tab: t, time: { current: '', steps: [], own: true } }), act(){} },
			local: { view: ()=>[], toggles: ()=>[], labels: ()=>[], pages: (t)=>({ read: { rows: t === 'read' ? d.read.rows() : null } }), session: ()=>null, owns: (id)=>id.startsWith(READ_ID), act: (id)=>d.read.act(id) },
		});
		const tap = (id)=>{ const b = ctl.layout.buttons.find((x)=>x.id === id); expect(ctl.click('panel', { u: (b.x + b.w / 2) / PANEL_W, v: 1 - (b.y + b.h / 2) / PANEL_H })).toBe(id); };
		ctl.toggle(); tap('tab:read'); d.settle(); ctl.refresh();
		expect(ctl.layout.buttons.some((b)=>b.id === 'read:cat:info' && b.active)).toBe(true);
		tap('read:cat:aspect'); d.settle(); ctl.refresh();
		const b = ctl.layout.buttons.find((x)=>x.id.startsWith('read:turn:'));
		tap(b.id); expect(d.chart.turn).toHaveBeenCalledWith(b.id.slice('read:turn:'.length));
	});
});

describe('跟着变', ()=>{
	const text = (d)=>words(lay(d.settle()));
	test('盘没到、出错:说一句,不报错;到了就有', ()=>{
		setLang('en');
		const d = desk('north'), good = d.at.main;
		[null, {}, { err: 'x' }, { chart: {} }].forEach((value)=>{ d.at.main = { ...good, props: { ...good.props, value } }; TABS.forEach((c)=>{ d.read.act(`read:cat:${c}`); expect(text(d)).toContain('The chart is not ready yet'); d.read.act('read:page:1'); }); expect(d.read.warm()).toBe(false); });
		d.at.main = null; const none = createReading({ chart: { turn(){} } }); expect(JSON.stringify(none.rows())).toContain('not ready');
		d.at.main = good; d.read.act('read:cat:info'); expect(text(d)).toContain('1990-06-15');
	});
	test('换盘:同一页换成新的;开着的那颗新盘没有就回名单', ()=>{
		setLang('en');
		const d = desk('north'); expect(text(d)).toContain('1990-06-15');
		d.at.main = mainOf('south'); expect(text(d)).toContain('1984');
		d.read.act('read:cat:planet'); d.read.act('read:open:Moon'); const was = text(d);
		d.at.main = mainOf('north'); expect(d.read.rows() && d.read.state.open).toBe('Moon'); expect(text(d)).not.toBe(was);
		const v = chartOf('north'), less = { ...v, chart: { ...v.chart, objects: v.chart.objects.filter((o)=>o.id !== 'Moon') }, objectMap: undefined };
		d.at.main = { ...d.at.main, props: { ...d.at.main.props, value: less } }; d.settle(); expect(d.read.state.open).toBe(null);
	});
	test('换语言、换勾选的星体:当场换', ()=>{
		setLang('zh');
		const d = desk('north'); d.read.act('read:cat:aspect'); const zh = text(d); expect(zh).toContain('标准相位');
		setLang('en'); const en = text(d); expect(en).toContain('Standard aspects'); expect(en).not.toMatch(HAN);
		const { props } = d.at.main;
		d.at.main = { ...d.at.main, props: { ...props, planetDisplay: ['Sun', 'Moon'] } };
		const few = text(d); expect(few.length).toBeLessThan(en.length); expect(few).not.toContain('Mercury');
		d.at.main = { ...d.at.main, props: { ...props, planetDisplay: [], lotsDisplay: [] } }; expect(text(d)).toMatch(/None/);
	});
	test('换了中心、拨动了时间:写明这几页说的是哪一刻', ()=>{
		setLang('en');
		const d = desk('north'); expect(text(d)).not.toMatch(/Earth-centered|chart time/);
		d.at.centre = 'mars'; TABS.forEach((c)=>{ d.read.act(`read:cat:${c}`); expect(text(d)).toContain('Earth-centered'); expect(lay(d.settle()).overflow).toBe(false); });
		d.at.centre = 'geo'; d.at.offset = 3; TABS.forEach((c)=>{ d.read.act(`read:cat:${c}`); expect(text(d)).toContain('chart time'); expect(lay(d.settle()).overflow).toBe(false); });
	});
	test('简洁画法没有引擎:照样能看', ()=>{ const main = mainOf('north'), r = createReading({ chart: { main: ()=>main, engine: ()=>null, centre: ()=>'geo', turn(){} }, slice: 1e9 }), l = lay(r.rows()); expect(l.overflow).toBe(false); expect(words(l)).toContain('1990-06-15'); });      // 没给 reply 的:用组件收到的那张
	test('出了错只坏这一页,写一句,别的页照常', ()=>{
		const err = jest.spyOn(console, 'error').mockImplementation(()=>{}), v = chartOf('north'), d = desk('north');
		d.at.main = { ...d.at.main, props: { ...d.at.main.props, value: { ...v, aspects: { normalAsp: { Sun: { Applicative: [{}], Exact: [], Separative: [], None: [] } } } } } };
		d.read.act('read:cat:aspect'); expect(text(d)).toMatch(/could not be prepared/); d.read.act('read:cat:info'); expect(text(d)).toContain('1990-06-15');
		err.mockRestore();
	});
});

describe('不卡', ()=>{
	test('没变化时每次来问拿到的是同一份,不重排', ()=>{ const d = desk('north'), a = d.settle(); expect(d.read.rows()).toBe(a); d.read.act('read:page:1'); expect(d.settle()).not.toBe(a); });
	test('一段一段排:没排好先写一句,最长的一段也短', ()=>{
		setLang('en');
		const d = desk('late', { slice: 0 }), first = d.read.rows();
		expect(JSON.stringify(first)).toContain('Preparing');
		expect(d.at.todo.length).toBe(1); d.read.rows(); expect(d.at.todo.length).toBe(1);
		let n = 0; while(d.at.todo.length){ d.at.todo.shift()(); n += 1; }
		expect(n).toBeGreaterThan(8); expect(JSON.stringify(d.read.rows())).not.toContain('Preparing');
		expect(SLICE_MS).toBeLessThanOrEqual(3);
	});
	test('闲着时先备好信息与相位:warm 一回做一段,做完说做完', ()=>{ const d = desk('north', { slice: 0 }); let n = 0; while(d.read.warm()){ n += 1; if(n > 5000){ break; } } expect(n).toBeGreaterThan(10); expect(n).toBeLessThan(5000); expect(JSON.stringify(d.read.rows())).not.toContain('Preparing'); });
	test('每一段多长(开发版的 React 在这台电脑上)', ()=>{
		const long = [];
		KEYS.forEach((key)=>['zh', 'en'].forEach((g)=>{ setLang(g); const { props } = mainOf(key); [AstroInfo, AstroAspect].forEach((Page)=>{ const it = readSteps(drawn(Page, pageProps(props.value, props))); let r; do{ const t = performance.now(); r = it.next(); long.push(performance.now() - t); }while(!r.done); }); }));
		long.sort((a, b)=>b - a);
		if(process.env.READ_TIMES){ console.log('最长几段 ms', long.slice(0, 8).map((x)=>x.toFixed(2)).join(' '), '中位', long[Math.floor(long.length / 2)].toFixed(3), '段数', long.length); }
		expect(long[Math.floor(long.length * 0.05)]).toBeLessThan(12);
	});
});
