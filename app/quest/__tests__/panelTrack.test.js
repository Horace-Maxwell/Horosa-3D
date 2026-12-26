// 面板的拖杆与时间带、页面被小页占住、色点;信息卡的高度曲线能拖、照片有地方放。
import { layoutPanel, hitPanel, trackValue, PANEL_W, PANEL_H } from '../xr/xrPanel';
import { createPanelController } from '../xr/panelController';
import { createInspector } from '../xr/inspector';
import { CARD_CURVE, CARD_W, CARD_H, layoutCard } from '../xr/holo';
import { setLang } from '../questI18n';
import { chartPrefs, CHART_PREFS_DEFAULT, CHART_PREFS_KEY } from '../chartPrefs';

const slider = { label: '亮度', track: { id: 'x:light', value: 0.25, text: '1.0×' } };
const strip = { track: { id: 'x:life', value: 0.5, lanes: [{ label: '顺推', dots: [{ t: 0.1, r: 8 }] }, { label: '逆推', dots: [] }], ticks: [{ t: 0, label: '0' }], marks: [{ t: 0.4, label: '今' }] } };
const uvOf = (b, f)=>({ u: (b.x + b.track.pad + f * (b.w - b.track.pad * 2)) / PANEL_W, v: 1 - (b.y + b.h / 2) / PANEL_H });
const stateOf = (rows, more)=>({ title: 't', module: 'chart3d', modules: [{ id: 'module:a', label: 'a' }], time: { home: { id: 'time:home', label: 'a' }, steps: [] }, tab: 'time', over: { time: rows }, ...more });

test('拖杆与时间带排得下、不出板;一处一处对得上 0–1,两头夹住', ()=>{
	const l = layoutPanel(stateOf([slider, strip])), [a, b] = ['x:light', 'x:life'].map((id)=>l.buttons.find((x)=>x.id === id));
	expect(l.overflow).toBe(false); expect(l.tab).toBe('time');
	expect(l.buttons.some((x)=>x.id === 'time:home')).toBe(false);      // 这一页让小页占住了
	[a, b].forEach((x)=>{ expect(x.kind).toBe('track'); expect(x.x).toBeGreaterThanOrEqual(48); expect(x.x + x.w).toBeLessThanOrEqual(PANEL_W - 48); });
	expect(b.y).toBeGreaterThanOrEqual(a.y + a.h);
	[0, 0.3, 1].forEach((f)=>expect(trackValue(a, uvOf(a, f).u)).toBeCloseTo(f, 6));
	expect([trackValue(a, 0), trackValue(a, 1)]).toEqual([0, 1]);
	expect(hitPanel(l, ...Object.values(uvOf(b, 0.7))).id).toBe('x:life');
});

test('捏住拖:从按下到松手都报给认得它的那一边;松手不当点选;丢了追踪报 cancel', ()=>{
	const heard = [], app = { getState: ()=>stateOf([slider]), act: jest.fn(), slide: (...a)=>heard.push(a) };
	const ctl = createPanelController({ app });
	ctl.setOpen(true); ctl.hoverAt('panel', { u: 0.5, v: 0.5 });
	const tab = ctl.layout.buttons.find((b)=>b.id === 'tab:time');
	ctl.click('panel', { u: (tab.x + 5) / PANEL_W, v: 1 - (tab.y + 5) / PANEL_H });
	const b = ctl.layout.buttons.find((x)=>x.id === 'x:light');
	expect(ctl.slideStart({ u: 0.99, v: 0.01 })).toBe(false);
	expect(ctl.slideStart(uvOf(b, 0.5))).toBe(true);
	ctl.slideMove(uvOf(b, 0.5)); ctl.slideMove(uvOf(b, 0.8)); ctl.slideMove({ u: 1, v: 0 });
	expect(ctl.click('panel', uvOf(b, 0.8))).toBeNull();
	ctl.slideEnd(); ctl.slideEnd();
	expect(heard.map(([id, v, p])=>[id, +v.toFixed(3), p])).toEqual([['x:light', 0.5, 'start'], ['x:light', 0.8, 'move'], ['x:light', 1, 'move'], ['x:light', 1, 'end']]);
	ctl.slideStart(uvOf(b, 0.1)); ctl.slideEnd(true);
	expect(heard[heard.length - 1][2]).toBe('cancel');
	expect(app.act).not.toHaveBeenCalled();
	expect(ctl.sliding).toBeNull();
});

