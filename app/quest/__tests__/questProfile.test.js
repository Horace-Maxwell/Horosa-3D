// 头显版命盘层:校验 / 命盘 ↔ fields / 3D 页回写 / 离线地名 / 本机存储 / 界面大小。
import {
	noteSpot,
	validateProfile, isLeapYear, normalizeTime, nowProfile, deviceNowProfile, homeNowProfile, HOME_KEY, clockIn, profileToFields, profileFromFields, keepSettings,
	patchFields, settleZone, searchPlaces, zoneForPlace, profileSummary, placeRecord, profileDisplayName, isAutoName, shiftProfileTime, shiftProfileMonths, stepProfileTime,
} from '../questProfile';
import { ianaTimezoneAt, offsetForZoneAtDate, unifyCnZone } from '../../utils/timezone';
import { resolveZone } from '../../utils/aiTools/normalize/zone';
import CITIES from '../../data/cities.json';
import BIG from '../../data/citiesFull.json';
import { loadProfiles, saveProfile, removeProfile, loadSession, saveSession, PROFILES_KEY, MAX_PROFILES } from '../questStore';
import { autoScale, resolveScale, SCALE_MIN, SCALE_MAX } from '../questScale';
import { fieldsToParams } from '../../models/astro/fields';
import { setLang } from '../questI18n';

// 校验说明按中文逐字核对:界面语言定为中文(英文写法另在 questI18nApp.test.js 里看)
beforeAll(()=>{ setLang('zh'); });

const BJ = placeRecord({ name: '北京', region: '中国', gpsLat: 39.9042, gpsLon: 116.4074 });
const base = { id: 'p1', name: '甲', date: '1990-06-15', time: '08:30:00', zone: '+08:00', place: BJ };

describe('validateProfile', ()=>{
	test('合法命盘通过', ()=>{
		expect(validateProfile(base)).toEqual({ ok: true, errors: {} });
	});
	test('日期:格式 / 不存在 / 年代范围 / 闰日 / 改历跳过的十天', ()=>{
		expect(validateProfile({ ...base, date: '1990/06/15' }).errors.date).toBeTruthy();
		expect(validateProfile({ ...base, date: '1990-02-30' }).errors.date).toBe('这一天不存在');
		expect(validateProfile({ ...base, date: '1199-12-31' }).errors.date).toMatch(/1200/);
		expect(validateProfile({ ...base, date: '3000-01-01' }).errors.date).toMatch(/2999/);
		expect(validateProfile({ ...base, date: '1900-02-29' }).errors.date).toMatch(/没有 2 月 29 日/);
		expect(validateProfile({ ...base, date: '2000-02-29' }).ok).toBe(true);
		expect(validateProfile({ ...base, date: '1500-02-29' }).ok).toBe(true);   // 儒略历四年一闰
		expect(validateProfile({ ...base, date: '1582-10-10' }).errors.date).toMatch(/跳过/);
		expect(validateProfile({ ...base, date: '1582-10-04' }).ok).toBe(true);
		expect(validateProfile({ ...base, date: '1582-10-15' }).ok).toBe(true);
	});
	test('时间 / 时区 / 地点', ()=>{
		expect(validateProfile({ ...base, time: '24:00' }).errors.time).toBeTruthy();
		expect(validateProfile({ ...base, time: '23:59' }).ok).toBe(true);
		expect(validateProfile({ ...base, zone: '8' }).errors.zone).toBeTruthy();
		expect(validateProfile({ ...base, zone: '-03:30' }).ok).toBe(true);
		expect(validateProfile({ ...base, place: null }).errors.place).toBeTruthy();
	});
	test('闰年口径以 1582 为界', ()=>{
		expect(isLeapYear(1500)).toBe(true);
		expect(isLeapYear(1700)).toBe(false);
		expect(isLeapYear(1600)).toBe(true);
	});
});

describe('命盘 ↔ fields', ()=>{
	test('normalizeTime 补秒', ()=>{
		expect(normalizeTime('08:30')).toBe('08:30:00');
		expect(normalizeTime('08:30:15')).toBe('08:30:15');
	});
	test('profileToFields 出参与桌面版 fieldsToParams 口径一致', ()=>{
		const p = fieldsToParams(profileToFields(base));
		expect(p.date).toBe('1990/06/15');
		expect(p.time).toBe('08:30:00');
		expect(p.zone).toBe('+08:00');
		expect(p.lat).toBe(BJ.lat);
		expect(p.lon).toBe(BJ.lon);
		expect(Number(p.gpsLat)).toBeCloseTo(39.9042, 4);
		expect(p.name).toBe('甲');
		expect(p.pos).toBe('北京');
	});
	test('往返:profileFromFields(profileToFields(p)) 保持日期时间地点', ()=>{
		const back = profileFromFields(profileToFields(base), base);
		expect(back.date).toBe(base.date);
		expect(back.time).toBe(base.time);
		expect(back.zone).toBe(base.zone);
		expect(back.place.gpsLat).toBeCloseTo(BJ.gpsLat, 6);
		expect(back.place.name).toBe('北京');
		expect(back.id).toBe('p1');
	});
	test('patchFields:3D 页改宫制 / 黄道 / 地点只动对应键', ()=>{
		const f0 = profileToFields(base);
		const f1 = patchFields(f0, { hsys: 3, zodiacal: 1 });
		expect(f1.hsys.value).toBe(3);
		expect(f1.zodiacal.value).toBe(1);
		expect(f1.date.value).toBe(f0.date.value);
		const sh = placeRecord({ name: '上海', gpsLat: 31.2304, gpsLon: 121.4737 });
		const f2 = patchFields(f0, { ...sh, pos: '上海' });
		expect(f2.lat.value).toBe(sh.lat);
		expect(f2.pos.value).toBe('上海');
		expect(f2.southchart.value).toBe(0);   // 北纬 → 不是南半球盘
		expect(f0.pos.value).toBe('北京');     // 不改原对象
	});
	test('patchFields:改时间走 DateTime(含时区)', ()=>{
		const f0 = profileToFields(base);
		const tm = f0.date.value.clone();
		tm.zone = '+09:00';
		const f1 = patchFields(f0, { tm });
		expect(f1.zone.value).toBe('+09:00');
		expect(f1.date.value).not.toBe(tm);
	});
});

