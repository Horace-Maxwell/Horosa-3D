// 离线查城市(头显里只有 A–Z 键盘,平面上中英文都能敲):拼音、英文、汉字都查得到;同一座城只出一条、两种语言的名字都带着;
// 写得出在哪一带;分段查,中间让出来,换了词就不查了。
import { searchPlaces, warmPlaces, areaOf, placeRecord } from '../questProfile';
import { setLang } from '../questI18n';
import BIG from '../../data/citiesFull.json';

const HAN = /[㐀-鿿]/;
const find = (q, o = {})=>searchPlaces(q, { date: '1990-06-15', limit: 10, ...o });
beforeAll(()=>warmPlaces());
beforeEach(()=>{ setLang('zh'); });
afterAll(()=>{ setLang('en'); });

test.each(['zh', 'en'])('%s 界面:常用的写法头一个就是它,两种语言的名字与地区都有', async (lang)=>{
	setLang(lang);
	const want = [['shanghai', '上海', 'Shanghai', '中国', 'China'], ['beijing', '北京', 'Beijing', '中国', 'China'], ['new york', '纽约', 'New York', '美国', 'United States'], ['newyork', '纽约', 'New York', '美国', 'United States'], ['new y', '纽约', 'New York', '美国', 'United States'],
		['london', '伦敦', 'London', '英国', 'United Kingdom'], ['tokyo', '东京', 'Tokyo', '日本', 'Japan'], ['taipei', '台北', 'Taipei', '中国·台湾', 'Taiwan'], ['hong kong', '香港', 'Hong Kong', '中国', 'China'], ['sao paulo', '圣保罗', 'Sao Paulo', '巴西', 'Brazil'],
		['shaoxing', '绍兴市', 'Shaoxing', '浙江省', 'Zhejiang, China'], ['luoyang', '洛阳市', 'Luoyang', '河南省', 'Henan, China'], ['guilin', '桂林市', 'Guilin', '广西壮族自治区', 'Guangxi, China'], ['wenzhou', '温州', 'Wenzhou', '中国·浙江', 'Zhejiang, China'],
		['bj', '北京', 'Beijing', '中国', 'China'], ['haidian', '海淀区', 'Haidian District', '北京城区', 'Beijing, China'], ['dubai', '迪拜', 'Dubai', '阿拉伯联合酋长国', 'United Arab Emirates'], ['jakarta', '雅加达', 'Jakarta', '印度尼西亚', 'Indonesia'],
		['pengshui', '彭水苗族土家族自治县', 'Pengshui County', '重庆郊县', 'Chongqing, China'], ['辽宁朝阳', '朝阳市', null, '辽宁省', 'Liaoning, China'], ['上海', '上海', 'Shanghai', '中国', 'China']];
	for(const [q, zh, en, inZh, inEn] of want){
		const [hit] = await find(q);
		expect([q, hit.name, en === null ? null : hit.en, hit.area.zh, hit.area.en]).toEqual([q, zh, en, inZh, inEn]);
	}
});
test('同一座城只出一条;英文界面里每条都有英文写法', async ()=>{
	setLang('en');
	for(const q of ['shaoxing', 'xian', 'chaoyang', 'sh', 's', 'dali', 'aomen']){
		const list = await find(q, { limit: 18 }), seen = [];
		expect(list.length).toBeGreaterThan(0);
		list.forEach((c)=>{
			expect([q, c.name, HAN.test(c.en || c.name)]).toEqual([q, c.name, false]); expect([q, c.region, HAN.test(c.area.en)]).toEqual([q, c.region, false]);
			const key = `${(c.en || c.name).toLowerCase()} ${Math.round(c.gpsLat * 2)} ${Math.round(c.gpsLon * 2)}`;
			expect([q, seen.includes(key), key]).toEqual([q, false, key]); seen.push(key);
		});
	}
});
test('头显里的键盘没有点、撇号、逗号、斜线:名字里带这些的,只敲字母也找得到', async ()=>{
	setLang('en');
	const want = [['st louis', 'St. Louis', 'US'], ['st petersburg', 'Saint Petersburg', 'RU'], ['st catharines', 'St. Catharines', 'CA'], ['ndjamena', 'N\'Djamena', 'TD'], ['arkhangelsk', 'Arkhangel’sk', 'RU'], ['coxs bazar', 'Cox’s Bāzār', 'BD'], ['reggio nellemilia', 'Reggio nell\'Emilia', 'IT'],
		['washington dc', 'Washington D.C.', '美国'], ['hamrun', 'Ħamrun', 'MT'], ['stratford upon avon', 'Stratford-upon-Avon', 'GB'], ['ndja', 'N\'Djamena', 'TD'], ['st catha', 'St. Catharines', 'CA'],
		['xi an', 'Xi\'an', '中国·陕西'], ['xi ning', 'Xining', '中国·青海'], ['peng shui', 'Pengshui County', '重庆郊县'], ['luliang', 'Lüliang', '山西省'], ['lvliang', 'Lüliang', '山西省']];
	const got = [];
	for(const [q] of want){ const [hit] = await find(q, { limit: 18 }); got.push([q, hit && hit.en, hit && hit.region]); }
	expect(got).toEqual(want);
});
test('库里带记号的名字,去掉记号敲全,在单子里都找得到', async ()=>{
	const plain = (s)=>s.normalize('NFD').replace(/[\u0300-\u036f'’‘ʻ`]/g, '').replace(/[øØ]/g, 'o').replace(/ł/g, 'l').replace(/Ł/g, 'L').replace(/ı/g, 'i').replace(/[^A-Za-z]+/g, ' ').trim().toLowerCase();
	const marked = BIG.filter((c)=>/[.,/'’‘]/.test(c.e) && /^[a-z ]+$/.test(plain(c.e)) && !/[0-9ßæœđðĐħəŏŭ]/i.test(c.e)).slice(0, 80), lost = [];
	expect(marked).toHaveLength(80);
	for(const c of marked){ const list = await find(plain(c.e), { limit: 18 }); if(!list.some((h)=>Math.abs(h.gpsLat - c.y) < 0.3 && Math.abs(h.gpsLon - c.x) < 0.3)){ lost.push(c.e); } }
	expect(lost).toEqual([]);
}, 60000);
test('St 与 Saint 是一个词:哪边写的都找得到两边的', async ()=>{
	setLang('en');
	const names = async (q)=>(await find(q, { limit: 18 })).map((c)=>c.en);
	for(const q of ['st louis', 'saint louis', 'saintlouis']){ expect([q, await names(q)]).toEqual([q, expect.arrayContaining(q === 'saintlouis' ? ['St. Louis'] : ['St. Louis', 'Saint-Louis'])]); }
	expect(await names('st denis')).toContain('Saint-Denis'); expect(await names('saint petersburg')).toEqual(expect.arrayContaining(['Saint Petersburg', 'St. Petersburg'])); expect(await names('st petersburg')).toEqual(expect.arrayContaining(['Saint Petersburg', 'St. Petersburg']));
	expect(await names('st lucie')).toContain('Port Saint Lucie'); expect(await names('bury saint edmunds')).toContain('Bury St Edmunds'); expect(await names('mt vernon')).toContain('Mount Vernon');
	// 光敲 st:多半是别的名字的开头,Saint 不抢到前面来
	expect((await names('st')).slice(0, 4).filter((n)=>/^Saint|^Stockholm/.test(n))).toEqual(['Stockholm']);
});
test('敲得少、对得上的多:从头到尾没有哪一段占住太久(查、并、推时区都让得出来)', async ()=>{
	const worst = async (q)=>{
		let last = performance.now(), most = 0, on = true;
		const beat = ()=>{ const t = performance.now(); most = Math.max(most, t - last); last = t; if(on){ setImmediate(beat); } };
		setImmediate(beat);
		await find(q, { limit: 18, date: `19${10 + Math.floor(Math.random() * 80)}-03-05` }); on = false; return Math.max(most, performance.now() - last);
	};
	const slow = [];
	for(const q of ['ng', 'on', 'in', 'us', 'cn', 'u', 'a', 'qx']){
		let best = Infinity;
		for(let i = 0; i < 12 && best > 4; i += 1){ best = Math.min(best, await worst(q)); }      // 机器正忙时单次不准:十二次里最好的那次算
		if(best > 6){ slow.push([q, Math.round(best)]); }
	}
	expect(slow).toEqual([]);
}, 60000);
test('合并、推时区的时候换了词:也当场停下', async ()=>{
	const calls = async (q, stop = Infinity)=>{ let asked = 0; const list = await find(q, { slice: 0, limit: 18, gone: ()=>{ asked += 1; return asked > stop; } }); return [list.length, asked]; };
	const [none, scan] = await calls('pv'), [n, all] = await calls('ng'); expect([none, n]).toEqual([0, 18]);
	expect(all - scan).toBeGreaterThan(5);      // 一座也没有的词从头扫到尾;比它还多出来的,是合并四千多条、推时区时让的
	for(const back of [3, 10]){ const [left, at] = await calls('ng', all - back); expect([back, left]).toEqual([back, 0]); expect(at).toBeLessThanOrEqual(all - back + 2); }
});
test('候选带着坐标、那一天的时区;存进命盘的只有地点本身', async ()=>{
	const [ny] = await find('new york'); expect(ny.zone).toBe('-04:00');
	const [winter] = await find('new york', { date: '1990-01-15' }); expect(winter.zone).toBe('-05:00');
	expect(Object.keys(placeRecord(ny)).sort()).toEqual(['en', 'gpsLat', 'gpsLon', 'lat', 'lon', 'name', 'region']);
	expect(await find('zzzzqqqxxx')).toEqual([]); expect(await find('   ')).toEqual([]);
});
test('地区名:两字母代码、中文国名、省名、上级地名都写得出;认不出的英文里不硬写', ()=>{
	expect(areaOf('US')).toEqual({ zh: '美国', en: 'United States' }); expect(areaOf('印尼').en).toBe('Indonesia'); expect(areaOf('内蒙古自治区').en).toBe('Inner Mongolia, China');
	expect(areaOf('陕西省').en).toBe('Shaanxi, China'); expect(areaOf('山西省').en).toBe('Shanxi, China');
	expect(areaOf('某处')).toEqual({ zh: '某处', en: '' }); expect(areaOf('')).toEqual({ zh: '', en: '' }); expect(areaOf('Somewhere')).toEqual({ zh: 'Somewhere', en: 'Somewhere' });
});
test('分段查:中间让得出来(别的事插得进去);换了词当场停下', async ()=>{
	let turns = 0, on = true, left = 0;
	const spin = ()=>{ turns += 1; if(on){ setTimeout(spin, 0); } };
	setTimeout(spin, 0);
	const gone = ()=>{ left += 1; return left > 2; };
	expect(await find('zzzz', { gone })).toEqual([]); expect(left).toBeLessThan(5);      // 不会把剩下的一两百段查完
	const at = turns; await find('zzzz', { slice: 0 }); on = false;
	expect(turns - at).toBeGreaterThan(20);
});
