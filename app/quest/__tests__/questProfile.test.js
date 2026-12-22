// 头显版命盘层:校验 / 命盘 ↔ fields / 3D 页回写 / 离线地名 / 本机存储 / 界面大小。
import {
	validateProfile, isLeapYear, normalizeTime, nowProfile, deviceNowProfile, homeNowProfile, HOME_KEY, zoneOfDate, clockIn, profileToFields, profileFromFields,
	patchFields, searchPlaces, zoneForPlace, profileSummary, placeRecord,
} from '../questProfile';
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
	test('deviceNowProfile:系统时区名找得到同时区城市就用它,找不到退回北京', async ()=>{
		const d = new Date(Date.UTC(2026, 11, 8, 3, 45, 0));
		const sh = await deviceNowProfile(d, 'Asia/Shanghai');
		// 本机时区不是 +08:00 时「上海」与本机时区对不上,同样退回北京;两种情况时区都必须与地点一致
		expect(sh.zone).toBe('+08:00');
		const bad = await deviceNowProfile(d, 'Etc/Unknown_Place');
		expect(bad.place.name).toBe('北京');
		expect(bad.zone).toBe('+08:00');
	});
	test('认出过所在城市就记着:下次开机当场就有,不再载城市库;换了时区名或时区已对不上就不算', async ()=>{
		const d = new Date(Date.UTC(2026, 11, 8, 3, 45, 0));
		const place = { name: '上海', en: 'Shanghai', region: '中国', gpsLat: 31.23, gpsLon: 121.47 };
		window.localStorage.removeItem(HOME_KEY);
		expect(homeNowProfile(d, 'Asia/Shanghai')).toBeNull();
		window.localStorage.setItem(HOME_KEY, JSON.stringify({ tz: 'Asia/Shanghai', place }));
		const here = zoneOfDate(d) === '+08:00';
		const p = homeNowProfile(d, 'Asia/Shanghai');
		if(here){
			expect(p).toMatchObject({ id: 'now', zone: '+08:00', time: '11:45:00', place: { name: '上海', en: 'Shanghai' } });
			expect(await deviceNowProfile(d, 'Asia/Shanghai')).toEqual(p);
		}else{
			expect(p).toBeNull();
		}
		expect(homeNowProfile(d, 'Asia/Tokyo')).toBeNull();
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
	test('查不到返回空表', async ()=>{
		expect(await searchPlaces('zzzzqqqxxx', { date: '2000-01-01' })).toEqual([]);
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
