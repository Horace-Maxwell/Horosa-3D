import { createPdPlayer, pdSphereInspect } from '../xr/pdInspect';
import { createInspector } from '../xr/inspector';
import { textWidth } from '../xr/xrPanel';
import { CARD_W, CARD_H } from '../xr/holo';
import { setLang } from '../questI18n';
import { pdBench, fakeCanvas, fakeTime } from './helpers/pdBench';
jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);
	return m.exports;
});
let undo, time;
beforeAll(()=>{ undo = fakeCanvas(); });
afterAll(()=>undo());
beforeEach(()=>{ localStorage.clear(); setLang('zh'); time = fakeTime(); });
afterEach(()=>time.restore());

// 主限法天球的信息卡:没在看这个点的哪一条时,名单开在岁数最近的那一页,卡上一颗键一点就播它;播了以后名单不跳页
test('信息卡开在岁数最近的那一条,一点就播', ()=>{
	const b = pdBench(), player = createPdPlayer(b.inst), a = pdSphereInspect(b.inst, player), ins = createInspector(a);
	['zh', 'en'].forEach((lang)=>{
		setLang(lang);
		player.reset(); time.run(900); player.reset();
		ins.close();
		const pid = Object.keys(b.engine.res.points).map((k)=>[k, b.inst.pointDetail(k).directions.length]).sort((x, y)=>y[1] - x[1])[0][0];
		ins.show({ key: `pd:${pid}`, pid });
		const near = ins.card.list.items.find((x)=>x.near);
		expect(ins.layout.list.items.map((x)=>x.id)).toContain(`card:item:${near.id}`);
		expect(ins.layout.list.page).toBeGreaterThan(0);
		expect(ins.layout.overflow).toBe(false);
		const total = ins.layout.list.pages, go = ins.layout.buttons.find((x)=>x.id === 'card:item:near');
		expect(textWidth(go.label, 34)).toBeLessThan(go.w - 40);
		const uv = { u: (go.x + go.w / 2) / CARD_W, v: 1 - (go.y + go.h / 2) / CARD_H };
		expect(ins.cardClick(uv)).toBe('card:item:near');
		expect(`${b.inst.state.selIdx}`).toBe(near.id);
		expect(ins.layout.list.pages).toBe(total);
		expect(ins.layout.list.items.find((x)=>x.on).id).toBe(`card:item:${near.id}`);
		// 名单与键互不压着
		const bs = ins.layout.buttons; bs.forEach((p, i)=>bs.slice(i + 1).forEach((q)=>{ expect(p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y).toBe(true); }));
	});
});