test('模块自己的杆归模块', ()=>{
	const mine = jest.fn(), theirs = jest.fn(), ctl = createPanelController({ app: { getState: ()=>({ title: 't', modules: [] }), slide: theirs }, local: { owns: (id)=>id.startsWith('x:'), act(){}, slide: mine, view: ()=>[], pages: ()=>({ over: { time: [slider] } }) } });
	ctl.setOpen(true);
	ctl.slideStart(uvOf(ctl.layout.buttons.find((x)=>x.id === 'x:light'), 0.2)); ctl.slideEnd();
	expect([mine.mock.calls.length, theirs.mock.calls.length]).toEqual([2, 0]);
});

test('一直拖:值每帧都交给模块,板一秒最多重画十来次;松手那一刻当场画到定下的值;射线扫过别的按钮不算', ()=>{
	let shown = 0.25;
	const heard = [], ctl = createPanelController({ app: { getState: ()=>stateOf([{ label: '亮度', track: { ...slider.track, value: shown } }]), slide: (id, v, p)=>{ shown = v; heard.push(p); ctl.refresh(); } } });
	ctl.setOpen(true);
	const tab = ctl.layout.buttons.find((b)=>b.id === 'tab:time');
	ctl.click('panel', { u: (tab.x + 5) / PANEL_W, v: 1 - (tab.y + 5) / PANEL_H }); ctl.tick(1); ctl.dirty.panel = false;
	const b = ctl.layout.buttons.find((x)=>x.id === 'x:light'), value = ()=>ctl.layout.buttons.find((x)=>x.id === 'x:light').track.value;
	let paints = 0;
	const frame = ()=>{ ctl.tick(1 / 72); if(ctl.dirty.panel){ paints += 1; ctl.dirty.panel = false; } };
	ctl.slideStart(uvOf(b, 0.1)); frame();
	for(let i = 1; i <= 72; i += 1){ ctl.slideMove(uvOf(b, 0.1 + i / 100)); ctl.hoverAt('panel', { u: (tab.x + 5 + (i % 2) * 900) / PANEL_W, v: 1 - (tab.y + 5) / PANEL_H }); frame(); }
	expect(heard.filter((p)=>p === 'move')).toHaveLength(72);
	expect(paints).toBeGreaterThan(12); expect(paints).toBeLessThan(22);
	expect(ctl.hover).toBe('x:light');
	for(let i = 0; i < 6; i += 1){ frame(); }
	expect(value()).toBeCloseTo(0.82, 6);      // 停住不动:欠着的那一次补上
	ctl.slideMove(uvOf(b, 0.9)); ctl.slideEnd();
	expect(value()).toBeCloseTo(0.9, 6); expect(ctl.dirty.panel).toBe(true);
	paints = 0; for(let i = 0; i < 30; i += 1){ frame(); }
	expect(paints).toBe(1);
});

