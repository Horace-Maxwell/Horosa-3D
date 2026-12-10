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
