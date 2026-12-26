// 三个模块的整块面板:应用给的(questXrBridge)+ 会话给的(threeXR 里 local 那一份)+ 模块自己的几页,都是真的;天空、球、天球的引擎也是真的,只有会话那头(放大镜、转身、声音)是假的。
// 菜单的测试与出图用。用它的测试文件要先把 three 换成真的,并带上 fatLines(见 plainStyle.test.js)。
import React from 'react';
import * as THREE from 'three';
import { buildXrPanelState, freshPages, runXrAction } from '../../questXrBridge';
import { createChartPage } from '../../xr/chartPage';
import { createAboutPage } from '../../xr/aboutPage';
import { createPanelController } from '../../xr/panelController';
import { createSkyRig } from '../../xr/skyRig';
import { lensItems } from '../../xr/lensPref';
import { layoutPanel, PANEL_W, PANEL_H } from '../../xr/xrPanel';
import { createPdPages, createPdPlayer, pdSurface } from '../../xr/pdInspect';
import { PD_VIEWS } from '../../xr/pdLevel';
import { skySurface } from '../../panes/skyBridge';
import { playItems } from '../../panes/skyPanel';
import { stepProfileTime } from '../../questProfile';
import { L } from '../../questI18n';
import { chartWorld } from './chartWorld';
import { pdBench } from './pdBench';
import { mainOf } from './readingWorld';
import { skyWorld } from './skyWorld';

global.React = React;      // 测试里的编译不替组件引 React(「解盘」要用)
// 站法的名字照 skyTarget 与 chartTarget
const SKY_VIEWS = { ground: { label: ()=>L('站在地面', 'On the ground') }, outside: { label: ()=>L('从外面看', 'From outside') } }, BALL_VIEWS = { inside: { label: ()=>L('站在球心', 'Stand inside') }, orb: { label: ()=>L('捧在面前', 'Globe in front') } };
const PLACE = { name: '北京', en: 'Beijing', gpsLat: 39.9, gpsLon: 116.4 };
export const PROFILES = [
	{ id: 'a', name: '示例甲', date: '1990-06-15', time: '08:30:00', zone: '+08:00', zoneAuto: true, place: PLACE }, { id: 'b', name: '示例乙', date: '1985-01-02', time: '12:00:00', zone: '+08:00', place: { name: '上海', en: 'Shanghai', gpsLat: 31.2, gpsLon: 121.5 } },
	{ id: 'c', name: '示例丙', date: '2000-01-01', time: '00:00:00', zone: '+00:00', place: { name: '悉尼', en: 'Sydney', gpsLat: -33.9, gpsLon: 151.2 } }, { id: 'd', name: '示例丁', date: '2001-01-01', time: '00:00:00', zone: '+00:00', place: null },
	...Array.from({ length: 8 }, (_, i)=>({ id: `e${i}`, name: `存着的第 ${i + 5} 盘`, date: '2002-01-01', time: '00:00:00', zone: '+00:00', place: PLACE })),
];

