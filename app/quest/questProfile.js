// 头显版「命盘」:用户在头显里录的一组时间地点(纯数据,可存可传)与桌面版 fields 之间的换算,
// 以及离线地名查找。所有计算服务入参都由 fields 经桌面版 fieldsToParams 得出 —— 头显版不自造请求体。
import DateTime from '../components/comp/DateTime';
import { newEmptyFields } from '../models/astro/fields';
import { resolvePlaceOffline } from '../utils/aiTools/normalize/place';
import { geoPairToRecordFields } from '../utils/aiTools/normalize/geoCompass';
import { resolveZone } from '../utils/aiTools/normalize/zone';
import { parseDateParts, formatSignedDate, civilDateStrOfMs, civilShiftDateTimeStr } from '../utils/dateStrSafe';
import { civilYmdExists } from '../utils/civilCalendar';
import { safeLocalStorageGet, safeLocalStorageSet } from '../utils/safeStorage';
import './questStorageKeys';
import CITIES from '../data/cities.json';   // 内置小城市库(地名解析本就静态引入它):给旧存档补英文地名
import { L } from './questI18n';

// 头显版星历覆盖的年代(引擎包只带这段;见头显版仓库 config/quest_release.json)
export const QUEST_YEAR_MIN = 1200;
export const QUEST_YEAR_MAX = 2999;

export const ZONE_RE = /^[+-](0\d|1[0-4]):[0-5]\d$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;

const pad = (n, w = 2)=>`${Math.abs(n)}`.padStart(w, '0');

// 首次打开的缺省:此刻、本机时区、北京
export const DEFAULT_PLACE = { name: '北京', en: 'Beijing', region: '中国', gpsLat: 39.9042, gpsLon: 116.4074 };

export function zoneOfDate(date){
	const off = -date.getTimezoneOffset();
	return `${off >= 0 ? '+' : '-'}${pad(Math.trunc(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`;
}

export function placeRecord(place){
	const geo = geoPairToRecordFields(place.gpsLat, place.gpsLon);
	if(!geo){
		return null;
	}
	const rec = { name: place.name || '', region: place.region || '', ...geo };
	if(place.en && place.en !== rec.name){ rec.en = `${place.en}`; }   // 城市库的英文名:英文界面显示它(见 placeName)
	return rec;
}

// 地点的显示名:英文界面有英文名就用英文名(城市库里有),否则原名(用户自己写的地名照原样)。
// 存英文名之前存下的地点没有 en:按名字 + 坐标(0.3° 以内)在内置小城市库里认一次,认得出就用库里的英文名
export function placeName(place){
	if(!place){
		return '';
	}
	return L(place.name || '', place.en || cityEnglishName(place) || place.name || '');
}

function cityEnglishName(place){
	const la = Number(place.gpsLat);
	const lo = Number(place.gpsLon);
	if(!place.name || !Number.isFinite(la) || !Number.isFinite(lo) || !Array.isArray(CITIES)){
		return '';
	}
	const c = CITIES.find((x)=>x && x.name === place.name && Math.abs(Number(x.lat) - la) <= 0.3 && Math.abs(Number(x.lng) - lo) <= 0.3);
	return (c && c.en) || '';
}

function zoneMinutes(zone){
	const m = /^([+-])(\d\d):(\d\d)$/.exec(zone || '');
	return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
}

// 同一时刻在某个固定时区下的钟面日期与时间
export function clockIn(zone, now){
	const ms = now.getTime() + zoneMinutes(zone) * 60000;
	const t = new Date(ms);
	return {
		date: civilDateStrOfMs(ms),
		time: `${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}:${pad(t.getUTCSeconds())}`,
	};
}

// 「此刻」:这一时刻在给定地点的钟面时间 —— 时区跟地点走,不会出现「北京的地点配本机时区」这种对不上的盘。
// 缺省地点北京;想用头显所在城市走 deviceNowProfile。
export function nowProfile(now = new Date(), place = DEFAULT_PLACE, zone = null){
	const rec = placeRecord(place);
	const utcDate = civilDateStrOfMs(now.getTime());
	const z = zone || zoneForPlace(rec, utcDate) || '+08:00';
	return { id: 'now', name: L('此刻', 'Now'), ...clockIn(z, now), zone: z, zoneAuto: true, place: rec };
}

export function systemZoneName(){
	try{
		return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
	}catch(e){
		return null;
	}
}

