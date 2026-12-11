// 头显第二轮反馈:清晰度(原生分辨率 + 轻档注视点)、放大镜大小可调(存本机)、命盘时间按年 / 月挪(日历口径)。
import { nativeFramebufferScale, XR_FB_SCALE_MAX, XR_RENDER_SCALE, XR_FOVEATION } from '../xr/xrSupport';
import { LENS_SIZES, LENS_SIZE_KEY, readLensSize, writeLensSize, lensFactor, lensItems } from '../xr/lensPref';
import { shiftProfileMonths, stepProfileTime, TIME_STEPS } from '../questProfile';
import { STORAGE_KEY_REGISTRY } from '../../utils/storageKeyRegistry';
import { setLang } from '../questI18n';

describe('渲染清晰度', ()=>{
	test('超采样渲染:至少 XR_RENDER_SCALE(原生比例更高取原生),封顶;取不到 / 抛错 = 1(不改)', ()=>{
		const L = (n)=>({ getNativeFramebufferScaleFactor: ()=>n });
		expect(XR_RENDER_SCALE).toBeGreaterThan(1.2);   // 超采样:原生比例报 1(Quest 浏览器)也按这个渲染
		expect(nativeFramebufferScale({}, L(1))).toBe(XR_RENDER_SCALE);
		expect(nativeFramebufferScale({}, L(1.23))).toBe(XR_RENDER_SCALE);
		expect(nativeFramebufferScale({}, L(1.8))).toBeCloseTo(1.8, 9);
		expect(nativeFramebufferScale({}, L(4))).toBe(XR_FB_SCALE_MAX);
		expect(nativeFramebufferScale({}, L(0.8))).toBe(XR_RENDER_SCALE);
		expect(nativeFramebufferScale({}, L(0))).toBe(1);
		expect(nativeFramebufferScale({}, L(NaN))).toBe(1);
		expect(nativeFramebufferScale({}, null)).toBe(1);
		expect(nativeFramebufferScale({}, { getNativeFramebufferScaleFactor: ()=>{ throw new Error('x'); } })).toBe(1);
	});
	test('注视点渲染关掉(视野外圈不降分辨率:指着远处星星时名牌 / 信息卡正落在那一圈)', ()=>{
		expect(XR_FOVEATION).toBe(0);
	});
});

describe('放大镜大小', ()=>{
	beforeEach(()=>{ window.localStorage.removeItem(LENS_SIZE_KEY); });
	test('四档由小到大,缺省「中」= 原来的大小;选了存本机,下次照旧;认不得的值回缺省', ()=>{
		expect(LENS_SIZES.map((x)=>x.key)).toEqual(['s', 'm', 'l', 'xl']);
		const f = LENS_SIZES.map((x)=>x.factor);
		expect(f).toEqual([...f].sort((a, b)=>a - b));
		expect(readLensSize()).toBe('m');
		expect(lensFactor('m')).toBe(1);
		writeLensSize('xl');
		expect(readLensSize()).toBe('xl');
		writeLensSize('huge');   // 不认得:不写
		expect(readLensSize()).toBe('xl');
		window.localStorage.setItem(LENS_SIZE_KEY, 'zzz');
		expect(readLensSize()).toBe('m');
		expect(lensFactor('zzz')).toBe(1);
	});
	test('面板一行:当前档亮着;中英文标签;存储键登记为本机设置(不进备份)', ()=>{
		setLang('zh');
		expect(lensItems('l').map((x)=>[x.id, x.label, x.active])).toEqual([['lens:s', '小', false], ['lens:m', '中', false], ['lens:l', '大', true], ['lens:xl', '特大', false]]);
		setLang('en');
		expect(lensItems('s')[3].label).toBe('X-large');
		setLang('zh');
		expect(STORAGE_KEY_REGISTRY.find((e)=>e.key === LENS_SIZE_KEY)).toMatchObject({ kind: 'device-local', backup: false });
	});
});

