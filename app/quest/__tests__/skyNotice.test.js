// 天空自己说的话:头一次快放说一句「星空按住不动」,一趟只说一回
import { createNotices, heldText } from '../xr/skyNotice';
import { setLang } from '../questI18n';

const make = ()=>{ const w = { fast: false, open: false, text: null, said: [] }; w.rig = { sky: { engine: { state: 'ready' }, leaping: ()=>w.fast }, say: (t)=>{ w.text = t; if(t){ w.said.push(t); } }, banner: ()=>w.text, panelOpen: ()=>w.open, deepActive: ()=>false }; w.n = createNotices(w.rig); w.run = (s)=>{ for(let i = 0; i < s * 72; i += 1){ w.n.step(1 / 72); } }; return w; };

test('头一次快放:过一小会儿说一句;面板开着等关了再说;一趟只说一回', ()=>{
	const w = make(); w.run(2); expect(w.said).toEqual([]);
	w.fast = true; w.run(0.4); expect(w.said).toEqual([]); w.open = true; w.run(3); expect(w.said).toEqual([]);
	w.open = false; w.run(0.1); expect(w.said).toEqual([heldText()]);
	w.text = null; w.fast = false; w.run(1); w.fast = true; w.run(3); expect(w.said).toHaveLength(1);
});
test('点一下就停的不说;中英文都有', ()=>{
	const w = make(); w.fast = true; w.run(0.3); w.fast = false; w.run(0.3); w.fast = true; w.run(0.4); expect(w.said).toEqual([]);
	setLang('zh'); expect(heldText()).toMatch(/按住不动/); setLang('en'); expect(heldText()).toMatch(/held still/);
});