// 头显所在的城市:按系统时区名(如 Asia/Shanghai、America/New_York)在内置城市库里找同名城市,
// 且该城市此刻的时区与系统一致才采用;找不到给 null
async function deviceCity(now, tz){
	const city = tz && tz.indexOf('/') > 0 ? tz.split('/').pop().replace(/_/g, ' ') : null;
	if(!city){
		return null;
	}
	const here = zoneOfDate(now);
	try{
		const list = await searchPlaces(city, { date: clockIn(here, now).date, limit: 5 });
		return list.find((c)=>c.zone === here) || null;
	}catch(e){
		return null;
	}
}

// 找到过的城市记着(键 questStorageKeys):查城市要把四兆的城市库整个载进来,每次开机都查一遍不值得。
// 换了时区名、或那座城市此刻的时区已和系统对不上(夏令时改制之类),就当没记过
export const HOME_KEY = 'horosa.quest.home.v1';
export function homeNowProfile(now = new Date(), tz = systemZoneName()){
	let memo = null;
	try{ memo = JSON.parse(safeLocalStorageGet(HOME_KEY) || 'null'); }catch(e){ /* 坏的当没有 */ }
	const place = memo && memo.tz === tz && placeRecord(memo.place || {});
	const here = zoneOfDate(now);
	return place && zoneForPlace(place, clockIn(here, now).date) === here ? nowProfile(now, memo.place, here) : null;
}

// 头显所在城市的「此刻」;不知道在哪座城市就退回北京(时间随之换成北京钟面)
export async function deviceNowProfile(now = new Date(), tzName = null){
	const tz = tzName || systemZoneName();
	const known = homeNowProfile(now, tz);
	if(known){
		return known;
	}
	const hit = await deviceCity(now, tz);
	if(!hit){
		return nowProfile(now);
	}
	const { name, en, region, gpsLat, gpsLon } = hit;
	safeLocalStorageSet(HOME_KEY, JSON.stringify({ tz, place: { name, en, region, gpsLat, gpsLon } }));
	return nowProfile(now, hit, zoneOfDate(now));
}