/** 一块面板:module = 哪个模块;mine = 那个模块自己的 panel;views = 站法;more = 应用那头另给的 */
function menuOf({ module, mine, views, view, setView, surface, floor = false, close = ()=>{}, exit = ()=>{}, session = { environmentBlendMode: 'opaque' } }){
	const did = [], room = { session }, app = {
		profile: PROFILES[0], profiles: PROFILES.slice(), chartPage: createChartPage({ search: ()=>Promise.resolve([]), warm: ()=>Promise.resolve() }), aboutPage: createAboutPage({ erase: ()=>{ did.push(['erase']); return true; } }), options: { hsys: 0, zodiacal: 0, siderealAyanamsa: '' }, busy: false, lost: '',
	};
	const ctx = ()=>({
		profile: app.profile, profiles: app.profiles, module, computing: app.busy, failure: app.lost, chartPage: app.chartPage, aboutPage: app.aboutPage, options: app.options, surface: surface(),
		applyProfile: (p)=>{ did.push(['apply', p.id, p.date, p.time]); app.profile = p; }, setNow: ()=>did.push(['setNow']), switchModule: (k)=>did.push(['module', k]), castSky: ()=>did.push(['cast']),
		saveProfile: (p)=>{ did.push(['save', p.id]); return true; }, deleteProfile: (id)=>{ did.push(['delete', id]); app.profiles = app.profiles.filter((p)=>p.id !== id); }, setOptions: (v)=>{ did.push(['options', v]); app.options = { ...app.options, ...v }; },
	});
	let lens = 'm', ground = true, sound = true;
	const ctl = createPanelController({
		app: { getState: (tab)=>buildXrPanelState(ctx(), tab), act: (id)=>{ did.push(['act', id]); runXrAction(id, ctx()); }, fresh: ()=>freshPages(ctx()), typing: ()=>ctx().chartPage.typing() },
		local: {
			help: true,
			view: ()=>[...Object.keys(views).map((k)=>({ id: `view:${k}`, label: views[k].label(), active: view() === k })), { id: 'view:reset', label: L('复位', 'Reset'), active: false }],
			toggles: ()=>[...(floor ? [{ id: 'local:ground', label: L('脚下地面', 'Floor'), on: ground }] : []), { id: 'local:sound', label: L('手势音效', 'Sounds'), on: sound }, ...((mine.toggles && mine.toggles()) || [])],
			...(mine.labels ? { labels: ()=>mine.labels() } : {}), ...(mine.space ? { space: ()=>mine.space() } : {}), ...(mine.pages ? { pages: (...a)=>mine.pages(...a) } : {}), ...(mine.shown ? { shown: (tab, again)=>mine.shown(tab, again) } : {}), ...(mine.fresh ? { fresh: ()=>mine.fresh() } : {}), ...(mine.typing ? { typing: ()=>mine.typing() } : {}), ...(mine.slide ? { slide: (...a)=>mine.slide(...a) } : {}),
			session: ()=>(mine.session ? mine.session() : room.session), lens: ()=>lensItems(lens),
			owns: (id)=>/^(view|lens|local):/.test(id) || !!mine.owns(id),
			act: (id)=>{
				did.push(['own', id]);
				if(mine.owns(id)){ mine.act(id); } else if(id.startsWith('lens:')){ lens = id.slice(5); } else if(id === 'view:reset'){ did.push(['reset']); } else if(id.startsWith('view:')){ setView(id.slice(5)); } else if(id === 'local:ground'){ ground = !ground; } else if(id === 'local:sound'){ sound = !sound; }
			},
			exit: ()=>{ did.push(['exit']); exit(); },
		},
	});
	const ids = ()=>ctl.layout.buttons.map((b)=>b.id), find = (id)=>ctl.layout.buttons.find((b)=>b.id === id), at = (b)=>({ u: (b.x + b.w / 2) / PANEL_W, v: 1 - (b.y + b.h / 2) / PANEL_H });
	const tap = (id)=>{ const b = find(id); if(!b){ throw new Error(`${module} ${ctl.tab} 页上没有 ${id}:${ids().join(' ')}`); } const got = ctl.click('panel', at(b)); ctl.tick(0.2); return got; };
	return { module, ctl, app, did, room, ids, find, at, tap, mine, close, layoutPanel, L };
}

// 「化成盘」的那扇门:记下开的是哪一种
export function flatDoorStub(){ const f = { on: false, kind: null, asked: [], warmed: 0, warm(){ f.warmed += 1; }, open(k){ f.on = true; f.kind = k; f.asked.push(k); }, back(){ f.on = false; f.asked.push('back'); } }; return f; }