describe('命盘时间按年 / 月挪', ()=>{
	const base = { id: 'a', name: 'x', date: '2024-01-31', time: '08:30:00', zone: '+08:00', zoneAuto: false, place: null };
	test('目标月没有这一天取月末;跨年进位;钟面时刻不动', ()=>{
		expect(shiftProfileMonths(base, 1)).toMatchObject({ date: '2024-02-29', time: '08:30:00' });   // 闰年
		expect(shiftProfileMonths({ ...base, date: '2023-01-31' }, 1).date).toBe('2023-02-28');
		expect(shiftProfileMonths(base, -1).date).toBe('2023-12-31');
		expect(shiftProfileMonths({ ...base, date: '2024-02-29' }, 12).date).toBe('2025-02-28');
		expect(shiftProfileMonths(base, 25).date).toBe('2026-02-28');
	});
	test('挪出头显版可排年代就原样不动;步长表里年 / 月走日历、日 / 时 / 分走毫秒', ()=>{
		const old = { ...base, date: '1200-03-01' };
		expect(shiftProfileMonths(old, -12)).toBe(old);
		const y = TIME_STEPS.find((s)=>s.id === 'time:+1y');
		const d = TIME_STEPS.find((s)=>s.id === 'time:+1d');
		expect(stepProfileTime(base, y).date).toBe('2025-01-31');
		expect(stepProfileTime(base, d).date).toBe('2024-02-01');
		// 往前 / 往后两组同样的单位、同样的个数(面板上下对齐)
		const units = (sign)=>TIME_STEPS.filter((s)=>s.id.startsWith(`time:${sign}`)).map((s)=>s.id.replace(/^time:[+-]\d+/, ''));
		expect(units('-')).toEqual(units('+'));
	});
	test('时区按地点自动时随新日期重推', ()=>{
		const p = { ...base, date: '2024-01-15', time: '12:00:00', zone: '-05:00', zoneAuto: true, place: { name: 'New York', gpsLat: 40.71, gpsLon: -74.0 } };
		const summer = shiftProfileMonths(p, 6);
		expect(summer.date).toBe('2024-07-15');
		expect(summer.zone).toBe('-04:00');
	});
});

describe('地名的英文显示', ()=>{
	const { placeRecord, placeName, profileSummary, profileFromFields, profileToFields } = require('../questProfile');
	test('城市库的英文名随地点存下;英文界面摘要用英文名,中文界面用原名;没有英文名(自己写的地名)照原样', ()=>{
		const rec = placeRecord({ name: '纽约', en: 'New York', region: '美国', gpsLat: 40.71, gpsLon: -74.0 });
		expect(rec.en).toBe('New York');
		const p = { id: 'x', name: 'x', date: '2026-12-10', time: '13:37:00', zone: '-05:00', place: rec };
		setLang('en');
		expect(placeName(rec)).toBe('New York');
		expect(profileSummary(p)).toBe('2026-12-10 13:37 · New York');
		expect(placeName({ name: '老家' })).toBe('老家');
		setLang('zh');
		expect(profileSummary(p)).toBe('2026-12-10 13:37 · 纽约');
	});
	test('在 3D 页改了地名:原来那座城的英文名不跟着留下;地名没变则保留', ()=>{
		const p = { id: 'x', name: 'x', date: '2026-12-10', time: '13:37:00', zone: '-05:00', zoneAuto: false, place: placeRecord({ name: '纽约', en: 'New York', gpsLat: 40.71, gpsLon: -74.0 }) };
		const f = profileToFields(p);
		expect(profileFromFields(f, p).place.en).toBe('New York');
		const g = { ...f, pos: { ...(f.pos || {}), value: '我家' } };
		expect(profileFromFields(g, p).place.en).toBeUndefined();
	});
});

