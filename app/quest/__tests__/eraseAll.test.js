// 「清除我的资料」:点两下才清;除了界面语言一样不留;清完页面收尾时再存也存不进去;头显里清完跟着退出
import { eraseAll, isErased, watchErase } from '../eraseAll';
import * as pwa from '../questPwa';
import { LANG_KEY, setLang } from '../questI18n';
import { aboutPages, createAboutPage, ERASE_ID, WIPE_ID } from '../xr/aboutPage';
import { createPanelController } from '../xr/panelController';
import { buildXrPanelState, runXrAction } from '../questXrBridge';
import { PANEL_H, PANEL_W } from '../xr/xrPanel';

const clock = { t: 1000 };
let now;
beforeAll(()=>{ now = jest.spyOn(performance, 'now').mockImplementation(()=>clock.t); setLang('zh'); });
afterAll(()=>{ now.mockRestore(); });
const button = (p)=>(p.rows('planetarium')[2].items.find((b)=>b.id === ERASE_ID || b.id === WIPE_ID));

test('第一下只是问;手一抖的第二下不算;隔太久、翻了页都要重新来;第二下才清', ()=>{
	const erase = jest.fn(()=>true), p = createAboutPage({ erase }); p.act('open');
	expect(button(p).id).toBe(ERASE_ID); expect(p.act('erase')).toBe(false); expect(button(p)).toMatchObject({ id: WIPE_ID, armed: true });
	clock.t += 100; expect(p.act('wipe')).toBe(false); clock.t += 7000; expect(button(p).id).toBe(ERASE_ID); expect(p.act('wipe')).toBe(false); expect(erase).not.toHaveBeenCalled();
	p.act('erase'); p.act('next'); expect(p.rows('planetarium')[2].items.some((b)=>/erase|wipe/.test(b.id))).toBe(false); p.act('prev'); expect(button(p).id).toBe(ERASE_ID);
	p.act('erase'); clock.t += 900; expect(p.act('wipe')).toBe(true); expect(erase).toHaveBeenCalledTimes(1);
});
test('头显里走一遍:清完只剩语言,算过的盘那个库也删,再存也存不进去;删完才退出沉浸', async ()=>{
	const bases = ['horosa-cache-v1', '别的'], asked = []; class Idb { open(){ return {}; } databases(){ return Promise.resolve(bases.map((name)=>({ name }))); } deleteDatabase(name){ const q = {}; asked.push([name, q]); return q; } }
	window.indexedDB = new Idb(); sessionStorage.setItem('a', '1');
	['horosa.quest.profiles.v1', 'horosa.quest.home.v1', 'chart3dOpt', 'aspects'].forEach((k)=>localStorage.setItem(k, '1')); expect(localStorage.getItem(LANG_KEY)).toBe('zh');
	const aboutPage = createAboutPage(), exit = jest.fn(), ctx = { profile: null, module: 'planetarium', aboutPage };
	const ctl = createPanelController({ app: { getState: (tab)=>buildXrPanelState(ctx, tab), act: (id)=>runXrAction(id, ctx) }, local: { exit } });
	const tap = (id)=>{ const b = ctl.layout.buttons.find((x)=>x.id === id); expect([id, !!b]).toEqual([id, true]); ctl.click('panel', { u: (b.x + b.w / 2) / PANEL_W, v: 1 - (b.y + b.h / 2) / PANEL_H }); clock.t += 900; ctl.tick(0.9); };
	ctl.setOpen(true); tap('tab:more'); tap('about:open'); tap(ERASE_ID); expect(exit).not.toHaveBeenCalled(); expect(localStorage.length).toBe(5); expect(isErased()).toBe(false);
	tap(WIPE_ID); expect(isErased()).toBe(true); expect(sessionStorage.length).toBe(0); await new Promise((r)=>setTimeout(r, 0));
	expect(asked.map((x)=>x[0])).toEqual(bases); expect(exit).not.toHaveBeenCalled(); asked.forEach((x)=>x[1].onsuccess()); await new Promise((r)=>setTimeout(r, 0)); expect(exit).toHaveBeenCalledTimes(1); expect(()=>window.indexedDB.open('horosa-cache-v1')).toThrow(); expect(Object.keys(localStorage)).toEqual([LANG_KEY]);
	localStorage.setItem('horosa.quest.session.v1', '{}'); expect(Object.keys(localStorage)).toEqual([LANG_KEY]);
});
test('别的页面清了:这一页不再往里写,不在头显里就重新载入;正在头显里的不动它', ()=>{
	const make = (state)=>{ class Store { setItem(k, v){ this[k] = v; } } const on = {}, win = { localStorage: new Store(), location: { reload: jest.fn() }, HorosaXrBoot: { state }, addEventListener: (t, f)=>{ on[t] = f; } }; watchErase(win); return { win, on }; };
	const a = make('ended'); a.on.storage({ key: 'x', newValue: '1' }); a.on.storage({ key: 'horosa.quest.erase.v1', newValue: null }); a.win.localStorage.setItem('k', 1); expect([a.win.localStorage.k, a.win.location.reload.mock.calls.length]).toEqual([1, 0]);
	a.on.storage({ key: 'horosa.quest.erase.v1', newValue: '5' }); a.win.localStorage.setItem('m', 1); expect([a.win.localStorage.m, a.win.location.reload.mock.calls.length]).toEqual([undefined, 1]);
	const b = make('live'); b.on.storage({ key: 'horosa.quest.erase.v1', newValue: '5' }); b.win.localStorage.setItem('m', 1); expect([b.win.localStorage.m, b.win.location.reload.mock.calls.length]).toEqual([undefined, 0]);
});
test('说「点下面的按钮」的那一段总在有按钮的那一页(断网那句话最长时也是)', ()=>{
	const line = jest.spyOn(pwa, 'offlineText').mockReturnValue('Not ready for offline use yet. Some of the files did not finish downloading. Keep the app open with Wi-Fi on for a few minutes, then look here again.');
	['zh', 'en'].forEach((lang)=>{ setLang(lang); ['planetarium', 'chart3d', 'pdsphere'].forEach((m)=>{ expect(aboutPages(m)[0].lines.join('')).toMatch(/清除我的资料|Erase my data/); }); }); line.mockRestore(); setLang('zh');
});
test('存满了、写不进:照样清得掉', ()=>{
	class Full { setItem(){ throw new Error('满了'); } removeItem(k){ delete this[k]; } } const box = new Full(); box['horosa.quest.profiles.v1'] = '[]'; box.other = '1';
	expect(eraseAll({ localStorage: box, sessionStorage: { clear(){} } })).toBe(true); expect(Object.keys(box)).toEqual([]);
});
test('存储不可用:不出错,也不谎称清了', ()=>{ expect(eraseAll(null)).toBe(false); expect(eraseAll({ get localStorage(){ throw new Error('x'); } })).toBe(false); });