const curve = { title: '高度', alt: [0, 10, 5, -3], sun: [0, 0, 0, 0], now: 0.2, marks: [] };
test('信息卡的高度曲线:给了 drag 才能拖,拖到哪里报 0–1;照片占一块、不和曲线叠', ()=>{
	const heard = [], card = { title: 'Vega', rows: [['a', 'b']], photo: { url: 'x.webp' }, curve: { ...curve, drag: true } };
	const ins = createInspector({ detail: ()=>card, slide: (...a)=>heard.push(a.slice(0, 2)) });
	ins.show({ key: 's:1' });
	const { layout } = ins, b = layout.buttons.find((x)=>x.id === CARD_CURVE), at = (f)=>({ u: (b.x + f * b.w) / CARD_W, v: 1 - (b.y + b.h / 2) / CARD_H });
	expect(layout.photo.y + layout.photo.h).toBeLessThanOrEqual(layout.curve.head);
	expect(ins.cardClick(at(0.5))).toBeNull();
	expect(ins.slideStart(at(0.25))).toBe(true);
	ins.slideMove(at(0.75)); ins.slideMove(at(2)); ins.slideEnd(); ins.slideEnd();
	expect(heard).toEqual([[0.25, 'start'], [0.75, 'move'], [1, 'move'], [1, 'end']]);
	expect(layoutCard({ ...card, curve }).buttons.some((x)=>x.id === CARD_CURVE)).toBe(false);
});

test('曲线一直拖:时刻每帧拨,卡片一秒最多重画十来次,停住后补上;空手时操作说明按手势写', ()=>{
	let v = 0, bare = false;
	setLang('zh');
	const ins = createInspector({ detail: ()=>({ title: 'Vega', rows: [['时刻', `${v}`]], curve: { ...curve, drag: true } }), label: ()=>({ title: 'Vega' }), slide: (x)=>{ v = x; }, hands: ()=>bare });
	ins.show({ key: 's:1' });
	const b = ins.layout.buttons.find((x)=>x.id === CARD_CURVE), at = (f)=>({ u: (b.x + f * b.w) / CARD_W, v: 1 - (b.y + b.h / 2) / CARD_H });
	let paints = 0;
	const frame = ()=>{ ins.tick(1 / 72); if(ins.dirty.card){ paints += 1; ins.dirty.card = false; } };
	ins.slideStart(at(0.1)); frame(); paints = 0;
	for(let i = 1; i <= 72; i += 1){ ins.slideMove(at(0.1 + i / 100)); expect(v).toBeCloseTo(0.1 + i / 100, 6); frame(); }
	expect(paints).toBeGreaterThan(12); expect(paints).toBeLessThan(22);
	for(let i = 0; i < 6; i += 1){ frame(); }
	expect(Number(ins.card.rows[0][1])).toBeCloseTo(0.82, 6);
	ins.slideEnd();
	expect(ins.card.footer).toMatch(/扳机/); ins.aim({ key: 's:2' }); expect(ins.tag.hint).toMatch(/扳机/);
	bare = true; ins.tick(1); ins.aim({ key: 's:3' });
	[ins.card.footer, ins.tag.hint].forEach((t)=>{ expect(t).toMatch(/捏/); expect(t).not.toMatch(/扳机|握把|B \/ Y/); });
	setLang('en');
});

test('3D 星盘显示哪些星体:记在本机,坏掉的记录退回缺省;订阅得到', ()=>{
	window.localStorage.clear(); chartPrefs.forget();
	expect(chartPrefs.get()).toEqual(CHART_PREFS_DEFAULT);
	const heard = jest.fn(), off = chartPrefs.subscribe(heard), was = chartPrefs.get().planets;
	chartPrefs.flip('planets', 'Uranus');
	expect(heard).toHaveBeenCalledTimes(1);
	expect(chartPrefs.get().planets).not.toBe(was);
	expect(chartPrefs.get().planets).toContain('Uranus');
	chartPrefs.forget();
	expect(chartPrefs.get().planets).toContain('Uranus');
	chartPrefs.flip('planets', 'Uranus');
	expect(chartPrefs.get().planets).toEqual(was);
	off(); chartPrefs.reset();
	expect(heard).toHaveBeenCalledTimes(2);
	window.localStorage.setItem(CHART_PREFS_KEY, '{"planets":7'); chartPrefs.forget();
	expect(chartPrefs.get()).toEqual(CHART_PREFS_DEFAULT);
});