describe('审查补的几处', ()=>{
	const { shiftProfileMonths, placeName } = require('../questProfile');
	const { skyStepArgs } = require('../questXrBridge');
	const DateTime = require('../../components/comp/DateTime').default;
	const P = (date)=>({ id: 'x', name: 'x', date, time: '12:00:00', zone: '+01:00', zoneAuto: false });
	test('按月 / 年挪进 1582 年 10 月跳过的十天:落到 15 日(与平面画面同口径),不出不存在的日期', ()=>{
		expect(shiftProfileMonths(P('1582-09-10'), 1).date).toBe('1582-10-15');
		expect(shiftProfileMonths(P('1581-10-10'), 12).date).toBe('1582-10-15');
		expect(shiftProfileMonths(P('1582-11-10'), -1).date).toBe('1582-10-15');
		expect(shiftProfileMonths(P('1582-09-04'), 1).date).toBe('1582-10-04');
	});
	const dt = (s)=>{
		const d = new DateTime();
		d.setZone('+08:00');
		const t = d.parse(s, 'YYYY-MM-DD HH:mm:ss');
		t.calcJdn();
		return t;
	};
	const apply = (base, args)=>{ const t = base.clone(); t.add(args[0], args[1]); return t.format('YYYY-MM-DD HH:mm:ss'); };
	test('天文馆按月 / 年挪:月末收在月末(不溢出到下月 1 日),换成整天数交给宿主;钟面时间不变', ()=>{
		const cases = [
			['2026-01-31 13:31:00', 1, 'm', '2026-02-28 13:31:00'],
			['2026-03-31 13:31:00', -1, 'm', '2026-02-28 13:31:00'],
			['2024-02-29 13:31:00', 1, 'y', '2025-02-28 13:31:00'],
			['2026-12-10 13:31:00', -1, 'y', '2025-12-10 13:31:00'],
			['1582-09-10 08:00:00', 1, 'm', '1582-10-15 08:00:00'],
		];
		cases.forEach(([from, n, unit, to])=>{
			const base = dt(from);
			const args = skyStepArgs(base, n, unit);
			expect(args[1]).toBe('d');
			expect(apply(base, args)).toBe(to);
		});
	});
	test('天文馆:日 / 时 / 分照原样;挪出可排年代就不动', ()=>{
		expect(skyStepArgs(dt('2026-12-10 13:31:00'), 1 / 6, 'h')).toEqual([1 / 6, 'h']);
		expect(skyStepArgs(dt('2026-12-10 13:31:00'), -1, 'd')).toEqual([-1, 'd']);
		expect(skyStepArgs(dt('2999-12-10 13:31:00'), 1, 'y')).toBeNull();
		expect(skyStepArgs(dt('2999-12-31 23:00:00'), 2, 'h')).toBeNull();
		expect(skyStepArgs(null, 1, 'd')).toEqual([1, 'd']);
	});
	test('旧存档没有英文地名:按名字 + 坐标在内置城市库里认出来;同名但坐标对不上(别处的同名地)不乱认', ()=>{
		setLang('en');
		expect(placeName({ name: '纽约', gpsLat: 40.71, gpsLon: -74.0 })).toBe('New York');
		expect(placeName({ name: '纽约', gpsLat: 10, gpsLon: 10 })).toBe('纽约');
		expect(placeName({ name: '北京', gpsLat: 39.9, gpsLon: 116.4 })).toBe('Beijing');
		setLang('zh');
		expect(placeName({ name: '纽约', gpsLat: 40.71, gpsLon: -74.0 })).toBe('纽约');
	});
});

test('放大镜贴图边长随镜面大小:小 / 中 1024,大 1536,特大 1792;封顶 2048', ()=>{
	const { lensRtSize, LENS_SIZES: S } = require('../xr/lensPref');
	expect(S.map((x)=>lensRtSize(x.factor))).toEqual([1024, 1024, 1536, 1792]);
	expect(lensRtSize(5)).toBe(2048);
	expect(lensRtSize(NaN)).toBe(1024);
});
