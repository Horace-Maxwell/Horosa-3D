// 「简洁」画法的指向与查看(paneInspect):星体、只有一块名牌的四轴、两种语言的名字、点中只突出它的相位线、摘到手上那件怎么拼、站在球心藏什么。
import { chart3dInspect, chart3dInsideHide } from '../xr/paneInspect';
import { interactionMethods } from '../../components/astro3d/astro3dMain/interaction';
import { sph } from '../../components/astro3d/sphMath';
import { setLang } from '../questI18n';

const at = (p)=>({ x: p.x, y: p.y, z: p.z, elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, p.x, p.y, p.z, 1] });
const node = (p, more = {})=>({ visible: true, position: { x: p.x, y: p.y, z: p.z }, matrixWorld: at(p), parent: null, ...more });
const SUN = { id: 'Sun', sign: 'Capricorn', signlon: 0.9, lon: 270.9, lat: 0, ra: 271, decl: -23.4 }, ASC = { id: 'Asc', sign: 'Scorpio', signlon: 8, lon: 218 };
function chart(){
	const sun = node(sph(270.9, 0, 100), { planet: SUN }), badge = node(sph(270.9, 4, 100), { isSprite: true, planet: SUN }), asc = node(sph(218, 0, 112), { isSprite: true }), rod = node({ x: 0, y: 0, z: 0 });
	return {
		...interactionMethods, sun, asc, rod, chartMode: 'geo', chartObj: { chart: { objects: [SUN, ASC] } }, focusId: null, applyFocus: jest.fn(), getPlanetsAry: ()=>[badge, sun],
		planetMap: new Map([['Sun', sun]]), axesGroup: { visible: true, children: [rod, asc] }, earthGroup: node({ x: 0, y: 0, z: 0 }), planetEarthMap: new Map([['Sun', node({ x: 1, y: 0, z: 0 })]]),
	};
}
const ray = (p)=>({ origin: { x: 0, y: 0, z: 0 }, direction: p });
// 这张假盘只有两颗星、没有右栏要的那几样:落宫、古典那几行取不到,照写别的(真盘见 bodyCard.test.js)
beforeEach(()=>{ jest.spyOn(console, 'error').mockImplementation(()=>{}); });
afterEach(()=>{ setLang('en'); console.error.mockRestore(); });

test('指着星体认出星体,指着四轴的名牌认出四轴;空处什么都没有', ()=>{
	const a = chart(), ad = chart3dInspect(a);
	expect(ad.pick(ray(sph(271, 0, 1)))).toEqual({ key: 'p:Sun', id: 'Sun' });
	expect(ad.pick(ray(sph(218.5, 0, 1)))).toEqual({ key: 'p:Asc', id: 'Asc' });
	expect(ad.pick(ray(sph(90, 0, 1)))).toBe(null);
	const p = ad.position({ key: 'p:Sun', id: 'Sun' });
	expect(p.x).toBeCloseTo(a.sun.position.x, 9);      // 名牌与本体都在:取本体
	a.axesGroup.visible = false; expect(ad.pick(ray(sph(218.5, 0, 1)))).toBe(null);
});
test('两种语言:中文用桌面版的叫法,英文不夹汉字;详情行一行不少', ()=>{
	const ad = chart3dInspect(chart()), t = { key: 'p:Sun', id: 'Sun' };
	setLang('zh'); const zh = ad.detail(t);
	expect(zh.title).toMatch(/[\u3400-\u9fff]/); expect(ad.label(t).title).toBe(zh.title);
	setLang('en'); const en = ad.detail(t);
	expect(en.title).toBe('Sun'); expect(JSON.stringify(en)).not.toMatch(/[\u3400-\u9fff]/);
	expect(en.rows.length).toBe(zh.rows.length);
	expect(JSON.stringify(ad.detail({ key: 'p:Asc', id: 'Asc' }))).not.toMatch(/[\u3400-\u9fff]/);
});
test('点中只突出它的相位线,关掉全部回来;换了中心没有这回事', ()=>{
	const a = chart(), ad = chart3dInspect(a);
	ad.select({ key: 'p:Sun', id: 'Sun' }); expect(a.focusId).toBe('Sun');
	ad.select({ key: 'p:Sun', id: 'Sun' }); expect(a.applyFocus).toHaveBeenCalledTimes(1);
	ad.select({ key: 'p:Asc', id: 'Asc' }); expect(a.focusId).toBe(null);
	ad.select({ key: 'p:Sun', id: 'Sun' }); ad.select(null); expect(a.focusId).toBe(null);
	a.chartMode = 'helio'; a.applyFocus.mockClear(); ad.select({ key: 'p:Sun', id: 'Sun' }); expect(a.applyFocus).not.toHaveBeenCalled();
});
test('摘到手上:小球加名牌另拼一件,不把整组(连名牌的画布)照抄', ()=>{
	class Group{ constructor(){ this.children = []; } add(o){ this.children.push(o); } }
	const piece = (more)=>({ position: { set(x, y, z){ Object.assign(this, { x, y, z }); } }, scale: { y: 10, setScalar(k){ this.k = k; } }, ...more });
	const badge = piece({ clone: jest.fn(()=>piece({ name: 'badge' })) }), orb = piece({ isMesh: true, geometry: { parameters: { radius: 2 } }, clone: jest.fn(()=>piece({ name: 'orb' })) });
	const a = chart(), g = Object.assign(new Group(), { planet: SUN, visible: true, userData: { tag: { badge } }, children: [orb], clone: jest.fn() });
	a.getPlanetsAry = ()=>[g];
	const f = chart3dInspect(a).figure({ key: 'p:Sun' });
	expect(f).toBeInstanceOf(Group); expect(f.children.map((x)=>x.name).sort()).toEqual(['badge', 'orb']);
	expect(f.children.find((x)=>x.name === 'orb').scale.k).toBeCloseTo(1.5, 9);
	expect(g.clone).not.toHaveBeenCalled();
});
test('站在球心:球心的地球、贴着它的一圈小星、穿过球心的轴都藏起,名牌留着', ()=>{
	const a = chart(), list = chart3dInsideHide(a);
	expect(list).toContain(a.earthGroup); expect(list).toContain(a.rod); expect(list).toContain(a.planetEarthMap.get('Sun'));
	expect(list).not.toContain(a.asc);
	expect(chart3dInsideHide(null)).toEqual([]);
});
