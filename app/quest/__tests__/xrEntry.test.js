// 「进入天球」入口:三个模块可选、当前的标为选中;没准备好时「进入天球」不可点并说明在等什么;Esc / 「先在平面里看看」收起。
import React from 'react';
import ReactDOM from 'react-dom';
import { act } from 'react-dom/test-utils';
import XrEntry from '../XrEntry';
import { setLang } from '../questI18n';

// 本文件查的是入口的行为,文案按中文写:界面语言定为中文
beforeAll(()=>{ setLang('zh'); });

let host;
beforeEach(()=>{ host = document.createElement('div'); document.body.appendChild(host); });
afterEach(()=>{ act(()=>{ ReactDOM.unmountComponentAtNode(host); }); host.remove(); });
const mount = (props)=>act(()=>{ ReactDOM.render(<XrEntry module="chart3d" status="" {...props} />, host); });
const btn = (text)=>Array.from(host.querySelectorAll('button')).find((b)=>b.textContent.includes(text));
const click = (el)=>act(()=>{ el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });

test('入口:选模块、准备中禁用并显示状态、进入与收起;焦点落在选中的模块上', ()=>{
	const onPick = jest.fn();
	const onEnter = jest.fn();
	const onDismiss = jest.fn();
	mount({ onPick, onEnter, onDismiss, ready: false, status: '正在排盘…' });
	const radios = host.querySelectorAll('[role=radio]');
	expect(document.activeElement).toBe(Array.from(radios).find((r)=>r.getAttribute('aria-checked') === 'true'));
	expect(radios).toHaveLength(3);
	expect(Array.from(radios).filter((r)=>r.getAttribute('aria-checked') === 'true')).toHaveLength(1);
	click(btn('天文馆'));
	expect(onPick).toHaveBeenCalledWith('planetarium');
	expect(btn('进入天球').disabled).toBe(true);
	expect(host.textContent).toContain('正在排盘…');
	mount({ onPick, onEnter, onDismiss, ready: true, status: '' });
	expect(btn('进入天球').disabled).toBe(false);
	click(btn('进入天球'));
	expect(onEnter).toHaveBeenCalledTimes(1);
	act(()=>{ window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
	click(btn('先在平面里看看'));
	expect(onDismiss).toHaveBeenCalledTimes(2);
});

test('Tab 只在入口里转圈', ()=>{
	mount({ onPick: ()=>{}, onEnter: ()=>{}, onDismiss: ()=>{}, ready: true });
	// 单选组只有选中的那张卡是一个 Tab 停靠点(其余用方向键到达)
	const buttons = Array.from(host.querySelectorAll('button:not([disabled]):not([tabindex="-1"])'));
	expect(buttons[0].getAttribute('data-module')).toBe('chart3d');
	const last = buttons[buttons.length - 1];
	act(()=>{ last.focus(); });
	act(()=>{ window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', cancelable: true })); });
	expect(document.activeElement).toBe(buttons[0]);
	act(()=>{ window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, cancelable: true })); });
	expect(document.activeElement).toBe(last);
});

test('方向键在三个模块之间换选(焦点跟着走,首尾相接)', ()=>{
	let module = 'chart3d';
	const onPick = jest.fn((k)=>{ module = k; });
	const render = ()=>mount({ module, onPick, onEnter: ()=>{}, onDismiss: ()=>{}, ready: true });
	render();
	const group = host.querySelector('[role=radiogroup]');
	const key = (k)=>act(()=>{ group.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); });
	key('ArrowRight');
	render();
	expect(onPick).toHaveBeenLastCalledWith('pdsphere');
	expect(document.activeElement.getAttribute('data-module')).toBe('pdsphere');
	key('ArrowDown');   // 末尾再往后:回到第一个
	render();
	expect(onPick).toHaveBeenLastCalledWith('planetarium');
	key('ArrowLeft');
	expect(onPick).toHaveBeenLastCalledWith('pdsphere');
});

test('关掉入口:焦点还给打开前的那个控件', ()=>{
	const opener = document.createElement('button');
	document.body.appendChild(opener);
	opener.focus();
	mount({ onPick: ()=>{}, onEnter: ()=>{}, onDismiss: ()=>{}, ready: true });
	expect(document.activeElement).not.toBe(opener);
	act(()=>{ ReactDOM.unmountComponentAtNode(host); });
	expect(document.activeElement).toBe(opener);
	opener.remove();
});