const quiet = ()=>new Proxy({ mode: 'off' }, { get: (t, k)=>(k in t ? t[k] : ()=>null), set: (t, k, v)=>{ t[k] = v; return true; } });
export function skyMenu(cat, { at = '2026-12-21 21:00:00', deepReady = true, state = 'ready', session } = {}){
	const w = skyWorld(THREE, cat, { at }), { sky, engine, page, bridge } = w;
	let value = 0, back = false, limit = 6, big = true, spot = { ...PLACE }, svc = null;
	Object.assign(engine, { state, retry: ()=>{ engine.state = 'loading'; } });
	const go = (v)=>{ value = v; engine.rate = v / 86400; };
	Object.assign(page, {
		play: (v)=>{ if(v === 'back'){ back = !back; go(-value); } else { go(back ? -v : v); } }, playValue: ()=>value, playOptions: ()=>playItems(value, back), stepBy: (n, u)=>{ go(0); engine.setTime(engine.jd + n * ({ d: 1, h: 1 / 24 }[u] || 30)); },
		goNow: ()=>{ go(0); }, goHome: ()=>{ go(0); }, atHome: ()=>false, placeOf: ()=>spot, goPlace: (p)=>{ spot = p; return true; }, goWhen: ()=>true, starLimit: limit, changeLimit: (v)=>{ limit = v; page.starLimit = v; }, bigDiscs: true, changeDiscs: (v)=>{ big = v; page.bigDiscs = big; }, layers: engine.layers, changeLayers: (l)=>{ engine.layers = l; page.layers = l; },
	});
	sky.stage.drawnStars = 5123;
	bridge.sky = { leaping: ()=>Math.abs(engine.rate) >= 1 };
	const deep = { ready: deepReady, open: false, active: false, amount: 0, era: 0, warm(){}, fly(){}, goHome(){}, away: ()=>42.4, tick(){}, check: ()=>null, dispose(){}, spread: (on)=>{ deep.open = on; deep.active = on; }, travel: (y)=>{ deep.era = y; deep.active = deep.open || y !== 0; }, reset: ()=>{ deep.open = false; deep.active = false; deep.era = 0; } };
	const orrery = { mode: 'off', target: 'Mars', lon: 134.6, retro: false, ahead(){}, hide(){}, set: (m)=>{ orrery.mode = m; }, put(){}, aim: ()=>false, tick(){}, repaint(){}, check: ()=>null, dispose(){} };
	const rig = createSkyRig({ sky, bridge, app: { getState: ()=>({ time: { current: '2026-12-21 21:00' }, play: playItems(value, back), speed: value }), act: (id)=>page.play(Number(id.split(':')[1])) }, parts: { traceView: quiet, deepStars: ()=>deep, orrery: ()=>orrery, ambience: quiet, meteors: quiet } });
	const heard = [], ins = { selected: null, locked: false, toggleLock(){} };
	svc = {
		flat: flatDoorStub(),
		say: (t)=>{ if(t){ heard.push(t); } }, lookAt(){}, setView: (v)=>{ sky.view = v; }, show: (t)=>{ ins.selected = t; }, close: ()=>{ ins.selected = null; }, unlock(){}, sounds: { play: (k)=>heard.push(`声:${k}`), note(){}, context: ()=>null }, refreshPanel(){ m.ctl.refresh(); }, closePanel(){ m.ctl.setOpen(false); }, overlay: new THREE.Group(), session: null, rayFor: ()=>null,
		lensOn: ()=>false, setLens(){}, ins, selected: ()=>ins.selected, panelOpen: ()=>m.ctl.open, hintUp: ()=>false, gestures: { claim(){}, zooming: ()=>false }, pluck: { held: ()=>false, forget(){}, drop(){} }, headNow: ()=>sky.head, gazeNow: ()=>({ x: 0, y: 0, z: -1 }),
	};
	if(session){ svc.session = session; }
	const m = menuOf({ module: 'planetarium', mine: rig.panel, views: SKY_VIEWS, view: ()=>sky.view, setView: (v)=>{ sky.view = v; }, surface: ()=>skySurface(bridge), close: ()=>rig.onEnd() });
	rig.onStart(svc);
	const c = { dt: 0, real: 0, away: false, head: sky.head, gaze: { x: 0, y: 0, z: -1 }, headUp: { x: 0, y: 1, z: 0 }, view: 'ground', ball: null, lens: 1 };
	const frame = (n = 1, dt = 1 / 72)=>{ for(let k = 0; k < n; k += 1){ c.dt = dt; c.real = dt; c.view = sky.view; rig.beforeFrame(c); rig.afterPlace(c); } };
	return Object.assign(m, { rig, sky, engine, page, bridge, svc, heard, frame, deep, orrery, speed: ()=>value });
}
/** real = 「解盘」读的那张真命盘(readingWorld 的编号);不给就没有盘可读 */
export function chartMenu(cat, { look, inside = false, session, real = null, ...o } = {}){
	const w = chartWorld(cat, { ...(look ? { look } : {}), inside, ...o });
	if(real){ Object.assign(w.main.props, mainOf(real).props, { onChange: w.main.props.onChange }); }
	let view = inside ? 'inside' : 'orb';
	const m = menuOf({ module: 'chart3d', mine: w.panel, views: BALL_VIEWS, view: ()=>view, setView: (v)=>{ view = v; w.go(v === 'inside'); }, surface: ()=>null, floor: true, close: ()=>w.close(), ...(session ? { session } : {}) });
	return Object.assign(m, { w, e: w.e });
}
export function pdMenu({ session, ...o } = {}){
	const b = pdBench(o), player = createPdPlayer(b.inst), pages = createPdPages(b.inst, player), surface = pdSurface(b.inst, player);
	let view = 'inside';
	const m = menuOf({ module: 'pdsphere', mine: pages, views: PD_VIEWS, view: ()=>view, setView: (v)=>{ view = v; }, surface: ()=>surface, floor: true, close: ()=>{ pages.dispose(); b.engine.dispose(); }, ...(session ? { session } : {}) });
	return Object.assign(m, { ...b, player });
}
export const stepOne = stepProfileTime;

