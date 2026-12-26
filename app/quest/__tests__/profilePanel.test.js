// 命盘面板:打开的那一刻才重置草稿、焦点放到「关闭」;开着时外面的命盘变了,没动过就跟着换,动过就不碰。
import React from 'react';
import ReactDOM from 'react-dom';
import { act } from 'react-dom/test-utils';
import { ConfigProvider } from 'antd';
import ProfilePanel from '../ProfilePanel';
import { setLang } from '../questI18n';

// 本文件查的是面板的行为,文案按中文写:界面语言定为中文
beforeAll(()=>{ setLang('zh'); });

const P1 = { id: 'now', name: '此刻', date: '2026-12-08', time: '22:00:00', zone: '+08:00', zoneAuto: true, place: { name: '北京', lat: 39.9042, lon: 116.4074 } };
const P2 = { ...P1, name: '此刻', time: '22:00:05', zone: '-05:00', place: { name: '纽约', lat: 40.7128, lon: -74.006 } };

let host;
const mount = (props)=>act(()=>{ ReactDOM.render(<ConfigProvider autoInsertSpaceInButton={false}><ProfilePanel profiles={[]} onApply={()=>{}} onDelete={()=>{}} onClose={()=>{}} {...props} /></ConfigProvider>, host); });
const nameInput = ()=>host.querySelector('input[type=text]');
const timeInput = ()=>host.querySelector('input[type=time]');
const setValue = (el, v)=>act(()=>{
	const proto = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
	proto.set.call(el, v);
	el.dispatchEvent(new Event('input', { bubbles: true }));
});

beforeEach(()=>{ host = document.createElement('div'); document.body.appendChild(host); });
afterEach(()=>{ act(()=>{ ReactDOM.unmountComponentAtNode(host); }); host.remove(); });

test('开着时命盘变了、用户没动过:草稿跟着换,焦点不被拽走', ()=>{
	mount({ open: true, profile: P1 });
	expect(document.activeElement.textContent).toBe('关闭');
	expect(timeInput().value).toBe('22:00:00');
	act(()=>{ nameInput().focus(); });
	expect(document.activeElement).toBe(nameInput());
	mount({ open: true, profile: P2 });
	expect(timeInput().value).toBe('22:00:05');
	expect(document.activeElement).toBe(nameInput());
});

test('开着时命盘变了、用户已在填:草稿不动;关了再开才重置', ()=>{
	mount({ open: true, profile: P1 });
	setValue(nameInput(), '客户甲');
	mount({ open: true, profile: P2 });
	expect(nameInput().value).toBe('客户甲');
	expect(timeInput().value).toBe('22:00:00');
	mount({ open: false, profile: P2 });
	mount({ open: true, profile: P2 });
	expect(nameInput().value).toBe('此刻');
	expect(timeInput().value).toBe('22:00:05');
});

test('查地点:候选按界面语言写(名字、在哪一带),选中后存进命盘的只有地点本身', async ()=>{
	setLang('en');
	const onApply = jest.fn(), wait = (ms)=>act(async ()=>{ await new Promise((r)=>setTimeout(r, ms)); });
	mount({ open: true, profile: { ...P1, id: 'a', name: 'Ann' }, onApply });
	setValue(host.querySelector('input[type=search]'), 'shaoxing');
	const options = ()=>Array.from(host.querySelectorAll('.quest-place-option'));
	for(let i = 0; i < 100 && !options().length; i += 1){ await wait(60); }
	expect(options()[0].textContent).toMatch(/^ShaoxingZhejiang, China · 绍兴市\+/);
	act(()=>{ options()[0].click(); });
	expect(host.querySelector('.quest-place-name').textContent).toBe('Shaoxing');
	act(()=>{ Array.from(host.querySelectorAll('button')).find((b)=>/Cast/.test(b.textContent)).click(); });
	expect(Object.keys(onApply.mock.calls[0][0].place).sort()).toEqual(['en', 'gpsLat', 'gpsLon', 'lat', 'lon', 'name', 'region']);
	setLang('zh');
}, 20000);