describe('此刻 / 摘要', ()=>{
	test('nowProfile:时区跟地点走,钟面时间按该时区换算', ()=>{
		const d = new Date(Date.UTC(2026, 11, 8, 3, 45, 0));   // 北京 11:45
		const p = nowProfile(d);
		expect(p.zone).toBe('+08:00');
		expect(p.date).toBe('2026-12-08');
		expect(p.time).toBe('11:45:00');
		expect(p.place.name).toBe('北京');
		expect(validateProfile(p).ok).toBe(true);
	});
	test('clockIn 跨日', ()=>{
		expect(clockIn('-05:00', new Date(Date.UTC(2026, 0, 1, 2, 0, 0)))).toEqual({ date: '2025-12-31', time: '21:00:00' });
		expect(clockIn('+05:45', new Date(Date.UTC(2026, 0, 1, 20, 0, 0)))).toEqual({ date: '2026-01-02', time: '01:45:00' });
	});
	test('deviceNowProfile:系统时区里有同名城市就用它;改过名的、名字不是城市的也认得;一座都没有才退回北京', async ()=>{
		const d = new Date(Date.UTC(2026, 11, 8, 3, 45, 0)), home = async (tz)=>{ window.localStorage.removeItem(HOME_KEY); const p = await deviceNowProfile(d, tz); return [p.place.en || p.place.name, p.zone]; };
		expect(await home('Asia/Shanghai')).toEqual(['Shanghai', '+08:00']); expect(await home('America/New_York')).toEqual(['New York', '-05:00']);
		// 系统报的多是旧名,城市库与坐标查出来的是新名(也有反过来的)
		expect(await home('Asia/Calcutta')).toEqual(['Kolkata', '+05:30']); expect(await home('Asia/Kolkata')).toEqual(['Kolkata', '+05:30']);
		expect(await home('Europe/Kiev')).toEqual(['Kyiv', '+02:00']); expect(await home('Europe/Kyiv')).toEqual(['Kyiv', '+02:00']);
		expect(await home('Asia/Saigon')).toEqual(['Ho Chi Minh City', '+07:00']); expect(await home('Asia/Katmandu')).toEqual(['Kathmandu', '+05:45']); expect(await home('America/Montreal')).toEqual(['Montréal', '-05:00']);
		expect(await home('America/St_Johns')).toEqual(['St. John\'s', '-03:30']); expect(await home('America/Puerto_Rico')).toEqual(['San Juan', '-04:00']); expect((await home('Atlantic/Canary'))[1]).toBe('+00:00');
		expect((await home('US/Pacific'))[0]).toBe('Los Angeles'); expect((await home('America/Iqaluit'))[0]).toBe('Toronto');      // 只写国名、地区名的旧名;太小、库里没有城市的
		// 有的时区系统还按旧规矩算,这里已按新规矩:照样认得出,时刻也对
		const van = await deviceNowProfile(d, 'America/Vancouver'); expect([van.place.en, van.zone, van.time]).toEqual(['Vancouver', '-07:00', '20:45:00']);
		for(const none of ['Etc/Unknown_Place', 'Etc/GMT-3', 'UTC', 'Antarctica/Vostok']){ expect(await home(none)).toEqual(['Beijing', '+08:00']); }
	});
	test('时区里只要有一座库里的城市,就找得到在那个时区里的一座', async ()=>{
		const zones = new Set([...CITIES.map((c)=>ianaTimezoneAt(c.lat, c.lng)), ...BIG.map((c)=>ianaTimezoneAt(c.y, c.x))]), d = new Date(Date.UTC(2026, 5, 8, 3, 45, 0)), bad = [];
		// 边境上的城市按坐标查会落进邻国(见「边境上的城市」):那一国用的就是这个时区也算对
		const inCountry = (r, tz)=>{ if(!/^[A-Z]{2}$/.test(r || '')){ return false; } const at = new Intl.Locale('und', { region: r }); return ((at.getTimeZones ? at.getTimeZones() : at.timeZones) || []).includes(tz); };
		expect(zones.size).toBeGreaterThan(300);
		for(const tz of zones){
			window.localStorage.removeItem(HOME_KEY);
			const p = await deviceNowProfile(d, tz);      // eslint-disable-line no-await-in-loop
			if(ianaTimezoneAt(p.place.gpsLat, p.place.gpsLon) !== tz && !inCountry(p.place.region, tz)){ bad.push([tz, p.place.name]); }
			if(!homeNowProfile(d, tz)){ bad.push([tz, '没记住']); }
		}
		expect(bad).toEqual([]);
		window.localStorage.removeItem(HOME_KEY);
	}, 60000);
	test('「此刻」就是这一刻:夏令时换的前后每个钟头,钟面与时区都对得上', ()=>{
		const bad = [], ny = { name: '纽约', gpsLat: 40.7128, gpsLon: -74.006 }, sydney = { name: '悉尼', gpsLat: -33.8688, gpsLon: 151.2093 }, london = { name: '伦敦', gpsLat: 51.5074, gpsLon: -0.1278 };
		[[ny, Date.UTC(2026, 9, 31)], [ny, Date.UTC(2026, 2, 7)], [sydney, Date.UTC(2026, 9, 3)], [sydney, Date.UTC(2026, 3, 4)], [london, Date.UTC(2026, 9, 24)], [london, Date.UTC(2026, 2, 28)]].forEach(([place, from])=>{
			for(let h = 0; h < 72; h += 1){
				const now = new Date(from + h * 3600000), p = nowProfile(now, place), at = clockIn(p.zone, now);
				if(at.date !== p.date || at.time !== p.time || !['-04:00', '-05:00', '+10:00', '+11:00', '+00:00', '+01:00'].includes(p.zone)){ bad.push([place.name, now.toISOString(), p.date, p.time, p.zone]); }
				// 随后挪十分钟就是十分钟,不会因为时区重推跳一小时(换的当天零点前后除外:那几刻两边都对不上)
				if(h > 0 && zoneForPlace(place, p.date) === p.zone){ const q = shiftProfileTime(p, 600000), back = Date.parse(`${q.date}T${q.time}Z`) - Date.parse(`${p.date}T${p.time}Z`); if(q.date === p.date && (back !== 600000 || q.zone !== p.zone)){ bad.push([place.name, now.toISOString(), '挪十分钟', q.zone]); } }
			}
		});
		expect(bad).toEqual([]);
	});
	test('认出过所在城市就记着:下次开机当场就有,不再载城市库;换了时区名或时区已对不上就不算', async ()=>{
		const d = new Date(Date.UTC(2026, 11, 8, 3, 45, 0));
		const place = { name: '上海', en: 'Shanghai', region: '中国', gpsLat: 31.23, gpsLon: 121.47 };
		window.localStorage.removeItem(HOME_KEY);
		expect(homeNowProfile(d, 'Asia/Shanghai')).toBeNull();
		window.localStorage.setItem(HOME_KEY, JSON.stringify({ tz: 'Asia/Shanghai', place }));
		const p = homeNowProfile(d, 'Asia/Shanghai');
		expect(p).toMatchObject({ id: 'now', zone: '+08:00', time: '11:45:00', place: { name: '上海', en: 'Shanghai' } });
		expect(await deviceNowProfile(d, 'Asia/Shanghai')).toEqual(p);
		expect(homeNowProfile(d, 'Asia/Tokyo')).toBeNull();
		window.localStorage.setItem(HOME_KEY, JSON.stringify({ tz: 'Asia/Tokyo', place }));
		expect(homeNowProfile(d, 'Asia/Tokyo')).toBeNull();      // 记着的那座不在这个时区里:重认
		window.localStorage.setItem(HOME_KEY, '{坏的');
		expect(homeNowProfile(d, 'Asia/Shanghai')).toBeNull();
		window.localStorage.setItem(HOME_KEY, JSON.stringify({ tz: 'Asia/Shanghai', place: { name: 'x' } }));
		expect(homeNowProfile(d, 'Asia/Shanghai')).toBeNull();
		window.localStorage.removeItem(HOME_KEY);
	});
	test('profileSummary', ()=>{
		expect(profileSummary(base)).toBe('1990-06-15 08:30 · 北京');
		expect(profileSummary(null)).toBe('');
	});
});