// ---------- 走遍一块面板 ----------
// 点了会换到别的一页、别的一类的(不改东西):一路点进去,见过的按钮都记下
const BACK = (id)=>/(^|:)back$/.test(id) && !/^(play|ball:play|style:part|evcat|findcat):back$/.test(id);
const OPENS = /^(back$|tab:|findcat:|evcat:|sky-at:(when|place|zone|coords|back)$|sky-read(:back)?$|ball:(drag|lean|back|findcat:)|chart:(new|when|place|coords|rename|zodiac|zone|houses|saved|south|back)$|chart:zcat:|chart:page:|about:(open|back|next|prev)$|style:(go:|back$|group:|page:|part:)|read:(cat:|open:|back$|page:)|pd:(cat:|list:|page:|turn:|pad:(open|back)$)|find-zoom$)/;
/** 见过的全部按钮。m.onLook(layout, state) = 每看到一块板叫一次 */
export function walk(m, { most = 900 } = {}){
	const seen = new Set(), done = new Set(), { ctl } = m;
	if(!ctl.open){ ctl.setOpen(true); }
	const look = ()=>{ ctl.refresh(); if(m.onLook){ m.onLook(ctl.layout, ctl.state); } m.ids().forEach((id)=>seen.add(id)); };
	look();
	// 每换一页(连同它开着的小页)重新算一遍还有哪些没点过:先这一页里头的,再它底下的几小页,都点过了退出来、换下一个页签
	for(let n = 0; n < most; n += 1){
		look();
		const here = m.ids().filter((id)=>OPENS.test(id)), sig = (id)=>(id.startsWith('tab:') ? id : `${ctl.tab}|${id}`), fresh = here.filter((id)=>!done.has(sig(id)) && !BACK(id)), top = (id)=>(ctl.layout.tabs || []).includes(id.slice(4)), next = fresh.find((id)=>!id.startsWith('tab:')) || fresh.find((id)=>!top(id)) || here.find(BACK) || fresh[0];
		if(!next){ break; }
		if(!BACK(next)){ done.add(sig(next)); }
		m.tap(next);
	}
	return seen;
}
// 点过一样东西才出来的那几颗(看它走的路、放大看、跳到它最高时……):走遍以后再逐条点。一条里前一下点不到,后面的就不点
// 新建一盘、真改了年份:「不改了」「保存」才出来
const DRAFT = ['chart:new', ...'1991'.split('').map((d)=>`chart:n:${d}`), 'chart:back'];
export const POKES = {
	planetarium: [DRAFT, ['tab:find', 'findcat:bodies', 'find:body:Mars', 'find-path', 'play:430820'], ['tab:find', 'findcat:bodies', 'find:body:Sun'], ['tab:find', 'findcat:bodies', 'find:body:Moon', 'find-zoom'], ['tab:find', 'findcat:stars', 'find:star:97649'], ['tab:events', 'evcat:eclipse', 'event:0'], ['tab:events', 'evcat:tonight', 'event-ahead', 'event:0'], ['chart:place', 'chart:k:a']],
	chart3d: [DRAFT, ['tab:find', 'ball:findcat:body', 'ball:find:b:Sun'], ['tab:time', 'ball:drag'], ['tab:style', 'style:reset'], ['tab:more', 'exit'], ['chart:place', 'chart:k:a']],
	pdsphere: [DRAFT, ['tab:find', 'pd:cat:key', 'pd:turn:1', 'pd:turn:1', 'pd:turn:1', 'pd:set:key:User', 'pd:pad:open'], ['tab:events', 'pd:list:all', 'pd:today'], ['tab:more', 'exit'], ['chart:place', 'chart:k:a']],
};
// 照探针 route 指的路一颗颗点到它
export function reach(m, id){ for(let n = 0; n < 8; n += 1){ const at = m.ctl.route(id); if(!at){ return null; } m.tap(at); m.ctl.refresh(); if(at === id){ return id; } } return null; }
export function poke(m, seen, go = (id)=>reach(m, id)){
	POKES[m.module].forEach((line)=>line.every((id)=>{ if(!m.ctl.open){ m.ctl.setOpen(true); } const ok = go(id) !== null; m.ctl.refresh(); if(m.onLook){ m.onLook(m.ctl.layout, m.ctl.state); } m.ids().forEach((x)=>seen.add(x)); return ok; }));
	return seen;
}
/** 单子上的内容(哪颗星、哪一盘)不逐个比:只看这一类在不在 */
export const kindOf = (id)=>id.replace(/^(chart:(?:hit|load|drop|z|house|zhour|k|n|f|page|half|zminute|zstep|step):|sky-at:(?:hit|k|n|f|page|zhour|half|zminute|zstep|step):|find(?::body|:star|:con|:deep|:mansion):|event:|profile:|findcat:search:k:|pd:row:|pd:pad:n:|style:(?:b|l|hue|orb):|ball:find:[a-z]:|read:(?:open|turn):|ball:nudge:).*$/, '$1*').replace(/^(findcat:(?:bodies|con|deep|search)):\d+$/, '$1:#').replace(/^findcat:search:(try|page):.*$/, 'findcat:search:$1');
