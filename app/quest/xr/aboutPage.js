// 菜单「更多」页里的「关于」:版本、离线与隐私、许可与源代码、联系、第三方组件。装好的应用看不到平面上的「关于」面板,
// AGPL 第 5 条要的声明与取得源代码的途径在这里也得看得到。第三方清单、版本与地址取自平面那份的同一出处;许可那段话两边一字不差(测试对着)。
import { THIRD_PARTY, sitePage } from '../AboutPanel';
import RELEASE from '../quest_release.json';
import { offlineText } from '../questPwa';
import { wrapText } from './holo';
import { PANEL_W } from './xrPanel';
import { L, getLang } from '../questI18n';
import { eraseAll } from '../eraseAll';

export const ABOUT_ID = 'about:';
export const ERASE_ID = `${ABOUT_ID}erase`;      // 第一下
export const WIPE_ID = `${ABOUT_ID}wipe`;        // 再点一下:真清,跟着退出(见 panelController.js)
const ARM_MS = 6000;        // 第一下点过以后这么久之内再点才算
const SURE_MS = 500;        // 手一抖连着点了两下的不算
const SIZE = 34;
const WIDE = PANEL_W - 48 * 2;
const LINES = 9;            // 一页写几行(加上标题与翻页那行,不高过命盘页)

export const ABOUT = {
	name: ()=>L(RELEASE.appName, RELEASE.appNameEn || RELEASE.appName),
	version: ()=>L(`版本 ${RELEASE.version}`, `Version ${RELEASE.version}`),
	what: ()=>L('天文馆、3D 星盘与主限法天球。全部计算都在这台头显上完成,不上传任何数据;首次下载完以后,断网也能用。', 'Planetarium, 3D chart and primary directions. Everything is calculated on this headset, none of your data is uploaded, and it works offline once downloaded.'),
	// 删命盘的地方:天文馆没有「命盘」页签,从「更多」里那张卡片进去
	stored: (module)=>(module === 'planetarium' ? L('命盘只存在这台头显上,在「更多」的「生日与命盘」里点「存过的」,可逐条删除;点下面的「清除我的资料」,连设置在内全部清掉。', 'Charts are stored only on this headset. Delete them one by one under More, Birth charts, Saved, or tap Erase my data below to remove everything, settings included.')
		: L('命盘只存在这台头显上,在「命盘」页里点「存过的」,可逐条删除;点下面的「清除我的资料」,连设置在内全部清掉。', 'Charts are stored only on this headset. Delete them one by one under Chart, Saved, or tap Erase my data below to remove everything, settings included.')),
	contact: ()=>`${L('联系:', 'Contact: ')}${RELEASE.supportEmail}`,
	privacy: ()=>`${L('隐私政策:', 'Privacy policy: ')}${sitePage('privacy.html')}`,
	license: ()=>L('本应用按 GNU Affero 通用公共许可证第 3 版(AGPL-3.0)发布,不提供任何担保。你可以依照该许可证再发布、修改本应用。', 'This app is released under the GNU Affero General Public License, version 3 (AGPL-3.0), without any warranty. You may redistribute and modify it under the terms of that license.'),
	source: ()=>`${L('完整源代码:', 'Complete source code: ')}${RELEASE.sourceUrl}`,
	fullText: ()=>`${L('许可证全文:', 'Full license text: ')}${sitePage('licenses/LICENSE.html')}`,
	notices: ()=>`${L('第三方声明全文:', 'Third-party notices: ')}${sitePage('licenses/THIRD_PARTY_NOTICES.html')}`,
};

// 每页一个标题、几段话;第三方清单一页写不下就接着翻。面板隔几帧来问一次:同一种语言只折一次行
let made = { key: '', pages: null };
export function aboutPages(module = ''){
	const offline = offlineText(), key = `${getLang()}|${module}|${offline}`;
	if(made.key === key){ return made.pages; }
	const pages = [];
	const put = (title, paras, gap)=>{
		let lines = [];
		paras.forEach((p)=>{
			const got = wrapText(p, SIZE, WIDE, 99);
			if(lines.length && lines.length + (gap ? 1 : 0) + got.length > LINES){ pages.push({ title, lines }); lines = []; }
			if(lines.length && gap){ lines.push(''); }
			lines.push(...got);
		});
		pages.push({ title, lines });
	};
	put(`${ABOUT.name()} · ${ABOUT.version()}`, [ABOUT.what(), ABOUT.stored(module), ...(offline ? [offline] : []), ABOUT.contact(), ABOUT.privacy()], true);
	put(L('许可(自由软件)', 'License (free software)'), [ABOUT.license(), ABOUT.source(), ABOUT.fullText(), ABOUT.notices()], true);
	put(L('主要的第三方组件与数据', 'Main third-party components and data'), THIRD_PARTY.map((t)=>`${t.name} — ${t.holder} · ${t.license}`), false);
	made = { key, pages };
	return pages;
}

export function createAboutPage({ erase = eraseAll } = {}){
	let at = null;         // null = 没开着
	let armed = null;      // 「清除我的资料」哪一刻点的第一下
	const since = ()=>(armed === null ? Infinity : performance.now() - armed);
	return {
		get page(){ return at; },
		fresh(){ at = null; armed = null; },
		// 返回 true = 真清了
		act(key, module){
			if(key === 'erase'){ armed = performance.now(); return false; }
			if(key === 'wipe'){ const t = since(); if(t < SURE_MS){ return false; } armed = null; return t <= ARM_MS && erase(); }
			armed = null;
			if(key === 'open'){ at = 0; }
			else if(key === 'back'){ at = null; }
			else if(key === 'prev' || key === 'next'){ const last = aboutPages(module).length - 1; at = Math.max(0, Math.min(last, Math.min(last, at || 0) + (key === 'next' ? 1 : -1))); }
			return false;
		},
		rows(module){
			if(at === null){ return null; }
			const pages = aboutPages(module), n = Math.min(at, pages.length - 1), { title, lines } = pages[n], sure = since() <= ARM_MS;      // 换了语言页数可能少一页
			return [
				{ text: [title], size: 44, strong: true },
				{ text: lines, size: SIZE, h: LINES * Math.round(SIZE * 1.4) },
				{ label: '', display: L(`第 ${n + 1} 页,共 ${pages.length} 页`, `Page ${n + 1} of ${pages.length}`), small: true, alignRight: true, items: [
					...(n === 0 ? [{ id: sure ? WIPE_ID : ERASE_ID, label: sure ? L('再点:清掉并退出', 'Tap again to erase and exit') : L('清除我的资料', 'Erase my data'), kind: 'danger', armed: sure }] : []),
					{ id: `${ABOUT_ID}prev`, label: '‹', kind: 'plain', off: n === 0 }, { id: `${ABOUT_ID}next`, label: '›', kind: 'plain', off: n >= pages.length - 1 }, { id: `${ABOUT_ID}back`, label: L('返回', 'Back'), kind: 'plain', back: true, title: L('关于', 'About') },
				] },
			];
		},
	};
}