describe('离线地名', ()=>{
	test('查「上海」得到带坐标与时区的候选', async ()=>{
		const list = await searchPlaces('上海', { date: '2000-06-15' });
		expect(list.length).toBeGreaterThan(0);
		const hit = list[0];
		expect(hit.name).toMatch(/上海/);
		expect(Math.abs(hit.gpsLat - 31.23)).toBeLessThan(1);
		expect(hit.lat).toMatch(/n/);
		expect(hit.zone).toBe('+08:00');
		// 1986–1991 年中国实行夏令时:同一地点 1990 年 6 月是 +09:00
		const dst = await searchPlaces('上海', { date: '1990-06-15' });
		expect(dst[0].zone).toBe('+09:00');
	});
	test('夏令时随日期:纽约 1 月 −05:00、7 月 −04:00', ()=>{
		const ny = { gpsLat: 40.7128, gpsLon: -74.006 };
		expect(zoneForPlace(ny, '2020-01-15')).toBe('-05:00');
		expect(zoneForPlace(ny, '2020-07-15')).toBe('-04:00');
	});
	test('时区与桌面版选地点时同一口径;哪个地方哪一年推出来的,这里都排得了', ()=>{
		const spots = new Map(), bad = [];
		BIG.forEach((c)=>{ const z = ianaTimezoneAt(c.y, c.x); if(!spots.has(z)){ spots.set(z, { gpsLat: c.y, gpsLon: c.x, lat: '0n00', lon: '0e00' }); } });
		['1200-01-02', '1840-05-01', '1866-12-31', '1943-07-01', '1990-06-15', '2026-12-23', '2999-12-31'].forEach((date, i)=>spots.forEach((place, tz)=>{
			const zone = zoneForPlace(place, date);
			if(validateProfile({ ...base, date, zone, place }).errors.zone){ bad.push([tz, date, zone, '排不了']); }
			if(i % 3 === 1 && zone !== resolveZone({ gpsLat: place.gpsLat, gpsLon: place.gpsLon, dateStr: date }).zone){ bad.push([tz, date, zone, '口径不同']); }
		}));
		expect(bad).toEqual([]);
		expect(zoneForPlace({ gpsLat: 14.5995, gpsLon: 120.9842 }, '1840-05-01')).toBe('-15:56');
	}, 60000);
	test('查不到返回空表', async ()=>{
		expect(await searchPlaces('zzzzqqqxxx', { date: '2000-01-01' })).toEqual([]);
	});
});

