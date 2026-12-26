// 关于与许可:AGPL 法律声明必须在界面上;第三方清单的许可与仓库第三方声明一致;内容版本查询在没有离线缓存接管时安静地给 null。
import fs from 'fs';
import path from 'path';
import React from 'react';
import ReactDOM from 'react-dom';
import { act } from 'react-dom/test-utils';
import { ConfigProvider } from 'antd';
import AboutPanel, { THIRD_PARTY } from '../AboutPanel';
import { askContentVersion } from '../questPwa';
import { setLang } from '../questI18n';

// 中文文案的法律声明逐字核对:界面语言定为中文(英文版另在 questI18nApp.test.js 里看)
beforeAll(()=>{ setLang('zh'); });

const NOTICES = fs.readFileSync(path.join(__dirname, '../../../../../THIRD_PARTY_NOTICES.md'), 'utf8');

test('面板给出 AGPL 声明、许可全文链接与第三方清单;Esc 关闭', ()=>{
	const onClose = jest.fn();
	const host = document.createElement('div');
	document.body.appendChild(host);
	act(()=>{ ReactDOM.render(<ConfigProvider autoInsertSpaceInButton={false}><AboutPanel version="abc123" onClose={onClose} /></ConfigProvider>, host); });
	const text = host.textContent;
	expect(text).toMatch(/GNU Affero 通用公共许可证第 3 版\(AGPL-3\.0\)发布/);
	expect(text).toMatch(/内容 abc123/);
	expect(text).toMatch(/瑞士星历表\(Swiss Ephemeris\)/);
	const links = [...host.querySelectorAll('a')].map((a)=>[a.textContent, a.getAttribute('href')]);
	// 站点内页面按当前页地址拼成完整地址(jsdom 下是 http://localhost/),经外链统一出口在新标签页打开
	const base = new URL('.', window.location.href).href;
	expect(links).toEqual([['许可证全文', `${base}licenses/LICENSE.html`], ['第三方声明全文', `${base}licenses/THIRD_PARTY_NOTICES.html`]]);
	expect(host.querySelector('a[target]')).toBe(null);
	expect(document.activeElement.textContent).toBe('关闭');
	act(()=>{ window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
	expect(onClose).toHaveBeenCalled();
	act(()=>{ ReactDOM.unmountComponentAtNode(host); });
	host.remove();
});

test('第三方清单里与仓库声明重合的条目,许可口径一致', ()=>{
	const pairs = [['Swiss Ephemeris', 'AGPL-3.0', /Swiss Ephemeris[\s\S]*?License: GNU Affero General Public License, version 3/],
		['flatlib', 'MIT', /## flatlib[\s\S]*?License: MIT License/],
		['d3-celestial', 'BSD-3-Clause', /## d3-celestial[\s\S]*?License: BSD 3-Clause License/],
		['Stellarium', 'GPL-2.0-or-later', /## 天文馆 sky data and pictures \(Stellarium[\s\S]*?GPL-2\.0-or-later/],
		['银河全景图', '署名使用', /Milky Way panorama: Axel Mellinger[^\n]*used with attribution/],
		['星座图画', 'Free Art License 1.3', /Constellation figures: Johan Meuris, Free Art License 1\.3/],
		['GeoNames', 'CC BY 4.0', /## GeoNames[\s\S]*?Creative Commons Attribution 4\.0/]];
	for(const [needle, lic, re] of pairs){
		const row = THIRD_PARTY.find((t)=>t.name.includes(needle));
		expect(row && row.license).toBe(lic);
		expect(re.test(NOTICES)).toBe(true);
	}
	// 每张行星表面图的作者都在声明里写着
	const maps = THIRD_PARTY.find((t)=>t.key === 'Surface maps').holder.replace(/ 等$/, '').split('、');
	maps.forEach((who)=>expect(NOTICES).toContain(who));
	expect(THIRD_PARTY.some((t)=>/babylon/i.test(t.name))).toBe(false);      // 已经不用了
});

test('没有离线缓存接管时,内容版本为 null', async ()=>{
	await expect(askContentVersion({})).resolves.toBe(null);
	await expect(askContentVersion(null)).resolves.toBe(null);
});
