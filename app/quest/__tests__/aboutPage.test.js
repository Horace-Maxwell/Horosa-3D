// 沉浸面板里的「关于」:版本、离线与隐私、许可与源代码、联系、第三方清单一样不少;两种语言每页都排得下;翻得到头、回得来。
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ABOUT, aboutPages, createAboutPage } from '../xr/aboutPage';
import AboutPanel, { THIRD_PARTY } from '../AboutPanel';
import RELEASE from '../quest_release.json';
import { createChartPage } from '../xr/chartPage';
import { layoutPanel } from '../xr/xrPanel';
import { cuts, faults } from './helpers/panelInk';
import { buildXrPanelState, runXrAction } from '../questXrBridge';
import { setLang, L } from '../questI18n';
import * as pwa from '../questPwa';

afterAll(()=>{ setLang('en'); });
const stateOf = (about)=>({ ...buildXrPanelState({ profile: null, module: 'planetarium', aboutPage: about }), langs: [{ id: 'lang:en', label: 'English' }], room: [{ id: 'room:x', label: 'See the room' }], tab: 'more' });

test.each(['zh', 'en'])('%s:该有的都有;每页在板内、字不小于 34、不超宽、不压按钮', (lang)=>{
	setLang(lang);
	const about = createAboutPage(), closed = layoutPanel(stateOf(about)), seen = [], ctx = { aboutPage: about };
	const open = closed.buttons.find((b)=>b.id === 'about:open');
	expect(open).toBeTruthy(); expect(faults(closed).concat(cuts(closed))).toEqual([]);
	expect(runXrAction('about:open', ctx)).toBe(true);
	for(let i = 0; i < aboutPages().length; i += 1){
		const l = layoutPanel(stateOf(about)), ids = l.buttons.map((b)=>b.id);
		expect(faults(l).concat(cuts(l))).toEqual([]); expect(l.tab).toBe('more');
		expect(ids).toEqual(expect.arrayContaining(['about:prev', 'about:next', 'about:back'])); expect(ids).not.toContain('about:open');
		// 返回在页头,翻页在页脚:正文夹在中间
		const y = (id)=>l.buttons.find((b)=>b.id === `about:${id}`).y, top = y('back') + 84, end = Math.min(y('prev'), y('next'));
		l.labels.filter((t)=>t.size && t.y > top).forEach((t)=>{
			seen.push(t.text);
			expect(t.size).toBeGreaterThanOrEqual(34); expect([t.text, t.y - t.size / 2 > top, t.y + t.size / 2 < end]).toEqual([t.text, true, true]);
			expect([t.text, /^[;,。;,、]/.test(t.text)]).toEqual([t.text, false]);      // 标点不落在行首
		});
		if(lang === 'en'){ seen.forEach((t)=>expect(t).not.toMatch(/[㐀-鿿]/)); }
		runXrAction('about:next', ctx);
	}
	expect(about.page).toBe(aboutPages().length - 1);      // 最后一页再点「›」不动
	const all = seen.join(''), solid = (s)=>s.replace(/\s+/g, '');
	[RELEASE.version, RELEASE.sourceUrl, RELEASE.supportEmail, 'privacy.html', 'licenses/LICENSE.html', 'licenses/THIRD_PARTY_NOTICES.html', 'AGPL-3.0', L('不提供任何担保', 'without any warranty'), L('不上传任何数据', 'none of your data is uploaded'), L('断网也能用', 'works offline')].forEach((x)=>expect(solid(all)).toContain(solid(x)));
	THIRD_PARTY.forEach((t)=>[t.name, t.holder, t.license].forEach((x)=>expect(solid(all)).toContain(solid(x))));
	runXrAction('about:back', ctx);
	expect(about.page).toBe(null); expect(layoutPanel(stateOf(about)).buttons.some((b)=>b.id === 'about:open')).toBe(true);
});
test('删命盘的地方照各模块真有的写:天文馆没有「命盘」页签,在「更多」里那张卡片后头', ()=>{
	['zh', 'en'].forEach((lang)=>{
		setLang(lang);
		['planetarium', 'chart3d', 'pdsphere'].forEach((module)=>{
			const about = createAboutPage(), chartPage = createChartPage(), ctx = { module, aboutPage: about, chartPage, profile: { id: 'a', name: 'A', date: '1990-06-15', time: '08:30:00', zone: '+08:00', place: null }, profiles: [], options: {} }, said = ()=>layoutPanel({ ...buildXrPanelState(ctx, 'more'), tab: 'more' });
			const more = said(), names = more.buttons.map((b)=>b.label), inChart = layoutPanel({ ...buildXrPanelState(ctx, 'chart'), tab: 'chart' }).buttons.map((b)=>b.label);
			runXrAction('about:open', ctx); const text = said().labels.map((l)=>l.text).join(''), solid = text.replace(/\s+/g, '');
			const path = module === 'planetarium' ? [L('更多', 'More'), L('生日与命盘', 'Birth charts')] : [L('命盘', 'Chart')];
			path.forEach((x)=>{ expect(names).toContain(x); expect(solid).toContain(x.replace(/\s+/g, '')); });
			expect(solid).toContain(module === 'planetarium' ? L('在「更多」的「生日与命盘」里点「存过的」', 'underMore,Birthcharts,Saved') : L('在「命盘」页里点「存过的」', 'underChart,Saved'));
			expect(inChart).toContain(L('存过的', 'Saved'));
		});
	});
});
test('许可那段话与平面的「关于」一字不差', ()=>{
	['zh', 'en'].forEach((lang)=>{ setLang(lang); expect(renderToStaticMarkup(<AboutPanel onClose={()=>{}} />)).toContain(ABOUT.license()); });
});
test('看到最后一页时换语言,页数少了也落在有的那一页;板高不跟着变', ()=>{
	const about = createAboutPage();
	setLang('en'); about.act('open');
	for(let i = 0; i < 9; i += 1){ about.act('next'); }
	const chart = { chart: { rows: null } }, h = layoutPanel({ ...stateOf(about), ...chart }).height;
	setLang('zh');
	expect(about.rows()[1].text.length).toBeGreaterThan(0);
	expect(layoutPanel({ ...stateOf(about), ...chart }).height).toBe(h);
	about.act('back');
	expect(layoutPanel({ ...stateOf(about), ...chart }).height).toBe(h);
});
test('此刻能不能断网用,写在第一页;状态变了、换了语言跟着变;没有离线缓存可言就不写', ()=>{
	const line = jest.spyOn(pwa, 'offlineText'), first = ()=>aboutPages()[0].lines.join('');
	expect(pwa.offlineText()).toBeNull();
	line.mockReturnValue('Not ready for offline use yet.');
	setLang('en');
	expect(first()).toContain('Not ready');
	line.mockReturnValue('Ready on this headset.');
	expect(first()).toContain('Ready on this headset.');
	expect(first()).not.toContain('Not ready');
	expect(aboutPages().every((p)=>p.lines.length <= 9)).toBe(true);
	line.mockRestore();
});