// 按坐标查时区的那份图画得粗,边境上的城常落进邻国:照城市库里写着的国家认
describe('边境上的城市', ()=>{
	const city = (en, r)=>{ const c = BIG.find((x)=>(x.e === en || x.n === en) && (r === undefined || x.r === r)); return { name: c.n, region: c.r, gpsLat: c.y, gpsLon: c.x }; };
	const zones = (rows)=>rows.map(([en, r, date])=>[en, date, zoneForPlace(city(en, r), date)]);
	const WINTER = '1990-01-15', SUMMER = '1990-06-15';
	test('用自己国家的时区:乌斯怀亚、东兴、凭祥、越南高平、帝力、邓多克、根室……', ()=>{
		const rows = [['Ushuaia', 'AR', SUMMER, '-03:00'], ['东兴市', undefined, '2020-06-15', '+08:00'], ['凭祥市', undefined, '2020-06-15', '+08:00'], ['Cao Bằng', 'VN', '2020-06-15', '+07:00'], ['Dili', 'TL', '2020-06-15', '+09:00'],
			['San Luis', 'US', '2020-07-15', '-07:00'], ['Dundalk', 'IE', '1970-01-15', '+01:00'], ['Enniskillen', 'GB', '2020-01-15', '+00:00'], ['Nemuro', 'JP', '2020-06-15', '+09:00'], ['盐田区', '深圳市', '1990-06-15', '+09:00']];
		expect(zones(rows)).toEqual(rows.map(([en, , date, z])=>[en, date, z]));
	});
	test('在城市里查到的就是这一个;存着、挪过日期都还是', async ()=>{
		const hit = (await searchPlaces('Ushuaia', { date: SUMMER })).find((c)=>c.region === 'AR');
		expect([hit.zone, zoneForPlace(placeRecord(hit), WINTER)]).toEqual(['-03:00', '-02:00']);      // 1990 年 1 月阿根廷夏令时
		expect(shiftProfileTime({ ...base, date: '2020-06-15', zone: '-03:00', zoneAuto: true, place: placeRecord(hit) }, 86400000).zone).toBe('-03:00');
	});
	test('不照国家认的:库里记在大陆名下的澳门几个堂区、西撒哈拉、东耶路撒冷、卡普里维、塞浦路斯的英国基地', ()=>{
		const rows = [['Nossa Senhora de Fátima', 'CN', '1965-07-15', '+09:00'], ['油尖旺区', undefined, '1965-07-15', '+09:00'], ['Smara', 'MA', '1975-06-15', '-01:00'], ['Katima Mulilo', 'NA', '2010-07-15', '+02:00'], ['Dhekelia', 'GB', '2020-01-15', '+02:00']];
		expect(zones(rows)).toEqual(rows.map(([en, , date, z])=>[en, date, z]));
		const east = city('Bayt Ḩanīnā', 'PS');
		expect(zoneForPlace(east, '2023-04-15')).toBe(zoneForPlace({ ...east, region: 'IL' }, '2023-04-15'));
	});
	test('边界挪过的:挪以前照当时的国家', ()=>{
		const rava = city('Rava-Ruska', 'UA'), bare = { gpsLat: rava.gpsLat, gpsLon: rava.gpsLon };
		expect([zoneForPlace(rava, '1935-06-15'), zoneForPlace(rava, '2020-06-15'), zoneForPlace(rava, '1935-06-15') === zoneForPlace(bare, '1935-06-15'), zoneForPlace(rava, '2020-06-15') === zoneForPlace(bare, '2020-06-15')]).toEqual(['+01:00', '+03:00', true, false]);
	});
	test('写的是坐标(没有国家)、小城市库里的(没写两字母代码):照旧按坐标', ()=>{
		expect(zoneForPlace({ gpsLat: -54.7999, gpsLon: -68.3003 }, SUMMER)).toBe(offsetForZoneAtDate(ianaTimezoneAt(-54.7999, -68.3003), SUMMER));
		CITIES.forEach((c)=>{ const at = ianaTimezoneAt(c.lat, c.lng); expect([c.name, zoneForPlace({ gpsLat: c.lat, gpsLon: c.lng, region: c.region }, '1960-06-15')]).toEqual([c.name, offsetForZoneAtDate(unifyCnZone(at, '1960-06-15').zone, '1960-06-15')]); });
	});
	test('浏览器列不出各国的时区、或认不出改过名的写法:照旧按坐标', ()=>{
		const at = city('Ushuaia', 'AR'), old = offsetForZoneAtDate(ianaTimezoneAt(at.gpsLat, at.gpsLon), SUMMER), real = Intl.Locale;
		const fresh = ()=>{ jest.resetModules(); return require('../questProfile').zoneForPlace(at, SUMMER); };      // eslint-disable-line global-require
		expect(old).toBe('-04:00');
		expect(fresh()).toBe('-03:00');
		try{
			Intl.Locale = function(){ return {}; };
			expect(fresh()).toBe(old);
			Intl.Locale = function(){ throw new RangeError('x'); };
			expect(fresh()).toBe(old);
			Intl.Locale = function(tag, o){ const l = new real(tag, o); return { getTimeZones: ()=>(l.getTimeZones ? l.getTimeZones() : l.timeZones || []).map((z)=>(z === 'America/Buenos_Aires' ? 'America/Somewhere' : z)) }; };
			expect(fresh()).toBe(old);
		}finally{ Intl.Locale = real; }
	});
	test('平面页面改日期交回来的时区:自动的照本国重推;亲手写的、早先存的手写时区、只改时刻的都不动', ()=>{
		const p = { ...base, date: '2001-02-03', zone: '-03:00', zoneAuto: true, place: placeRecord(city('Ushuaia', 'AR')) }, fields = profileToFields(p);
		const to = (date, zone)=>({ tm: profileToFields({ ...p, date, zone }).date.value }), said = (v, who)=>settleZone(v, fields, who).tm.zone;
		expect(said(to('2001-06-03', '-04:00'), p)).toBe('-03:00');      // 桌面版的组件跟着日期换成了对岸智利的
		expect(said(to('2001-06-03', '+05:00'), p)).toBe('+05:00');      // 日期、时区一起改的
		expect(said(to('2001-02-03', '-04:00'), p)).toBe('-04:00');
		expect(said(to('1990-01-15', '-03:00'), { ...p, zoneAuto: false })).toBe('-03:00');
		expect(said(to('1990-01-15', '-03:00'), { ...p, zoneAuto: undefined })).toBe('-02:00');
		const odd = { ...p, zone: '+05:00', zoneAuto: undefined };
		expect(settleZone(to('1990-01-15', '+05:00'), profileToFields(odd), odd).tm.zone).toBe('+05:00');
		expect(settleZone({ hsys: 1 }, fields, p)).toEqual({ hsys: 1 });
	});
	test('在 3D 页里选到边境城市:国家记进盘里,挪日期、重开都还照它;之后手写坐标就不留', async ()=>{
		const hit = (await searchPlaces('Ushuaia', { date: SUMMER })).find((c)=>c.region === 'AR');
		const fields = patchFields(profileToFields(base), { lat: hit.lat, lon: hit.lon, gpsLat: hit.gpsLat, gpsLon: hit.gpsLon, pos: 'Ushuaia' });
		fields.zone = { ...fields.zone, value: '-03:00' };
		const p = profileFromFields(fields, base);
		expect([p.place.name, p.place.region, p.zone, p.zoneAuto]).toEqual(['Ushuaia', 'AR', '-03:00', true]);
		const typed = profileFromFields(patchFields(fields, { lat: '54s30', lon: '68w30', gpsLat: -54.5, gpsLon: -68.5, pos: '' }), p);
		expect(typed.place.region).toBe(undefined);
	});
	const rounded = (v)=>Number(`${Math.round(v * 10000) / 10000}`);      // 选地点的弹窗交回来的四位小数
	const viaDialog = (hit, name, day, who)=>{
		noteSpot(hit);
		const was = profileToFields(who), at = { gpsLat: rounded(hit.gpsLat), gpsLon: rounded(hit.gpsLon) }, desk = offsetForZoneAtDate(ianaTimezoneAt(at.gpsLat, at.gpsLon), day), tm = was.date.value.clone();
		tm.setZone(desk);
		return profileFromFields(patchFields(was, settleZone({ tm, ad: 1, zone: desk, lat: hit.lat, lon: hit.lon, ...at, pos: name }, was, who)), who);
	};
	test('弹窗把坐标收成四位小数:第五位是 5 的也认得出是哪座城', async ()=>{
		const day = '2020-06-15', bad = [];
		for(const [q, r, z] of [['Vyazemskiy', 'RU', '+10:00'], ['Nyingchi', undefined, '+08:00'], ['Arua', 'UG', '+03:00'], ['Khor', 'RU', '+10:00']]){
			const hit = (await searchPlaces(q, { date: day })).find((c)=>c.en === q && (r === undefined || c.region === r));      // eslint-disable-line no-await-in-loop
			const p = viaDialog(hit, hit.name, day, { ...base, date: day });
			if(hit.zone !== z || p.zone !== z || !p.place.region || p.zoneAuto !== true){ bad.push([q, hit.zone, p.zone, p.place.region, p.zoneAuto]); }
		}
		expect(bad).toEqual([]);
	});
	test('打开选地点看看、没改就点确定:还是那座城、那个时区,仍算自动的', async ()=>{
		for(const [q, r, day, z] of [['Khor', 'RU', '2020-06-15', '+10:00'], ['Ushuaia', 'AR', SUMMER, '-03:00'], ['Dili', 'TL', '2020-06-15', '+09:00']]){
			const hit = (await searchPlaces(q, { date: day })).find((c)=>c.region === r), who = { ...base, date: day, zone: z, zoneAuto: true, place: placeRecord(hit) };      // eslint-disable-line no-await-in-loop
			const p = viaDialog(hit, '', day, who);
			expect([q, p.zone, p.zoneAuto, p.place.name, p.place.region]).toEqual([q, z, true, hit.name, r]);
		}
	});
	test('早先存的盘(按坐标推成了邻国的时区):挪过去再挪回来还是那一刻', ()=>{
		const old = { ...base, date: '1995-06-15', time: '12:00:00', zone: '+07:00', zoneAuto: true, place: placeRecord(city('东兴市')) };
		const there = shiftProfileTime(old, 600000), back = shiftProfileTime(there, -600000);
		expect([there.time, there.zone, back.time, back.zone]).toEqual(['12:10:00', '+07:00', '12:00:00', '+07:00']);
		expect(shiftProfileTime({ ...old, zone: '+08:00' }, 600000).zone).toBe('+08:00');
	});
	test('归别国管过一阵的两座:那几年照当时管它的国家,同一对里的别的城不受影响', ()=>{
		const rows = [['Tutrakan', 'BG', '1935-07-15', '+03:00'], ['Kozloduy', 'BG', '1935-07-15', '+02:00'], ['Ustrzyki Dolne', 'PL', '1950-01-15', '+03:00'], ['Ustrzyki Dolne', 'PL', '1935-01-15', '+01:00'], ['Ustrzyki Dolne', 'PL', '1960-01-15', '+01:00']];
		expect(zones(rows)).toEqual(rows.map(([en, , date, z])=>[en, date, z]));
	});
});