// 1582 年及以前按儒略历(四年一闰),以后按格里历 —— 与计算服务的历法换算同一分界
export function isLeapYear(y){
	if(y <= 1582){
		return y % 4 === 0;
	}
	return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

// 校验一份命盘;返回 { ok, errors: { 字段: 说明 } }。说明直接给界面用。
export function validateProfile(p){
	const errors = {};
	// 只认规范写法(年-月-日,月日补零):日期框给出的就是这个形状,别的写法(斜杠、带时刻)不进命盘
	const raw = (p && p.date) || '';
	const d = parseDateParts(raw);
	if(!d || formatSignedDate(d.year, d.month, d.day) !== raw){
		errors.date = L('日期写成 年-月-日,例如 1990-06-15', 'Enter the date as YYYY-MM-DD, e.g. 1990-06-15');
	}else{
		const y = d.year;
		const m = d.month;
		const day = d.day;
		const probe = new Date(Date.UTC(2000, m - 1, day));
		if(m < 1 || m > 12 || day < 1 || probe.getUTCMonth() !== m - 1){
			errors.date = L('这一天不存在', 'This date doesn’t exist');
		}else if(y < QUEST_YEAR_MIN || y > QUEST_YEAR_MAX){
			errors.date = L(`头显版可排 ${QUEST_YEAR_MIN}–${QUEST_YEAR_MAX} 年`, `Years ${QUEST_YEAR_MIN}–${QUEST_YEAR_MAX} are supported`);
		}else if(m === 2 && day === 29 && !isLeapYear(y)){
			errors.date = L(`${y} 年没有 2 月 29 日`, `${y} has no February 29`);
		}else if(y === 1582 && m === 10 && day >= 5 && day <= 14){
			errors.date = L('1582 年 10 月 5–14 日在改历时被跳过,这几天不存在', 'October 5–14, 1582 were skipped by the calendar reform and don’t exist');
		}
	}
	if(!TIME_RE.test((p && p.time) || '')){
		errors.time = L('时间写成 时:分 或 时:分:秒,24 小时制', 'Enter the time as HH:MM or HH:MM:SS (24-hour)');
	}
	if(!ZONE_RE.test((p && p.zone) || '')){
		errors.zone = L('时区写成 +08:00 这样的形式', 'Enter the time zone like +08:00');
	}
	if(!(p && p.place && Number.isFinite(Number(p.place.gpsLat)) && Number.isFinite(Number(p.place.gpsLon)))){
		errors.place = L('先选一个地点', 'Choose a place first');
	}
	return { ok: Object.keys(errors).length === 0, errors };
}

export function normalizeTime(t){
	const m = TIME_RE.exec(`${t || ''}`.trim());
	if(!m){
		return t;
	}
	return `${m[1]}:${m[2]}:${m[3] || '00'}`;
}

// 命盘 → 桌面版 fields(其余各键保持新盘缺省,与桌面版「新命盘」同一出处)
export function profileToFields(p){
	const fields = newEmptyFields();
	const dt = new DateTime();
	dt.setZone(p.zone);
	const t = dt.parse(`${p.date} ${normalizeTime(p.time)}`, 'YYYY-MM-DD HH:mm:ss');
	const set = (k, v)=>{
		fields[k] = { ...(fields[k] || { name: [k] }), value: v };
	};
	set('date', t);
	set('time', t.clone());
	set('ad', t.ad);
	set('zone', p.zone);
	set('lat', p.place.lat);
	set('lon', p.place.lon);
	set('gpsLat', p.place.gpsLat);
	set('gpsLon', p.place.gpsLon);
	set('name', p.name || null);
	set('pos', p.place.name || null);
	return fields;
}

// 3D 页回写(改时间 / 地点 / 宫制等)→ 新命盘;只取命盘自己的几项,其余随 fields 走
export function profileFromFields(fields, base){
	const v = (k)=>(fields[k] ? fields[k].value : undefined);
	const tm = v('date');
	const p = { ...(base || {}) };
	if(tm && tm.format){
		p.date = tm.format('YYYY-MM-DD');
		p.time = (v('time') && v('time').format ? v('time') : tm).format('HH:mm:ss');
	}
	if(v('zone')){
		p.zone = v('zone');
	}
	if(Number.isFinite(Number(v('gpsLat'))) && Number.isFinite(Number(v('gpsLon')))){
		const name = v('pos') || (p.place && p.place.name) || '';
		const prev = p.place || {};
		p.place = {
			...prev,
			name,
			lat: v('lat'),
			lon: v('lon'),
			gpsLat: Number(v('gpsLat')),
			gpsLon: Number(v('gpsLon')),
		};
		if(prev.name !== name){ delete p.place.en; }   // 换了地名:原来那座城的英文名不再对应
	}
	return p;
}

// 离线地名查找:返回带经纬度字符串与该日期时区的候选(最多 limit 个)
export async function searchPlaces(query, { date, limit = 8 } = {}){
	const res = await resolvePlaceOffline(query, { dateStr: date, limit });
	const list = (res.candidates || []).map((c)=>{
		const rec = placeRecord(c);
		if(!rec){
			return null;
		}
		const z = resolveZone({ gpsLat: c.gpsLat, gpsLon: c.gpsLon, dateStr: date });
		return { ...rec, en: c.en || '', zone: z.zone || null };
	}).filter(Boolean);
	return list;
}

export function zoneForPlace(place, date){
	if(!place){
		return null;
	}
	const z = resolveZone({ gpsLat: place.gpsLat, gpsLon: place.gpsLon, dateStr: date });
	return z.zone || null;
}

// 显示用的命盘名:「此刻」那一盘按当前界面语言叫(它的名字是生成时的语言),其余用用户起的名字,没名字 = 未命名
export function profileDisplayName(p){
	if(p && p.id === 'now'){
		return L('此刻', 'Now');
	}
	return (p && p.name) || L('未命名', 'Untitled');
}

// 显示用:「1990-06-15 08:30 · 北京」
export function profileSummary(p){
	if(!p){
		return '';
	}
	const t = `${p.time || ''}`.slice(0, 5);
	const place = p.place && p.place.name ? ` · ${placeName(p.place)}` : '';
	return `${p.date || ''} ${t}${place}`.trim();
}

// 3D 页 onChange 回写 → 新 fields(桌面版 pages/index.js changeCond 中 3D 页会用到的那几项,同口径):
// 时间(tm/ad/zone)、宫制、黄道 / 恒星黄道、经纬度、地名、南半球盘。其余键保持原值。
export function patchFields(fields, values){
	const flds = { ...fields };
	const set = (k, v)=>{
		flds[k] = { ...(flds[k] || { name: [k] }), value: v };
	};
	if(values.tm !== undefined && values.tm !== null){
		const birth = values.tm;
		set('date', birth.clone());
		set('time', birth.clone());
		set('ad', birth.ad);
		set('zone', birth.zone || (flds.zone && flds.zone.value) || '+08:00');
	}
	if(values.hsys !== undefined && values.hsys !== null){
		set('hsys', values.hsys);
	}
	if(values.zodiacal !== undefined && values.zodiacal !== null){
		set('zodiacal', values.zodiacal);
	}
	if(values.siderealAyanamsa !== undefined && values.siderealAyanamsa !== null){
		set('siderealAyanamsa', values.siderealAyanamsa);
	}
	if(values.lon !== undefined && values.lon !== null){
		set('lon', values.lon);
		set('lat', values.lat);
		set('gpsLon', values.gpsLon);
		set('gpsLat', values.gpsLat);
	}
	if(values.pos !== undefined){
		set('pos', `${values.pos || ''}`);
	}
	if(values.southchart !== undefined && values.southchart !== null){
		set('southchart', values.southchart);
	}
	if(flds.lat && typeof flds.lat.value === 'string' && flds.lat.value.toLowerCase().indexOf('n') >= 0){
		set('southchart', 0);
	}
	return flds;
}

// 沉浸面板里的「−1年 / −1月 / −1日 / +1时 / −10分 …」:命盘钟面时间前后挪(墙钟挪,跨夏令时也保持钟面时刻);
// 年 / 月按日历挪(1 月 31 日 +1 月 = 2 月末日,不溢到 3 月),日 / 时 / 分按毫秒挪。
// 时区按地点自动时跟着新日期重推(夏令时随日期变)。挪出头显版可排年代就原样不动。
// label 是取值器:按当前界面语言给;back / fwd 两组按同一单位上下对齐(面板「往前」「往后」两行)
export const TIME_STEPS = [
	{ id: 'time:-1y', get label(){ return L('−1年', '−1 yr'); }, months: -12 },
	{ id: 'time:-1mo', get label(){ return L('−1月', '−1 mo'); }, months: -1 },
	{ id: 'time:-1d', get label(){ return L('−1日', '−1 d'); }, ms: -86400000 },
	{ id: 'time:-1h', get label(){ return L('−1时', '−1 h'); }, ms: -3600000 },
	{ id: 'time:-10m', get label(){ return L('−10分', '−10 min'); }, ms: -600000 },
	{ id: 'time:+1y', get label(){ return L('+1年', '+1 yr'); }, months: 12 },
	{ id: 'time:+1mo', get label(){ return L('+1月', '+1 mo'); }, months: 1 },
	{ id: 'time:+1d', get label(){ return L('+1日', '+1 d'); }, ms: 86400000 },
	{ id: 'time:+1h', get label(){ return L('+1时', '+1 h'); }, ms: 3600000 },
	{ id: 'time:+10m', get label(){ return L('+10分', '+10 min'); }, ms: 600000 },
];

// 按一步挪命盘时间(年 / 月走日历,其余走毫秒)
export function stepProfileTime(p, step){
	if(!step){
		return p;
	}
	return Number.isFinite(step.months) ? shiftProfileMonths(p, step.months) : shiftProfileTime(p, step.ms);
}

function withAutoZone(p, next){
	if(p.zoneAuto !== false && p.place){
		const z = zoneForPlace(p.place, next.date);
		if(z){ next.zone = z; }
	}
	return next;
}

// 命盘日期按日历挪 n 个月(钟面时刻不动);目标月没有这一天就取该月末日
export function shiftProfileMonths(p, n){
	const d = p && Number.isFinite(n) ? parseDateParts(p.date) : null;
	if(!d){
		return p;
	}
	const idx = d.year * 12 + (d.month - 1) + Math.trunc(n);
	const year = Math.floor(idx / 12);
	const month = idx - year * 12 + 1;
	if(year < QUEST_YEAR_MIN || year > QUEST_YEAR_MAX){
		return p;
	}
	let day = d.day;
	while(day > 28 && !civilYmdExists(year, month, day)){
		day -= 1;   // 月末:1 月 31 日 +1 月 = 2 月末
	}
	// 儒略 → 格里改历跳过的 1582-10-05 ~ 14:落到 15 日(与平面画面 DateTime.addCalendar 同口径)
	while(day < 31 && !civilYmdExists(year, month, day)){
		day += 1;
	}
	return withAutoZone(p, { ...p, date: formatSignedDate(year, month, day), time: normalizeTime(p.time) });
}

export function shiftProfileTime(p, ms){
	if(!p || !Number.isFinite(ms)){
		return p;
	}
	const out = civilShiftDateTimeStr(`${p.date} ${normalizeTime(p.time)}`, ms);
	if(!out){
		return p;
	}
	const [date, time] = out.split(' ');
	const d = parseDateParts(date);
	if(!d || d.year < QUEST_YEAR_MIN || d.year > QUEST_YEAR_MAX){
		return p;
	}
	return withAutoZone(p, { ...p, date, time });
}
