// 选地点(顶替桌面版带在线地图的「经纬度查找」):离线查城市、手写经纬度与时区;交回的内容与桌面版那份同一口径。
import React from 'react';
import ReactDOM from 'react-dom';
import { act } from 'react-dom/test-utils';
import { ConfigProvider } from 'antd';
import { setLang } from '../questI18n';
import GeoCoordModal from '../stubs/geoCoordModal';

jest.mock('../../utils/backendIdentity', ()=>jest.requireActual('../stubs/backendIdentity'));      // 与头显版的构建一致

let host, got;
beforeEach(()=>{ setLang('zh'); got = []; host = document.createElement('div'); host.className = 'quest-app'; document.body.appendChild(host); });
afterEach(()=>{ act(()=>{ ReactDOM.unmountComponentAtNode(host); }); host.remove(); setLang('en'); });
const wait = (ms)=>act(async ()=>{ await new Promise((r)=>setTimeout(r, ms)); });
// 等到出现为止(机器忙时查一次要好几秒);一直没有就交给后面的断言报
const until = async (f)=>{ for(let i = 0; i < 100 && !f(); i += 1){ await wait(60); } return f(); };      // eslint-disable-line no-await-in-loop
const open = (props = {})=>{
	act(()=>{ ReactDOM.render(<ConfigProvider autoInsertSpaceInButton={false}><GeoCoordModal lat={39.9042} lng={116.4074} onOk={(r)=>got.push(r)} {...props}><button type="button" className="opener">北京</button></GeoCoordModal></ConfigProvider>, host); });
	act(()=>{ host.querySelector('.opener').click(); });
};
const dialog = ()=>document.querySelector('.quest-sheet[role=dialog]');
const button = (text)=>Array.from(dialog().querySelectorAll('button')).find((b)=>b.textContent.trim() === text);
const field = (label)=>Array.from(dialog().querySelectorAll('label.quest-field')).find((x)=>x.textContent.includes(label)).querySelector('input');
const type = (el, v)=>act(()=>{ Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); });
const press = (text)=>act(()=>{ button(text).click(); });

test('打开时填着现在的坐标,焦点在「关闭」;关掉焦点回到原来的按钮;Esc 也能关', ()=>{
	open();
	expect(dialog().closest('.quest-app') === host).toBe(true);
	expect([field('纬度').value, field('经度').value]).toEqual(['39.9042', '116.4074']);
	expect(document.activeElement.textContent).toBe('关闭');
	press('关闭');
	expect(!!dialog()).toBe(false);
	expect(document.activeElement.className).toBe('opener');
	act(()=>{ host.querySelector('.opener').click(); });
	act(()=>{ window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
	expect(!!dialog()).toBe(false);
	expect(got).toEqual([]);
});

test('手写坐标:越界不收、说明原因;写对了交回真坐标,没写时区就不带时区;时区可以手写', ()=>{
	open();
	type(field('纬度'), '95');
	press('用这里');
	expect(got).toEqual([]);
	expect(dialog().querySelector('[role=alert]').textContent).toMatch(/-90 到 90/);
	type(field('纬度'), '-33.87');
	type(field('经度'), '151.21');
	press('用这里');
	expect(got).toEqual([{ lat: -33.87, lng: 151.21, gpsLat: -33.87, gpsLng: 151.21, name: '' }]);
	expect(!!dialog()).toBe(false);
	open();
	press('手动填写');
	type(dialog().querySelector('input[aria-label=时区]'), '9');
	press('用这里');
	expect(got).toHaveLength(1);
	type(dialog().querySelector('input[aria-label=时区]'), '+09:00');
	press('用这里');
	expect(got[1].zone).toBe('+09:00');
});

test('离线查城市:选中就填好坐标与地名(按界面语言),再改坐标地名作废;查不到说一声', async ()=>{
	global.fetch = jest.fn();
	open();
	const search = ()=>dialog().querySelector('input[type=search]');
	type(search(), '上海');
	const row = await until(()=>Array.from(dialog().querySelectorAll('.quest-place-option')).find((b)=>b.querySelector('.quest-place-option-name').textContent === '上海'));
	expect(!!row).toBe(true);
	act(()=>{ row.click(); });
	expect(dialog().querySelector('.quest-place-name').textContent).toBe('上海');
	press('用这里');
	expect(got[0].name).toBe('上海');
	expect(got[0].gpsLat).toBeCloseTo(31.2, 0);
	setLang('en');
	open();
	type(search(), 'Shanghai');
	const hit = await until(()=>Array.from(dialog().querySelectorAll('.quest-place-option')).find((b)=>/^Shanghai/.test(b.textContent)));
	act(()=>{ hit.click(); });
	press('Use this place');
	expect(got[1].name).toBe('Shanghai');
	open();
	type(search(), 'zzqqxxyy');
	await until(()=>/No match/.test((dialog().querySelector('.quest-place-empty') || {}).textContent));
	expect(dialog().querySelector('.quest-place-empty').textContent).toMatch(/No match/);
	expect(global.fetch.mock.calls.map((c)=>`${c[0]}`)).toEqual([]);
});