describe('本机存储', ()=>{
	beforeEach(()=>window.localStorage.clear());
	test('存 / 读 / 覆盖 / 删,最近改的排前', ()=>{
		saveProfile(base);
		saveProfile({ ...base, id: 'p2', name: '乙' });
		expect(loadProfiles().map((p)=>p.id)).toEqual(['p2', 'p1']);
		saveProfile({ ...base, name: '甲改' });
		const list = loadProfiles();
		expect(list.map((p)=>p.id)).toEqual(['p1', 'p2']);
		expect(list[0].name).toBe('甲改');
		expect(removeProfile('p1').map((p)=>p.id)).toEqual(['p2']);
	});
	test('写不进去(存储满了):交回的还是存着的那些 —— 覆盖没成时旧的那份不能从单子里消失,没删掉的也还在', ()=>{
		saveProfile(base); saveProfile({ ...base, id: 'p2', name: '乙' });
		const full = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(()=>{ throw new Error('QuotaExceededError'); });
		expect(saveProfile({ ...base, name: '甲改' }).map((p)=>[p.id, p.name])).toEqual([['p2', '乙'], ['p1', '甲']]);
		expect(removeProfile('p1').map((p)=>p.id)).toEqual(['p2', 'p1']);
		full.mockRestore();
	});
	test('坏数据不拖垮整表', ()=>{
		window.localStorage.setItem(PROFILES_KEY, JSON.stringify([base, { id: 'bad', date: 'x' }, null]));
		expect(loadProfiles().map((p)=>p.id)).toEqual(['p1']);
		window.localStorage.setItem(PROFILES_KEY, '{not json');
		expect(loadProfiles()).toEqual([]);
	});
	test('上限', ()=>{
		for(let i = 0; i < MAX_PROFILES + 5; i++){
			saveProfile({ ...base, id: `x${i}` });
		}
		expect(loadProfiles().length).toBe(MAX_PROFILES);
		// 存满了不收新的:不能悄悄挤掉最早的那张;覆盖已有的照常
		expect(loadProfiles().map((p)=>p.id)).toContain('x0'); expect(loadProfiles().map((p)=>p.id)).not.toContain(`x${MAX_PROFILES}`);
		expect(saveProfile({ ...base, id: 'x0', name: '改' })[0]).toEqual(expect.objectContaining({ id: 'x0', name: '改' })); expect(loadProfiles()).toHaveLength(MAX_PROFILES);
	});
	test('眼下读不懂的那几条不显示,但存别的盘、删别的盘时照原样留着', ()=>{
		const odd = { ...base, id: 'odd', zone: '+99:00' }, raw = ()=>JSON.parse(window.localStorage.getItem(PROFILES_KEY)).map((p)=>p.id);
		window.localStorage.setItem(PROFILES_KEY, JSON.stringify([odd, base]));
		expect(saveProfile({ ...base, id: 'p2' }).map((p)=>p.id)).toEqual(['p2', 'p1']); expect(raw()).toEqual(['p2', 'odd', 'p1']);
		expect(removeProfile('p1').map((p)=>p.id)).toEqual(['p2']); expect(raw()).toEqual(['p2', 'odd']);
	});
	test('会话', ()=>{
		expect(loadSession()).toBe(null);
		saveSession({ profileId: 'p1', module: 'chart3d' });
		expect(loadSession()).toEqual({ profileId: 'p1', module: 'chart3d' });
	});
});

