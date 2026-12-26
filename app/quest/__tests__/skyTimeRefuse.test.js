// 天文馆的钟面:填了看不了的年代,页面不收 —— 钟面与下一格都还从原来那一刻走,不从没收下的那一刻走
import React from 'react';
import { act } from 'react-dom/test-utils';
import { render, unmountComponentAtNode } from 'react-dom';
import { SkyTimePopover } from '../../components/planetarium/SkyTimePopover';
import DateTime from '../../components/comp/DateTime';

global.React = React;      // 桌面版这个文件靠构建自动带上 React

test('不收的年代不留在钟面里:随后的加减、改年都从原处算', ()=>{
	const box = document.createElement('div');
	document.body.appendChild(box);
	const at = Object.assign(new DateTime(), { ad: 1, year: 2026, month: 12, date: 10, hour: 8, minute: 0, second: 0, zone: '+08:00' }), got = [], onChange = jest.fn((t)=>{ if(t.year < 1200 || t.year > 2999){ return false; } got.push(t.format('YYYY-MM-DD')); return true; });
	act(()=>{ render(<SkyTimePopover time={at} onChange={onChange} onNow={()=>{}} />, box); });
	const year = box.querySelector('input[data-cell="year"]'), up = (unit)=>act(()=>{ box.querySelector(`input[data-cell="${unit}"]`).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })); });
	const write = (v)=>{
		act(()=>{ Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(year, v); year.dispatchEvent(new Event('input', { bubbles: true })); });
		act(()=>{ year.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
	};
	write('3500');
	expect(onChange).toHaveBeenCalledTimes(1);
	expect(got).toEqual([]);
	up('month');
	expect(got).toEqual(['2027-01-10']);
	write('2998');
	expect(got[1]).toBe('2998-01-10');
	act(()=>{ unmountComponentAtNode(box); });
	box.remove();
});
