// 今晚看什么:天黑前打开就排到天黑以后;在地平线下、太低的不列;月亮亮时星团让位;按方位一圈排开;极昼没有单子。
import { DEEP_SKY, MOST, darkFrom, deepFact, deepName, planTonight } from '../xr/tonight';
import { HINT_W, hintLines, textWidth } from '../xr/xrPanel';
import { setLang } from '../questI18n';

const JD = 2461396.5;
// 太阳:一天一圈,JD 时在正午;别的东西停在给定的高度、方位
const world = (spots, sunTop = 40)=>(id, jd)=>(id === 'body:Sun' ? { alt: sunTop * Math.cos((jd - JD) * 2 * Math.PI) - 8, az: 0 } : (spots[id] ? { alt: spots[id][0], az: spots[id][1] } : { alt: -30, az: 0 }));
const base = { jd: JD, planets: [{ id: 'Venus', mag: -4 }, { id: 'Jupiter', mag: -2.4 }, { id: 'Mercury', mag: 0 }], stars: [{ id: 'bsc5-2491', mag: -1.46 }, { id: 'bsc5-7001', mag: 0.03 }], moon: { lit: 0.1 } };

test('天黑:正午打开找得到今晚;夜里打开就是此刻;整天不黑给 null', ()=>{
	const alt = (jd)=>world({})('body:Sun', jd).alt;
	const t = darkFrom(JD, alt);
	expect(t).toBeGreaterThan(JD + 0.2);
	expect(t).toBeLessThan(JD + 0.35);
	expect(alt(t)).toBeLessThan(-12);
	expect(darkFrom(JD + 0.5, alt)).toBe(JD + 0.5);
	expect(darkFrom(JD, ()=>20)).toBeNull();
	expect(planTonight({ ...base, where: ()=>({ alt: 20, az: 0 }) })).toEqual({ jd: null, list: [] });
});

test('挑:落下的、太低的不列;最值得看的在头一个,其余往右转一圈排', ()=>{
	const where = world({ 'body:Venus': [20, 250], 'body:Jupiter': [50, 100], 'body:Mercury': [4, 240], 'deep:m45': [60, 180], 'star:bsc5-2491': [30, 150], 'star:bsc5-7001': [10, 300] });
	const { list } = planTonight({ ...base, where });
	expect(list.map((x)=>x.id)).toEqual(['body:Venus', 'body:Jupiter', 'star:bsc5-2491', 'deep:m45']);
});

test('月亮亮的夜里星团星云靠后;最多八样', ()=>{
	const spots = { 'body:Moon': [40, 90] };
	DEEP_SKY.forEach((o, i)=>{ spots[`deep:${o.id}`] = [40, i * 40]; });
	['a', 'b', 'c', 'd', 'e'].forEach((k, i)=>{ spots[`star:${k}`] = [50, i * 30]; });
	const stars = ['a', 'b', 'c', 'd', 'e'].map((id)=>({ id, mag: 0 }));
	const deep = (lit)=>planTonight({ ...base, planets: [], stars, moon: { lit }, where: world(spots) }).list.filter((x)=>/^deep/.test(x.id)).length;
	expect(deep(0.1)).toBeGreaterThan(deep(0.95));
	expect(planTonight({ ...base, planets: [], stars, moon: { lit: 0.95 }, where: world(spots) }).list.length).toBe(MOST);
});

test('带着看时说的那句话:中英文都在两行里放得下,不在标点前折', ()=>{
	['zh', 'en'].forEach((lang)=>{
		setLang(lang);
		DEEP_SKY.forEach((o)=>{
			const lines = hintLines(lang === 'zh' ? `${deepName(o)}:${deepFact(o)}` : `${deepName(o)}. ${deepFact(o)}`, 38, HINT_W - 80);
			expect(lines.length).toBeLessThanOrEqual(2);
			lines.forEach((l)=>{ expect(textWidth(l, 38)).toBeLessThanOrEqual(HINT_W - 80); expect(l).not.toMatch(/^[,。:;、,.:;]/); });
		});
	});
	setLang('zh');
	expect(hintLines('短句', 38, 1500)).toEqual(['短句']);
});