describe('存着的盘', ()=>{
	const BEIJING = { name: '北京', en: 'Beijing', region: '中国', lat: '39n54', lon: '116e24', gpsLat: 39.9042, gpsLon: 116.4074 };
	const ANN = { id: 'a', name: '小安', date: '2001-02-03', time: '04:05:00', zone: '+08:00', zoneAuto: true, place: BEIJING }, AUTO = { ...ANN, id: 'b', name: '2001-02-03 北京' };
	const button = (text)=>Array.from(host.querySelectorAll('.quest-sheet-actions button')).find((b)=>b.textContent.trim() === text);
	const keys = ()=>Array.from(host.querySelectorAll('.quest-sheet-actions button')).map((b)=>b.textContent.trim());
	const dateInput = ()=>host.querySelector('input[type=date]');
	beforeEach(()=>{ setLang('zh'); });
	afterAll(()=>{ setLang('zh'); });

	test('和存着的对不上(在这里改的,或正看着的挪过时刻):不给「排盘」,由人选另存还是覆盖;对得上时照旧', ()=>{
		const onApply = jest.fn();
		mount({ open: true, profile: ANN, profiles: [ANN], onApply });
		expect(keys()).toEqual(['排盘', '另存为新命盘']);
		setValue(dateInput(), '1998-02-03');
		expect(keys()).toEqual(['另存为新命盘', '覆盖原来的']);
		act(()=>{ button('另存为新命盘').click(); });
		expect(onApply.mock.calls[0][0]).toEqual(expect.objectContaining({ name: '小安', date: '1998-02-03' })); expect(onApply.mock.calls[0][0].id).not.toBe('a');
		act(()=>{ button('覆盖原来的').click(); });
		expect(onApply.mock.calls[1][0]).toEqual(expect.objectContaining({ id: 'a', date: '1998-02-03' }));
		mount({ open: false, profile: ANN, profiles: [ANN] });
		mount({ open: true, profile: { ...ANN, date: '1998-02-03' }, profiles: [ANN] });      // 没在这里改,是在「时间」页挪走的
		expect(keys()).toEqual(['另存为新命盘', '覆盖原来的']);
		mount({ open: false, profile: ANN, profiles: [ANN] });
		mount({ open: true, profile: { ...ANN, id: 'z', date: '1998-02-03' }, profiles: [ANN] });      // 没存过的:谁也覆盖不着
		expect(keys()).toEqual(['排盘', '另存为新命盘']);
	});
	test('自动起的名字跟着日期与语言走;没起名字就用日期和地点;单子里也按现在的语言写', ()=>{
		const onApply = jest.fn();
		mount({ open: true, profile: AUTO, profiles: [AUTO, ANN], onApply });
		setValue(dateInput(), '1998-02-03'); expect(nameInput().value).toBe('1998-02-03 北京');
		setValue(nameInput(), '妈妈'); setValue(dateInput(), '1997-02-03'); expect(nameInput().value).toBe('妈妈');
		mount({ open: false, profile: AUTO, profiles: [AUTO, ANN] }); setLang('en');
		mount({ open: true, profile: AUTO, profiles: [AUTO, ANN], onApply });
		expect(nameInput().value).toBe('2001-02-03 Beijing');
		expect(Array.from(host.querySelectorAll('.quest-profile-name')).map((x)=>x.textContent)).toEqual(['2001-02-03 Beijing', '小安']);
		expect(host.querySelector('button[aria-label^="Delete"]').getAttribute('aria-label')).toBe('Delete 2001-02-03 Beijing');
		mount({ open: false, profile: AUTO }); setLang('zh');
		mount({ open: true, profile: { ...ANN, id: 'now', name: '此刻' }, onApply });
		setValue(dateInput(), '1990-06-15'); act(()=>{ button('排盘').click(); });
		expect(onApply.mock.calls[0][0]).toEqual(expect.objectContaining({ name: '1990-06-15 北京', date: '1990-06-15' })); expect(onApply.mock.calls[0][0].id).not.toBe('now');
	});
	test('南半球星座跟着这一盘走;换到北半球就去掉;和存着的读法不同也算改过', async ()=>{
		const wait = (ms)=>act(async ()=>{ await new Promise((r)=>setTimeout(r, ms)); }), onApply = jest.fn();
		const SUE = { ...ANN, id: 's', name: '小苏', zone: '+11:00', southchart: 1, place: { name: '悉尼', en: 'Sydney', region: '澳大利亚', lat: '33s52', lon: '151e12', gpsLat: -33.8688, gpsLon: 151.2093 } }, plain = { ...SUE };
		delete plain.southchart;
		mount({ open: true, profile: SUE, profiles: [plain], onApply });
		expect(keys()).toEqual(['另存为新命盘', '覆盖原来的']);
		act(()=>{ button('覆盖原来的').click(); }); expect(onApply.mock.calls[0][0].southchart).toBe(1);
		setValue(host.querySelector('input[type=search]'), 'beijing');
		const options = ()=>Array.from(host.querySelectorAll('.quest-place-option'));
		for(let i = 0; i < 100 && !options().length; i += 1){ await wait(60); }
		act(()=>{ options()[0].click(); }); act(()=>{ button('覆盖原来的').click(); });
		expect(onApply.mock.calls[1][0].place.name).toBe('北京'); expect(onApply.mock.calls[1][0]).not.toHaveProperty('southchart');
	}, 20000);
	test('点了「换成此刻」又接着改:等查出城市来,改过的不被冲掉', async ()=>{
		const wait = (ms)=>act(async ()=>{ await new Promise((r)=>setTimeout(r, ms)); }), use = ()=>act(()=>{ Array.from(host.querySelectorAll('button')).find((b)=>b.textContent.trim() === '换成此刻').click(); });
		localStorage.removeItem('horosa.quest.home.v1');
		mount({ open: true, profile: ANN, profiles: [ANN] });
		use(); setValue(dateInput(), '1998-02-03'); await wait(1500);
		expect(dateInput().value).toBe('1998-02-03');
		use(); await wait(1500);
		expect(dateInput().value).not.toBe('1998-02-03'); expect(nameInput().value).toBe('小安');
	}, 20000);
});
