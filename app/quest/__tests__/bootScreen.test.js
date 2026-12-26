// 启动屏:引擎没起来时,原因按现在的界面语言写,换了语言跟着换;引擎自己报的原因照原样。
import React from 'react';
import ReactDOM from 'react-dom';
import { act } from 'react-dom/test-utils';
import BootScreen from '../BootScreen';
import { createEngineClient } from '../engine/engineClient';
import { setLang } from '../questI18n';

const HAN = /[㐀-鿿]/;
class Broken{ constructor(){ Broken.last = this; } postMessage(){} terminate(){} }
const client = (o)=>createEngineClient({ Worker: Broken, retryMs: [], baseUrl: './engine/', location: 'https://x.test/', early: null, ...o });
let host, show;
beforeEach(()=>{ setLang('en'); host = document.createElement('div'); document.body.appendChild(host); show = (engine)=>act(()=>{ ReactDOM.render(<BootScreen engine={engine} onRetry={()=>{}} />, host); }); });
afterEach(()=>{ act(()=>{ ReactDOM.unmountComponentAtNode(host); }); host.remove(); setLang('en'); });
const fail = (c, ev)=>{ c.subscribe(show); c.start(); act(()=>{ Broken.last.onerror(ev); }); };

test('线程没起来、又没说原因:英文界面里没有中文;换成中文当场跟着换', async ()=>{
	const c = client();
	fail(c, {});
	expect(host.textContent).toContain('The engine files couldn’t be loaded'); expect(HAN.test(host.textContent)).toBe(false);
	await expect(c.call('/x', {})).rejects.toMatchObject({ code: 'engine.failed', message: 'The engine files couldn’t be loaded' });
	act(()=>{ setLang('zh'); });
	expect(host.textContent).toContain('引擎的文件没能载入'); expect(c.getState().error).toBe('引擎的文件没能载入');
});
test('别的几种没起来:同样两种语言都有;标题已经说了的不再重复一遍', ()=>{
	const none = client({ Worker: null });
	none.subscribe(show); act(()=>{ none.start(); });
	expect(host.textContent).toContain('This browser can’t run the calculation engine'); expect(HAN.test(host.textContent)).toBe(false);
	const c = client();
	c.subscribe(show); c.start(); act(()=>{ Broken.last.onmessage({ data: { type: 'fatal' } }); });
	expect(host.textContent.split('The calculation engine didn’t start')).toHaveLength(2); expect(HAN.test(host.textContent)).toBe(false);
	const known = client();
	fail(known, { message: 'SyntaxError: x' }); expect(host.textContent).toContain('SyntaxError: x');
});
test('用着用着算坏了一件:没说原因的也按界面语言说', async ()=>{
	const c = client(); c.start();
	Broken.last.onmessage({ data: { type: 'ready' } });
	const p = c.call('/a', {}), q = c.call('/b', {});
	Broken.last.onmessage({ data: { type: 'result', id: 1, ok: false } }); await expect(p).rejects.toMatchObject({ code: 'engine.call_failed', message: 'The calculation failed' });
	Broken.last.onmessage({ data: { type: 'result', id: 2, ok: true, text: '{' } }); await expect(q).rejects.toMatchObject({ code: 'engine.bad_json', message: 'The result couldn’t be read' });
});