describe('界面大小', ()=>{
	test('自动档 = 窗口宽 / 1440,夹在上下限,取 0.05', ()=>{
		expect(autoScale(2000)).toBe(1.4);
		expect(autoScale(1000)).toBe(SCALE_MIN);
		expect(autoScale(5000)).toBe(SCALE_MAX);
	});
	test('固定档', ()=>{
		expect(resolveScale('1.6', 2000)).toBe(1.6);
		expect(resolveScale('9', 2000)).toBe(SCALE_MAX);
		expect(resolveScale('auto', 2000)).toBe(1.4);
	});
});

describe('沉浸面板挪时间(shiftProfileTime)', ()=>{
	const { shiftProfileTime, TIME_STEPS } = require('../questProfile');
	const NY = { name: '纽约', region: '美国', gpsLat: 40.7128, gpsLon: -74.006 };
	const base = { id: 'p1', name: '示例', date: '2024-03-09', time: '12:00:00', zone: '-05:00', zoneAuto: true, place: NY };
	test('+1日跨进夏令时:钟面时刻不变,时区随日期变成 -04:00', ()=>{
		const p = shiftProfileTime(base, TIME_STEPS.find((s)=>s.id === 'time:+1d').ms);
		expect([p.date, p.time, p.zone, p.id, p.name]).toEqual(['2024-03-10', '12:00:00', '-04:00', 'p1', '示例']);
	});
	test('−10分跨过午夜;时区手动的不改时区', ()=>{
		const p = shiftProfileTime({ ...base, time: '00:05:00', zoneAuto: false, zone: '+08:00' }, -600000);
		expect([p.date, p.time, p.zone]).toEqual(['2024-03-08', '23:55:00', '+08:00']);
	});
	test('挪出可排年代:原样不动', ()=>{
		const p = { ...base, date: '2999-12-31', time: '23:30:00' };
		expect(shiftProfileTime(p, 3600000)).toBe(p);
	});
});
describe('自动起的名字', ()=>{
	const { TIME_STEPS } = require('../questProfile'), step = (p, id)=>stepProfileTime(p, TIME_STEPS.find((s)=>s.id === id));
	const NY = placeRecord({ name: '纽约', en: 'New York', region: '美国', gpsLat: 40.7128, gpsLon: -74.006 }), p = { id: 'p1', name: '1990-07-04 纽约', date: '1990-07-04', time: '09:05:00', zone: '-04:00', zoneAuto: true, place: NY };
	afterEach(()=>{ setLang('zh'); });
	test('挪了时刻跟着换,之后还认得出是自动起的,换语言也跟着换;自己起的不动', ()=>{
		const next = step(p, 'time:+1y');
		expect([next.name, next.date, isAutoName(next)]).toEqual(['1991-07-04 纽约', '1991-07-04', true]);
		setLang('en'); expect(profileDisplayName(next)).toBe('1991-07-04 New York'); expect(step(next, 'time:+1mo').name).toBe('1991-08-04 New York');
		setLang('zh'); expect(step({ ...p, name: '妈妈' }, 'time:+1y').name).toBe('妈妈');
		expect(step({ ...p, date: '2999-07-04' }, 'time:+1y').name).toBe('1990-07-04 纽约');      // 出了可排的年代:没动
		expect(step({ ...p, id: 'now', name: '此刻' }, 'time:+1d').name).toBe('此刻');      // 「此刻」另有记号,显示时自己换
	});
	test('在 3D 页里改了时间、地点也跟着换', ()=>{
		const t = profileToFields(p).date.value.clone(); t.addDate(1);
		expect(profileFromFields(patchFields(profileToFields(p), { tm: t }), p).name).toBe('1990-07-05 纽约');
		expect(profileFromFields(patchFields(profileToFields(p), { lat: '51n30', lon: '0w07', gpsLat: 51.5, gpsLon: -0.12, pos: '伦敦' }), p).name).toBe('1990-07-04 伦敦');
		expect(profileFromFields(patchFields(profileToFields(p), { hsys: 3 }), { ...p, name: '妈妈' }).name).toBe('妈妈');
	});
});
test('换一盘时设置接着用:只接亲手定的那些设置,不带日期地点', ()=>{
	const from = patchFields(profileToFields(base), { hsys: 3, zodiacal: 1, siderealAyanamsa: 'raman' }), next = keepSettings(profileToFields({ ...base, date: '2001-02-03', name: '乙' }), from);
	expect([next.hsys.value, next.zodiacal.value, next.siderealAyanamsa.value, next.pdMethod.value]).toEqual([3, 1, 'raman', from.pdMethod.value]);
	expect([next.date.value.format('YYYY-MM-DD'), next.name.value]).toEqual(['2001-02-03', '乙']);
});
describe('在 3D 页里改时间地点', ()=>{
	const london = { lat: '51n30', lon: '0w07', gpsLat: 51.5, gpsLon: -0.12 };
	const change = (p, values)=>profileFromFields(patchFields(profileToFields(p), values), p);
	const auto = { ...base, zoneAuto: true };
	test('手写坐标(没有地名):原来的城市名、英文名、所在地都不留', ()=>{
		const p = change({ ...auto, place: { ...BJ, en: 'Beijing' } }, { ...london, pos: '' });
		expect(p.place).toEqual(expect.objectContaining({ name: '', gpsLat: 51.5, gpsLon: -0.12 }));
		expect([p.place.en, p.place.region]).toEqual([undefined, undefined]);
		expect(change(auto, { hsys: 3 }).place.name).toBe('北京');
	});
	test('亲手写的时区:挪时间也不换;跟着地点走的照旧跟', ()=>{
		const at = (zone)=>{ const t = profileToFields({ ...auto, zone }).date.value; return { tm: t, ...london, pos: '伦敦' }; };
		const mine = change(auto, at('-03:00'));
		expect([mine.zone, mine.zoneAuto]).toEqual(['-03:00', false]);
		expect(shiftProfileTime(mine, 86400000).zone).toBe('-03:00');
		expect(shiftProfileMonths(mine, 6).zone).toBe('-03:00');
		const follow = change(auto, at('+01:00'));
		expect([follow.zone, follow.zoneAuto]).toEqual(['+01:00', true]);
		expect(shiftProfileMonths(follow, 6).zone).toBe('+00:00');
		expect(change(mine, { hsys: 3 }).zoneAuto).toBe(false);
	});
	test('最早到 1200 年 1 月 2 日:一日那天东边的时区还没进星历', ()=>{
		expect(validateProfile({ ...base, date: '1200-01-01' }).errors.date).toMatch(/1 月 2 日/);
		expect(validateProfile({ ...base, date: '1200-01-02' }).ok).toBe(true);
		const first = { ...base, date: '1200-01-02', time: '00:00:00', zoneAuto: false };
		expect(shiftProfileTime(first, -60000)).toBe(first);
		expect(shiftProfileMonths({ ...first, date: '1200-02-01' }, -1).date).toBe('1200-02-01');
	});
	test('「此刻」挪过时间以后就不叫此刻', ()=>{
		const now = nowProfile(new Date(Date.UTC(2026, 11, 22, 4, 0, 0)));
		expect(profileDisplayName(now)).toBe('此刻');
		expect(profileDisplayName(change(now, { hsys: 3 }))).toBe('此刻');
		expect(profileDisplayName(shiftProfileTime(now, 86400000))).toBe('2026-12-23 北京');
	});
});
describe('南半球星座', ()=>{
	const { fieldsToParams } = require('../../models/astro/fields'), { withReading, sameReading, isSouthern } = require('../questProfile');
	const south = { ...base, id: 's', southchart: 1, zoneAuto: true, place: placeRecord({ name: '悉尼', en: 'Sydney', region: '澳大利亚', gpsLat: -33.8688, gpsLon: 151.2093 }) };
	test('随盘走:南纬的盘带着它去算;北纬的、没选过的照天文星座', ()=>{
		expect(fieldsToParams(profileToFields(south)).southchart).toBe(1);
		expect(fieldsToParams(profileToFields({ ...south, southchart: undefined })).southchart).toBeFalsy();
		expect(fieldsToParams(profileToFields({ ...south, place: BJ })).southchart).toBeFalsy();
		expect([isSouthern(south.place), isSouthern(BJ), isSouthern(null), isSouthern({ gpsLat: 0 })]).toEqual([true, false, false, false]);
	});
	test('在 3D 页里选了、换了时间都记着;换到北半球就去掉;存进去的只有 1,没选过的盘不多出一项', ()=>{
		const plain = withReading(south, false);
		expect(plain).not.toHaveProperty('southchart'); expect(sameReading(plain, south)).toBe(false); expect(sameReading(plain, { ...plain })).toBe(true);
		const on = profileFromFields(patchFields(profileToFields(plain), { southchart: 1 }), plain);
		expect(on.southchart).toBe(1);
		const t = profileToFields(on).date.value.clone(); t.addDate(1);
		expect(profileFromFields(patchFields(profileToFields(on), { tm: t }), on).southchart).toBe(1);
		expect(shiftProfileTime(on, 86400000).southchart).toBe(1);
		expect(profileFromFields(patchFields(profileToFields(on), { southchart: 0 }), on)).not.toHaveProperty('southchart');
		expect(profileFromFields(patchFields(profileToFields(on), { lat: '51n30', lon: '0w07', gpsLat: 51.5, gpsLon: -0.12, pos: '伦敦' }), on)).not.toHaveProperty('southchart');
		expect(profileFromFields(patchFields(profileToFields(base), { hsys: 3 }), base)).not.toHaveProperty('southchart');
	});
});
