// 补的亮星名:星官在天文馆自带的星官数据里、颗数够;天文馆已有的不动(天文馆名牌上的名字见 skyInspect.test.js)
import CHINESE_ASTERISMS from '../../data/chineseAsterisms.json';
import { MORE_STAR_NAMES, STAR_PROPER_NAMES } from '../starNames';
import { setLang, trTerm } from '../questI18n';
import { ensureSceneTerms, sceneEnglish } from '../questCanvasLang';

afterEach(()=>setLang('zh'));

test('两种名字都有、不重;已有的二十八颗不动', ()=>{
	const all = Object.values(MORE_STAR_NAMES);
	expect(all.length).toBeGreaterThan(90);
	expect(new Set(all.map((x)=>x[0])).size).toBe(all.length);
	expect(new Set(all.map((x)=>x[1])).size).toBe(all.length);
	all.forEach(([zh, en])=>{ expect(zh).toMatch(/^[㐀-鿿]+$/); expect(en).not.toMatch(/[㐀-鿿]/); });
	expect(STAR_PROPER_NAMES['5340']).toEqual({ zh: '大角', proper: 'Arcturus' });
	expect(STAR_PROPER_NAMES['5459']).toEqual({ zh: '南门二', proper: 'Rigil Kentaurus' });
});

test('带数字的名字:星官在自带的星官数据里都有,颗数够', ()=>{
	const NUM = '一二三四五六七八九十';
	const of = (s)=>(s.length === 1 ? NUM.indexOf(s) + 1 : (s[0] === '十' ? 10 + NUM.indexOf(s[1]) + 1 : 99));
	const size = (name)=>CHINESE_ASTERISMS.asterisms.filter((a)=>a.name.replace(/\(.*$/, '') === name).reduce((m, a)=>Math.max(m, a.stars.length), 0);
	const bad = [];
	Object.values(MORE_STAR_NAMES).forEach(([zh])=>{
		const m = zh.match(/^(.+?)(增?)([一二三四五六七八九十]+)$/);
		if(!m || m[2]){ return; }                      // 增星是后补的,不在星官数据里
		if(of(m[3]) > size(m[1])){ bad.push(`${zh}:${size(m[1])}`); }
	});
	expect(bad).toEqual([]);
});

test('英文界面画在天上的星名:单个字的只在整串就是它时换,不混进别的词', ()=>{
	setLang('en');
	ensureSceneTerms();
	expect(sceneEnglish('候')).toBe('Rasalhague');
	expect(sceneEnglish('南门二')).toBe('Rigil Kentaurus');
	expect(trTerm('宋', true)).not.toBe('Sabik');
});
