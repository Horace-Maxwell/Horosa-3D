// 头显版「命盘」:用户在头显里录的一组时间地点(纯数据,可存可传)与桌面版 fields 之间的换算,
// 以及离线地名查找。所有计算服务入参都由 fields 经桌面版 fieldsToParams 得出 —— 头显版不自造请求体。
import DateTime from '../components/comp/DateTime';
import { newEmptyFields } from '../models/astro/fields';
import { geoPairToRecordFields } from '../utils/aiTools/normalize/geoCompass';
import { FALLBACK_ZONE } from '../utils/aiTools/normalize/zone';
import { ianaTimezoneAt, offsetForZoneAtDate, unifyCnZone, zoneFollowingDate } from '../utils/timezone';
import { isNewChartSeedKey } from '../utils/newChartSeeds';
import { parseDateParts, formatSignedDate, civilDateStrOfMs, civilShiftDateTimeStr, civilWallMsOfStr } from '../utils/dateStrSafe';
import { civilYmdExists } from '../utils/civilCalendar';
import { safeLocalStorageGet, safeLocalStorageSet } from '../utils/safeStorage';
import './questStorageKeys';
import { chartPrefs } from './chartPrefs';
import CITIES from '../data/cities.json';   // 内置小城市库(地名解析本就静态引入它):给旧存档补英文地名
import CITY_TRAD_SIMP from '../data/cityTradSimpMap.json';
import { searchCitiesScored, enrichCity, foldAscii } from '../components/amap/cityMatch';
import { pacer, loadCities as loadLibrary } from './cityLibrary';
import { L } from './questI18n';

// 头显版星历覆盖的年代(引擎包只带这段;见头显版仓库 config/quest_release.json)
export const QUEST_YEAR_MIN = 1200;
export const QUEST_YEAR_MAX = 2999;
// 星历从世界时 1200 年 1 月 1 日起:东边的时区这一天开头还没进星历,排不出来 —— 一律从 2 日起
export const QUEST_DATE_MIN = `${QUEST_YEAR_MIN}-01-02`;
const dateInRange = (date)=>{ const d = parseDateParts(date); return !!d && d.year >= QUEST_YEAR_MIN && d.year <= QUEST_YEAR_MAX && (d.year > QUEST_YEAR_MIN || date >= QUEST_DATE_MIN); };
// 桌面版的 DateTime 在不在头显版排得了的年代里
export const momentInRange = (t)=>{
	const y = t ? Number(t.year) * (Number(t.ad) === -1 ? -1 : 1) : NaN;
	return y >= QUEST_YEAR_MIN && y <= QUEST_YEAR_MAX && (y > QUEST_YEAR_MIN || t.format('YYYY-MM-DD') >= QUEST_DATE_MIN);
};
export const yearLimitText = ()=>L(`头显版可看 ${QUEST_YEAR_MIN}–${QUEST_YEAR_MAX} 年`, `Years ${QUEST_YEAR_MIN}–${QUEST_YEAR_MAX} are supported`);

// 到 ±15 时:用标准时间以前按当地平太阳时算,日期变更线两边的老地方差得最多(马尼拉 1844 年以前 −15:56,朱诺 1867 年以前 +15:02)
export const ZONE_RE = /^[+-](0\d|1[0-5]):[0-5]\d$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;

const pad = (n, w = 2)=>`${Math.abs(n)}`.padStart(w, '0');

// 首次打开的缺省:此刻、本机时区、北京
export const DEFAULT_PLACE = { name: '北京', en: 'Beijing', region: '中国', gpsLat: 39.9042, gpsLon: 116.4074 };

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

// 「此刻」那一盘记着自己是哪一刻:挪过时间以后就不能再叫「此刻」
const stampOf = (p)=>`${p.date} ${normalizeTime(p.time)} ${p.zone}`;
const isStillNow = (p)=>p.id === 'now' && (!p.stamp || p.stamp === stampOf(p));
export const NOW_NAMES = ['此刻', 'Now'];
const dayShift = (now, days)=>civilDateStrOfMs(now.getTime() + days * 86400000);
// 这一刻在这个地方的钟面与时区。时区是按当地日期定的(一天一个),钟面又要靠时区换算:夏令时换的那一两天,
// 拿世界时的日期去问会差一小时。先按换之前的算,那一天的时区对不上再按那一天的重算;怎么算都对不上(换的当天零点前后)用换之前的 —— 那时确实还没换
function clockAt(place, now){
	const zoneOn = (date)=>zoneForPlace(place, date) || FALLBACK_ZONE, before = zoneOn(dayShift(now, -1)), at = clockIn(before, now), zone = zoneOn(at.date);
	if(zone === before){ return { ...at, zone }; }
	const then = clockIn(zone, now);
	return zoneOn(then.date) === zone ? { ...then, zone } : { ...at, zone: before };
}
// 「此刻」:这一时刻在给定地点的钟面时间 —— 时区跟地点走,不会出现「北京的地点配本机时区」这种对不上的盘;zone = 手动的时区,照它换算。
// 缺省地点北京;想用头显所在城市走 deviceNowProfile。
export function nowProfile(now = new Date(), place = DEFAULT_PLACE, zone = null){
	const rec = placeRecord(place);
	const at = zone ? { ...clockIn(zone, now), zone } : clockAt(rec, now);
	return { id: 'now', name: L(...NOW_NAMES), date: at.date, time: at.time, zone: at.zone, zoneAuto: true, place: rec, stamp: stampOf(at) };
}

// 某处钟面上的这一刻,在另一个地方是哪个时区(夏令时按那边那一刻算)
export function zoneAcross({ date, time, zone }, place){
	const ms = civilWallMsOfStr(`${date} ${normalizeTime(time)}`) - zoneMinutes(zone) * 60000;
	return Number.isFinite(ms) ? clockAt(placeRecord(place), new Date(ms)).zone : zoneForPlace(place, date);
}

export function systemZoneName(){
	try{
		return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
	}catch(e){
		return null;
	}
}

// 系统报的时区名与按坐标查出来的常不是一个写法:改过名的(Calcutta / Kolkata,Kiev / Kyiv)、并掉的、只写国名的旧名,
// 还有几个太小、库里没有城市的,归到钟面一样的邻近大区。键是按坐标查出来的写法,值里几个名字都算它
const ZONE_ALSO = {
	'Asia/Kolkata': 'Asia/Calcutta', 'Asia/Kathmandu': 'Asia/Katmandu', 'Asia/Yangon': 'Asia/Rangoon Indian/Cocos', 'Asia/Ho_Chi_Minh': 'Asia/Saigon', 'Asia/Dhaka': 'Asia/Dacca', 'Asia/Thimphu': 'Asia/Thimbu',
	'Asia/Ashgabat': 'Asia/Ashkhabad', 'Asia/Makassar': 'Asia/Ujung_Pandang', 'Asia/Ulaanbaatar': 'Asia/Ulan_Bator', 'Asia/Macau': 'Asia/Macao', 'Asia/Shanghai': 'Asia/Chongqing Asia/Chungking Asia/Harbin PRC', 'Asia/Urumqi': 'Asia/Kashgar',
	'Asia/Jerusalem': 'Asia/Tel_Aviv Israel', 'Asia/Nicosia': 'Europe/Nicosia', 'Asia/Riyadh': 'Antarctica/Syowa', 'Asia/Bangkok': 'Indian/Christmas', 'Asia/Hong_Kong': 'Hongkong', 'Asia/Tehran': 'Iran', 'Asia/Tokyo': 'Japan', 'Asia/Taipei': 'ROC', 'Asia/Seoul': 'ROK', 'Asia/Yakutsk': 'Asia/Khandyga', 'Asia/Magadan': 'Asia/Srednekolymsk', 'Asia/Singapore': 'Singapore',
	'Europe/Kiev': 'Europe/Kyiv', 'Europe/Istanbul': 'Asia/Istanbul Turkey', 'Europe/London': 'Europe/Belfast GB GB-Eire', 'Europe/Dublin': 'Eire', 'Europe/Chisinau': 'Europe/Tiraspol', 'Europe/Rome': 'Europe/Vatican', 'Europe/Zurich': 'Europe/Busingen', 'Europe/Oslo': 'Arctic/Longyearbyen Atlantic/Jan_Mayen',
	'Europe/Warsaw': 'Poland', 'Europe/Lisbon': 'Portugal WET', 'Europe/Moscow': 'W-SU', 'Europe/Brussels': 'CET MET', 'Europe/Athens': 'EET', 'Atlantic/Faroe': 'Atlantic/Faeroe', 'Atlantic/Reykjavik': 'Iceland', 'Indian/Maldives': 'Indian/Kerguelen',
	'Africa/Asmara': 'Africa/Asmera', 'Africa/Bamako': 'Africa/Timbuktu', 'Africa/Abidjan': 'Atlantic/St_Helena', 'Africa/Cairo': 'Egypt', 'Africa/Tripoli': 'Libya',
	'America/Argentina/Buenos_Aires': 'America/Buenos_Aires', 'America/Argentina/Catamarca': 'America/Catamarca America/Argentina/ComodRivadavia', 'America/Argentina/Cordoba': 'America/Cordoba America/Rosario', 'America/Argentina/Jujuy': 'America/Jujuy', 'America/Argentina/Mendoza': 'America/Mendoza',
	'America/Indiana/Indianapolis': 'America/Indianapolis America/Fort_Wayne US/East-Indiana America/Indiana/Marengo America/Indiana/Petersburg America/Indiana/Vevay America/Indiana/Winamac', 'America/Kentucky/Louisville': 'America/Louisville America/Kentucky/Monticello',
	'America/North_Dakota/New_Salem': 'America/North_Dakota/Beulah America/North_Dakota/Center', 'America/Chicago': 'US/Central America/Indiana/Knox America/Indiana/Tell_City America/Knox_IN US/Indiana-Starke', 'America/New_York': 'US/Eastern', 'America/Denver': 'US/Mountain America/Shiprock Navajo',
	'America/Los_Angeles': 'US/Pacific', 'America/Phoenix': 'US/Arizona America/Creston MST', 'America/Anchorage': 'US/Alaska America/Metlakatla America/Nome America/Yakutat', 'America/Detroit': 'US/Michigan', 'Pacific/Honolulu': 'US/Hawaii Pacific/Johnston HST',
	'America/Toronto': 'America/Montreal America/Nipigon America/Iqaluit America/Pangnirtung Canada/Eastern', 'America/Winnipeg': 'America/Rainy_River America/Rankin_Inlet America/Resolute Canada/Central', 'America/Edmonton': 'Canada/Mountain', 'America/Vancouver': 'Canada/Pacific', 'America/Halifax': 'America/Goose_Bay America/Thule Canada/Atlantic', 'America/Yellowknife': 'America/Cambridge_Bay America/Inuvik', 'America/Dawson_Creek': 'America/Fort_Nelson', 'America/St_Johns': 'Canada/Newfoundland', 'America/Regina': 'America/Swift_Current Canada/Saskatchewan', 'America/Whitehorse': 'America/Dawson Canada/Yukon',
	'America/Mexico_City': 'Mexico/General', 'America/Mazatlan': 'Mexico/BajaSur', 'America/Tijuana': 'America/Ensenada America/Santa_Isabel Mexico/BajaNorte', 'America/Ojinaga': 'America/Ciudad_Juarez', 'America/Santiago': 'America/Coyhaique Chile/Continental', 'America/Sao_Paulo': 'Brazil/East', 'America/Manaus': 'Brazil/West', 'America/Rio_Branco': 'America/Porto_Acre Brazil/Acre',
	'America/Havana': 'Cuba', 'America/Jamaica': 'Jamaica', 'America/Panama': 'America/Atikokan America/Coral_Harbour EST', 'America/Puerto_Rico': 'America/Blanc-Sablon', 'America/St_Thomas': 'America/Virgin', 'America/Antigua': 'America/Anguilla America/Montserrat', 'America/Lower_Princes': 'America/Marigot America/St_Barthelemy', 'America/St_Vincent': 'America/Grenada', 'America/Caracas': 'America/Kralendijk', 'America/Godthab': 'America/Nuuk',
	'Australia/Sydney': 'Australia/ACT Australia/Canberra Australia/NSW', 'Australia/Hobart': 'Australia/Currie Australia/Tasmania', 'Australia/Darwin': 'Australia/North', 'Australia/Brisbane': 'Australia/Lindeman Australia/Queensland', 'Australia/Adelaide': 'Australia/South', 'Australia/Melbourne': 'Australia/Victoria', 'Australia/Perth': 'Australia/West', 'Australia/Broken_Hill': 'Australia/Yancowinna',
	'Pacific/Auckland': 'Antarctica/McMurdo Antarctica/South_Pole NZ', 'Pacific/Port_Moresby': 'Antarctica/DumontDUrville', 'Pacific/Chuuk': 'Pacific/Truk Pacific/Yap', 'Pacific/Pohnpei': 'Pacific/Ponape', 'Pacific/Kwajalein': 'Kwajalein', 'Pacific/Majuro': 'Pacific/Wake', 'Pacific/Tarawa': 'Pacific/Wallis', 'Pacific/Apia': 'Pacific/Midway Pacific/Pago_Pago Pacific/Samoa US/Samoa',
};
let zoneNames = null;
function oneZone(tz){
	if(!zoneNames){ zoneNames = {}; Object.keys(ZONE_ALSO).forEach((k)=>ZONE_ALSO[k].split(' ').forEach((also)=>{ zoneNames[also] = k; })); }
	return zoneNames[tz] || tz;
}

// 头显所在的城市:系统只报时区名(如 Asia/Shanghai、America/New_York)。取这个时区里与它同名的那座;没有同名的(Asia/Calcutta 改了名,
// Atlantic/Canary 不是城市名)按改过的名字找,再不行取人口最多的一座(大库按人口排)。一座都没有给 null
let looked = null;      // 这次打开找过的:{ tz, place },没找到也记着,不再从头扫一遍
async function deviceCity(tz){
	if(looked && looked.tz === tz){ return looked.place; }
	const zone = oneZone(tz);
	if(!tz || (zone === tz && (tz.indexOf('/') < 0 || tz.startsWith('Etc/')))){ return null; }
	const names = [tz, zone].map((x)=>plainWords(x.split('/').pop().toLowerCase())), pace = pacer(SCAN_MS), today = civilDateStrOfMs(Date.now());
	let renamed = null, largest = null, big = [];
	const look = async (list)=>{
		for(let i = 0; i < list.length; i += 1){
			if(!(i % BLOCK) && pace.due()){ await pace.rest(); }
			const c = list[i], lat = c.y !== undefined ? c.y : c.lat, lon = c.x !== undefined ? c.x : c.lng;
			if(oneZone(homeZone(lat, lon, c.r !== undefined ? c.r : c.region, today)) !== zone){ continue; }
			const w = keyed(c)._w, is = (n)=>w === n || w === `${n} city`;      // Ho_Chi_Minh → Ho Chi Minh City
			if(is(names[0])){ return c; }
			if(!renamed && is(names[1])){ renamed = c; }
			if(!largest){ largest = c; }
		}
		return null;
	};
	let hit = await look(CITIES);      // 小库里有同名的就不用载大库
	if(!hit){ big = await loadCities(); hit = await look(big) || renamed || largest; }
	const twin = hit && !HAN.test(hit._name) ? big.find((x)=>Math.abs(x.y - hit._lat) <= NEAR_DEG && Math.abs(x.x - hit._lng) <= NEAR_DEG && HAN.test(x.n) && sameCity(hit, keyed(x))) : null;      // 另有一条汉字名的:中文界面用它
	const place = hit ? placeOf(twin ? join(entry(hit), twin) : entry(hit)) : null;
	if(hit || big.length){ looked = { tz, place }; }
	return place;
}

// 找到过的城市记着(键 questStorageKeys):每次开机都找一遍不值得。换了时区名、或记着的那座不在这个时区里,就当没记过
export const HOME_KEY = 'horosa.quest.home.v1';
export function homeNowProfile(now = new Date(), tz = systemZoneName()){
	let memo = null;
	try{ memo = JSON.parse(safeLocalStorageGet(HOME_KEY) || 'null'); }catch(e){ /* 坏的当没有 */ }
	const place = memo && memo.tz === tz && placeRecord(memo.place || {});
	return place && oneZone(homeZone(place.gpsLat, place.gpsLon, place.region, civilDateStrOfMs(now.getTime()))) === oneZone(tz) ? nowProfile(now, memo.place) : null;
}

// 头显所在城市的「此刻」;不知道在哪座城市就退回北京(时间随之换成北京钟面)
export async function deviceNowProfile(now = new Date(), tzName = null){
	const tz = tzName || systemZoneName();
	const known = homeNowProfile(now, tz);
	if(known){
		return known;
	}
	const place = await deviceCity(tz).catch(()=>null);
	if(!place){
		return nowProfile(now);
	}
	safeLocalStorageSet(HOME_KEY, JSON.stringify({ tz, place }));
	return nowProfile(now, place);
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
		}else if(!dateInRange(raw)){
			errors.date = L(`最早排到 ${QUEST_YEAR_MIN} 年 1 月 2 日`, `The earliest date is January 2, ${QUEST_YEAR_MIN}`);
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
	regionOf(p.place);      // 用着的这一盘在哪个国家,记下来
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
	if(p.southchart && isSouthern(p.place)){ set('southchart', 1); }
	const { orbs, orbScale } = chartPrefs.get();      // 「样子」页改过的容许度:与宫制、黄道一样,上次亲手定的接着用
	if(orbs){ set('orbs', orbs); }
	if(orbScale){ set('orbScale', orbScale); }
	return fields;
}

// 南半球星座:天文星座(缺省)/ 涵义星座(全盘黄经转 180°)。只对南纬的盘有用,随盘记着(southchart: 1),与桌面版同
export const isSouthern = (place)=>!!place && Number(place.gpsLat) < 0;
export const sameReading = (a, b)=>!!(a && a.southchart) === !!(b && b.southchart);
export function withReading(p, on){
	const { southchart, ...rest } = p;      // eslint-disable-line no-unused-vars
	return on && isSouthern(p.place) ? { ...rest, southchart: 1 } : rest;
}

// 从城市库里选过的看天的地方(只记这次打开的):天空那边只留一个名字,起成盘时靠它把另一种语言的写法与所在地找回来
const spots = new Map();
const spotKey = (lat, lon)=>`${Math.round(Number(lat) * 1e4)},${Math.round(Number(lon) * 1e4)}`;      // 与选地点的弹窗同一种四舍五入:toFixed 碰上第五位是 5 的会差一格,就认不出是哪座城了
// 查到过、用过的地方在哪个国家(只记这次打开的):天空那边、3D 页交回来的地点只有坐标与地名,推时区还要知道国家。没有地名 = 手写的坐标,不去认
const regionAt = new Map();
function regionOf(place){
	const key = spotKey(place.gpsLat, place.gpsLon);
	if(!place.region){ return (place.name && regionAt.get(key)) || ''; }
	if(regionAt.size > 499){ regionAt.clear(); }
	regionAt.set(key, place.region);
	return place.region;
}
export function noteSpot(place){
	const rec = place && place.name ? placeRecord(place) : null;
	if(!rec){ return; }
	rec.region = regionOf(rec);
	if(spots.size > 99){ spots.clear(); }
	spots.set(spotKey(rec.gpsLat, rec.gpsLon), rec);
}
// 把一片天(桌面版 fields)起成的新盘:没存过、没名字。was = 起之前正看着的那一盘(看的若还是它的地点,地名照它的)
export function skyProfile(fields, id, was){
	const key = spotKey(fields.gpsLat && fields.gpsLat.value, fields.gpsLon && fields.gpsLon.value), mine = was && was.place, place = mine && spotKey(mine.gpsLat, mine.gpsLon) === key ? mine : spots.get(key);
	return profileFromFields(place ? { ...fields, pos: { ...fields.pos, value: place.name || '' } } : fields, { id, name: '', ...(place ? { place } : {}) });
}

// 换一盘、挪时间时字段从头建,宫制、黄道、主限法这些「最后一次亲手定的」从存储里读回来;存储满了没记住,就会退回出厂值:照正用着的那份接过来
export function keepSettings(fields, from){
	const next = { ...fields };
	Object.keys(from || {}).forEach((k)=>{ if((isNewChartSeedKey(k) || k === 'orbs' || k === 'orbScale') && from[k]){ next[k] = from[k]; } });
	return next;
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
		const prev = p.place || {};
		// 页面上的地名按界面语言写(见 panes/shownFields.js):交回来的是同一座城的英文名,就还用原来那个名字
		// 坐标换了而地名空着 = 手写的坐标:原来的地名不再对得上
		const moved = !!p.place && (Math.abs(Number(v('gpsLat')) - Number(prev.gpsLat)) > 1e-4 || Math.abs(Number(v('gpsLon')) - Number(prev.gpsLon)) > 1e-4);
		const said = v('pos') || (moved ? '' : prev.name) || '';
		const name = said && said === (prev.en || cityEnglishName(prev)) ? prev.name : said;      // 空着的不算:没存英文名的城,换成手写坐标时不能把旧地名认回来
		p.place = {
			...prev,
			name,
			lat: v('lat'),
			lon: v('lon'),
			gpsLat: Number(v('gpsLat')),
			gpsLon: Number(v('gpsLon')),
		};
		if(prev.name !== name){ delete p.place.en; delete p.place.region; }   // 换了地名:原来那座城的英文名与所在地不再对应
		const region = moved ? regionOf({ ...p.place, region: '' }) : '';
		if(region){ p.place.region = region; }      // 从城市库里选的:在哪个国家要跟着存,重开以后推时区还用得上
	}
	// 时区是不是跟着地点与日期走的:在这一页亲手写过时区(与地点对不上)= 不是。原来就是手写的、地点时区都没动 = 照旧
	const was = base || {}, place = was.place || {};
	const rezoned = p.zone !== was.zone || (p.place && (p.place.gpsLat !== place.gpsLat || p.place.gpsLon !== place.gpsLon));
	if(p.place && (rezoned || (was.zoneAuto !== false && p.date !== was.date))){ p.zoneAuto = zoneForPlace(p.place, p.date) === p.zone; }
	return followName(base, withReading(p, !!Number(v('southchart'))));
}

// —— 离线地名查找 ——
// 小库(大城市)随包,大库(五万条、四兆)第一次查才取。头显里是边画边查的:查、排、并、推时区都分段做,每段之间让出来,画面不停
const SCAN_STEP = 50;
const SCAN_MS = 1;        // 连着干这么久就让一让(毫秒)
const BLOCK = 250;        // 每看完这么多条数一次够不够
const ENOUGH = 40;        // 名字开头对得上的攒够这么多就不往后扫(大库按人口排,后面是更小的地方)
const NEAR_DEG = 0.25;
const loadCities = ()=>loadLibrary(SCAN_MS);
// 打开选地点那一页时先把大库取来、把检索用的字与地区名备好:第一个字母敲下去就查得快
export async function warmPlaces(){
	const pace = pacer(SCAN_MS);
	await scanCities('\u0000', pace);
	while(!fillCountries(pace.due)){ await pace.rest(); }
}

// 头显里的键盘只有字母、横线、空格,库里六百来个名字带着撇号、点、逗号、斜线(N'Djamena、St. Louis、Reggio nell'Emilia),
// 中国地名的拼音又不带空格:另按「只剩字母」比一遍。撇号去掉、别的记号当空格;St 与 Saint 算同一个词(Mt、Ft 要后面还有字:光敲两个字母多半是别的名字的开头)
const LONG = new Map([['st', 'saint'], ['ste', 'sainte'], ['mt', 'mount'], ['ft', 'fort']]);
const SHORT_WORD = /(^| )(st|ste|mt|ft)( |$)/;
const plainWords = (s)=>foldAscii(s).replace(/ħ/g, 'h').replace(/ə/g, 'a').replace(/['’‘ʻʼ`´]/g, '').replace(/[^a-z]+/g, ' ').trim().split(' ').map((w, i, all)=>((all.length > 1 || w === 'st') && LONG.get(w)) || w).join(' ');
// 补上检索用的字(只算一次):_w = 只剩字母的几个词,_k = 连起来,_q = 拼音(ü 写成 u)
function keyed(c){
	if(c._w === undefined){
		enrichCity(c);
		const clean = /^[a-z ]*$/.test(c._ea) && !SHORT_WORD.test(c._ea), w = clean ? c._ea : plainWords(c._e);
		c._k = clean ? c._eaf : w.replace(/ /g, '');
		c._q = c._pf.replace(/ü/g, 'u');
		c._w = w;
	}
	return c;
}
function typedKey(word){
	const w = HAN.test(word) ? '' : plainWords(word.toLowerCase()), k = w.replace(/ /g, '');
	return k ? { k, inside: w === k ? null : ` ${w}`, q: k.replace(/([ln])v/g, '$1u') } : null;      // lvliang = 吕梁
}
// 与城市检索同一套分数(0 正好是它、2 开头对得上、3 名字里有);undefined = 对不上
function looseScore(c, t){
	if(c._k === t.k || (c._q && c._q === t.q)){ return 0; }
	if(c._k.startsWith(t.k)){ return 2; }
	return (t.inside && ` ${c._w}`.indexOf(t.inside) >= 0) || (c._q && c._q.startsWith(t.q)) ? 3 : undefined;      // st lucie → Port Saint Lucie
}

// 查出来的按次序分格放好:名字正好对上的在前,其次大城市,再次按人口;放宽了才对上的排在同档后面,英文界面里只有汉字名的地方又在其后。
// 库本来就按次序扫,一格里不用再排
async function scanCities(word, pace){
	const typed = typedKey(word), slots = [];
	let strong = 0;
	const take = (part, major)=>{
		part.forEach(keyed);
		const score = new Map(searchCitiesScored(word, [part], CITY_TRAD_SIMP, BLOCK).map((h)=>[h.c, h.score]));
		if(!score.size && !typed){ return; }
		part.forEach((c)=>{
			const met = score.get(c), s = met === undefined && typed ? looseScore(c, typed) : met;
			if(s === undefined){ return; }
			if(met <= 2 && c._en){ strong += 1; }
			const rank = s === 0 ? 0 : (met !== undefined && major && s <= 2 ? 1 : 1 + s), at = (rank * 2 + (met === undefined ? 1 : 0)) * 4 + (major ? 0 : 2) + (c._en ? 0 : L(0, 1));
			(slots[at] = slots[at] || []).push(c);
		});
	};
	const walk = async (list, major)=>{
		for(let at = 0; at < list.length; at += SCAN_STEP){
			if(!(at % BLOCK) && strong >= ENOUGH){ return true; }
			if(pace.due() && await pace.rest()){ return false; }
			take(list.slice(at, at + SCAN_STEP), major);
		}
		return true;
	};
	if(!(await walk(CITIES, true))){ return null; }
	const big = await loadCities();
	strong = 0;
	return (await walk(big, false)) ? slots : null;
}

const HAN = /[㐀-鿿]/;
const BIG_KIND = /(特别行政区|城区|市)$/;
const latinKey = (c)=>foldAscii(c._e).replace(/[^a-z]/g, '');
// 大库里中国的地方常有两条:一条只有拼音写法(Shaoxing),一条只有汉字(绍兴市)。挨着又对得上的是同一座城
function sameCity(a, b){
	if(Math.abs(a._lat - b._lat) > NEAR_DEG || Math.abs(a._lng - b._lng) > NEAR_DEG){ return false; }
	if(a._name === b._name){ return true; }
	const ha = HAN.test(a._name), hb = HAN.test(b._name);
	if(ha && hb){ return a._name.replace(BIG_KIND, '') === b._name.replace(BIG_KIND, ''); }
	const zh = ha ? a : b, en = latinKey(ha ? b : a);
	return ha === hb ? latinKey(a) === en : !!en && (zh._q.startsWith(en) || latinKey(zh) === en);
}
const entry = (c)=>({ c, name: c._name, en: c._en, region: c._region, p: c.p });
function join(was, c){
	if(!HAN.test(was.name) && HAN.test(c._name)){ Object.assign(was, { name: c._name, region: c._region, en: was.en || c._en }); }
	if(!was.en && c._en){ was.en = c._en; }
	return was;
}
const placeOf = (k)=>({ name: k.name, en: k.en || pinyinName(k.name, k.p), region: k.region, gpsLat: k.c._lat, gpsLon: k.c._lng });
// 同一座城并成一条,只留前 limit 座;后面的还要看完:可能是前面哪一座的另一种写法。换了词给 null
async function distinct(slots, limit, pace){
	const kept = [];
	for(const slot of slots){
		for(let i = 0; slot && i < slot.length; i += 1){
			if(!(i % SCAN_STEP) && pace.due() && await pace.rest()){ return null; }
			const c = slot[i], was = kept.find((k)=>sameCity(k.c, c));
			if(was){ join(was, c); }else if(kept.length < limit){ kept.push(entry(c)); }
		}
	}
	return kept;
}
// 「辽宁朝阳」这样地区连着城市写的:后几个字当城市查,前面的字要在它的所在地或名字里。换了词给 null
async function regionCity(word, limit, pace){
	const big = await loadCities();
	for(let n = 2; n <= Math.min(4, word.length - 1); n += 1){
		const tail = word.slice(-n), head = word.slice(0, -n), low = head.toLowerCase(), hits = [];
		let strong = 0;
		for(const list of [CITIES, big]){
			for(let at = 0; at < list.length && strong < 40 && hits.length < 120; at += SCAN_STEP){
				if(pace.due() && await pace.rest()){ return null; }
				const part = list.slice(at, at + SCAN_STEP);
				searchCitiesScored(tail, [part], CITY_TRAD_SIMP, BLOCK).map((h)=>({ ...h, at: part.indexOf(h.c) })).sort((a, b)=>a.at - b.at).forEach((h)=>{
					if(strong < 40 && hits.length < 120){ hits.push(h); strong += h.score <= 2 ? 1 : 0; }
				});
			}
		}
		const kept = [];
		hits.sort((a, b)=>(a.score - b.score) || (a.c._name.length - b.c._name.length) || (a.c._pf.length - b.c._pf.length)).slice(0, 40).forEach(({ c })=>{
			if(!kept.some((k)=>Math.abs(k._lat - c._lat) <= NEAR_DEG && Math.abs(k._lng - c._lng) <= NEAR_DEG)){ kept.push(c); }
		});
		const found = kept.filter((c)=>c._region.indexOf(head) >= 0 || c._name.indexOf(head) >= 0 || c._en.indexOf(low) >= 0);
		if(found.length){ return found.slice(0, Math.min(10, limit)).map((c)=>({ name: c._name, en: c._en, region: c._region, gpsLat: c._lat, gpsLon: c._lng })); }
	}
	return [];
}

const PROVINCES = {
	北京: 'Beijing', 上海: 'Shanghai', 天津: 'Tianjin', 重庆: 'Chongqing', 河北: 'Hebei', 山西: 'Shanxi', 内蒙古: 'Inner Mongolia', 辽宁: 'Liaoning', 吉林: 'Jilin', 黑龙江: 'Heilongjiang',
	江苏: 'Jiangsu', 浙江: 'Zhejiang', 安徽: 'Anhui', 福建: 'Fujian', 江西: 'Jiangxi', 山东: 'Shandong', 河南: 'Henan', 湖北: 'Hubei', 湖南: 'Hunan', 广东: 'Guangdong', 广西: 'Guangxi', 海南: 'Hainan',
	四川: 'Sichuan', 贵州: 'Guizhou', 云南: 'Yunnan', 西藏: 'Tibet', 陕西: 'Shaanxi', 甘肃: 'Gansu', 青海: 'Qinghai', 宁夏: 'Ningxia', 新疆: 'Xinjiang', 台湾: 'Taiwan', 香港: 'Hong Kong', 澳门: 'Macau',
};
const APART = ['台湾', '香港', '澳门'];
const provinceOf = (s)=>`${s || ''}`.replace(/^中国·/, '').replace(/(省|市|城区|郊县|特别行政区|(壮族|回族|维吾尔)?自治区)$/, '');
// 汉字地名的英文写法:拼音 + 通名(朝阳区 → Chaoyang District);民族自治地方去掉中间的族名,只留地名
const KINDS = [['街道', ' Subdistrict'], ['自治县', ' County'], ['自治州', ' Prefecture'], ['自治旗', ' Banner'], ['城区', ''], ['市', ''], ['区', ' District'], ['县', ' County'], ['镇', ' Town'], ['乡', ' Township'], ['旗', ' Banner'], ['盟', ' League'], ['省', '']];
const PEOPLES = /(?:(?:各|土家|布依|仫佬|毛南|仡佬|保安|东乡|撒拉|裕固|朝鲜|鄂温克|达斡尔|景颇|傈僳|哈尼|纳西|拉祜|布朗|独龙|普米|苗|瑶|壮|侗|黎|彝|回|水|藏|满|土|羌|白|傣|佤|怒|佘)族|(?:哈萨克|蒙古|柯尔克孜|塔吉克|锡伯)族?)+$/;
function pinyinName(name, pinyin){
	const han = `${name || ''}`, sound = `${pinyin || ''}`.split(/\s+/).filter(Boolean);
	if(!HAN.test(han)){ return ''; }
	if(PROVINCES[provinceOf(han)]){ return PROVINCES[provinceOf(han)]; }
	if(sound.length !== Array.from(han).length){ return ''; }
	const kind = KINDS.find(([k])=>han.endsWith(k) && han.length > k.length) || ['', ''];
	const bare = han.slice(0, han.length - kind[0].length), core = /^自治/.test(kind[0]) ? bare.replace(PEOPLES, '') || bare : bare;
	const said = sound.slice(0, core.length).join('');
	return `${said.charAt(0).toUpperCase()}${said.slice(1)}${kind[1]}`;
}

// 国家 / 地区在两种语言里叫什么:浏览器自带的地区名;大库写的是两字母代码,小库写的是中文名
const COUNTRY_ALIAS = { 印尼: 'ID', 阿联酋: 'AE', 中华人民共和国: 'CN' };
let countries = null, filling = null;
// 起名字表头一回要花十来毫秒(浏览器现去取地区名):due 给了就一段一段填,返回 false = 该让一让了,还没填完
function fillCountries(due = ()=>false){
	const f = filling = filling || { zh: {}, en: {}, code: { ...COUNTRY_ALIAS }, at: 0 };
	try{
		while(!countries && f.at < 676){
			if(!f.zhName){ f.zhName = new Intl.DisplayNames(['zh-Hans'], { type: 'region' }); }
			else if(!f.enName){ f.enName = new Intl.DisplayNames(['en'], { type: 'region' }); }
			else{
				const code = String.fromCharCode(65 + Math.floor(f.at / 26), 65 + f.at % 26), name = f.zhName.of(code);
				f.at += 1;
				if(name && name !== code){ f.zh[code] = name; f.en[code] = f.enName.of(code); f.code[name] = f.code[name] || code; }
			}
			if(due()){ return false; }
		}
	}catch(e){ /* 没有这份名字表:照库里写的显示 */ }
	countries = countries || f;
	filling = null;
	return true;
}
function countryNames(){
	fillCountries();
	return countries;
}
const uppers = new Map();      // 上级地名 → 库里那一条的拼音(五万条里找一遍,记着)
function upperOf(r, big){
	if(!uppers.has(r)){ const up = big.find((c)=>c.n === r && c.p); if(!big.length){ return null; } uppers.set(r, up || null); }
	return uppers.get(r);
}
// 国家名的表还没备好就先空着,不当场去填(十来毫秒):面板隔几帧来问一次,备好了自己写上(见 warmPlaces)
export const areaSoon = (region)=>(countries || PROVINCES[provinceOf(region)] ? areaOf(region) : { zh: '', en: '' });
export function areaOf(region, big = []){
	const r = `${region || ''}`, p = provinceOf(r);
	if(PROVINCES[p]){ return { zh: r, en: APART.includes(p) ? PROVINCES[p] : `${PROVINCES[p]}, China` }; }
	const names = countryNames();
	const code = /^[A-Z]{2}$/.test(r) ? r : names.code[r];
	if(code){ return { zh: names.zh[code] || r, en: names.en[code] || (HAN.test(r) ? '' : r) }; }
	const up = HAN.test(r) ? upperOf(r, big) : null, en = up ? pinyinName(r, up.p) : '';
	return { zh: r, en: up ? `${en}, China` : (HAN.test(r) ? '' : r) };
}

// 返回带经纬度字符串与该日期时区的候选(最多 limit 个),另带 area = 在哪一带(两种语言);gone() 为真 = 已经换了词,不查了;slice = 连着干多久才让一让
export async function searchPlaces(query, { date, limit = 8, gone = ()=>false, slice = SCAN_MS } = {}){
	const word = `${query || ''}`.trim(), pace = pacer(slice, gone);
	if(!word){ return []; }
	const slots = await scanCities(word, pace), kept = slots && await distinct(slots, limit, pace);
	const found = kept && (kept.length ? kept.map(placeOf) : await regionCity(word, limit, pace));
	if(!found || gone()){ return []; }
	const big = await loadCities(), out = [];
	while(!fillCountries(pace.due)){ if(await pace.rest()){ return []; } }
	for(const c of found){
		if(pace.due() && await pace.rest()){ return []; }
		const rec = placeRecord(c);
		if(rec){ out.push({ ...rec, en: c.en || '', zone: zoneForPlace(c, date), area: areaOf(c.region, big) }); }
	}
	return out;
}

// —— 边境上的城市 ——
// 按坐标查时区的那份图画得粗(一格几十公里),边境上六百来座城落进了邻国:乌斯怀亚查成智利的,东兴查成越南的,高平(越南)查成中国的。
// 城市库里写着它在哪个国家:查出来的不是这个国家的时区,就取附近最近的一处本国时区。写的是坐标(不知道在哪国)、附近没有本国的,照旧按坐标。
// 不照国家认的:澳门几个堂区库里记在大陆名下;西撒哈拉、东耶路撒冷一带、卡普里维的钟与书上写的那个国家不同。带日期的是边界挪过:挪以前照当时的国家
const KEEP_ZONE = {
	'CN Asia/Macau': '9999', 'CN Asia/Hong_Kong': '9999', 'CN Asia/Taipei': '9999', 'MA Africa/El_Aaiun': '9999', 'PS Asia/Jerusalem': '9999', 'NA Africa/Gaborone': '9999',
	'UA Europe/Warsaw': '1939-09-17', 'UA Europe/Bucharest': '1940-06-28', 'PL Europe/Kaliningrad': '1945-05-09', 'PL Europe/Prague': '1945-05-09', 'RU Europe/Helsinki': '1944-09-19', 'GB Europe/Dublin': '1916-10-01', 'BE Europe/Berlin': '1920-01-10',
};
// 归别国管过一阵的:[国家与按坐标查出来的时区, 只认这条经线以东, 从哪天, 到哪天]。乌斯奇基-多尔内 1951 年才从苏联换回波兰;图特拉坎 1913–1940 年属罗马尼亚(同一对里的洛姆、科兹洛杜伊一直是保加利亚的)
const LENT = [['PL Europe/Kiev', 22, '1939-09-17', '1951-10-01'], ['BG Europe/Bucharest', 26, '1913-08-10', '1940-09-07']];
// 所在地写成汉字的:大库里都是中国的上级地名(百色市、广东省);小库写的是国名,除了中国都不认(那些大城市按坐标查都对)
let abroad = null;
function countryOf(region){
	const r = `${region || ''}`;
	if(!abroad){ abroad = new Set(CITIES.map((c)=>c.region).filter((x)=>!/^中国/.test(x))); }
	return /^[A-Z]{2}$/.test(r) ? r : (HAN.test(r) && !abroad.has(r) ? 'CN' : '');
}
const spelt = new Map(), ownZones = new Map(), nearest = new Map();
// 同一个时区有几种写法(Asia/Kolkata、Asia/Calcutta):浏览器认的那一种
function spellingOf(tz){
	if(!spelt.has(tz)){ let s = tz; try{ s = new Intl.DateTimeFormat('en', { timeZone: tz }).resolvedOptions().timeZone; }catch(e){ /* 不认得:照原样 */ } spelt.set(tz, s); }
	return spelt.get(tz);
}
// 浏览器自带的「一个国家用哪些时区」。越南在南北两边各用过一个,表里只写了西贡
function zonesOf(country){
	if(!ownZones.has(country)){
		let list = [];
		try{ const at = new Intl.Locale('und', { region: country }); list = (at.getTimeZones ? at.getTimeZones() : at.timeZones) || []; }catch(e){ /* 没有这张表 */ }
		ownZones.set(country, new Set(country === 'VN' && list.length ? [...list, 'Asia/Bangkok'] : list));
	}
	return ownZones.get(country);
}
const isOwn = (country, tz)=>zonesOf(country).has(tz) || zonesOf(country).has(spellingOf(tz));
// 表里的写法要与查出来的对得上,不然本国的也认成外国的:有一样对不上就整个不用
let tellable = null;
const canTell = ()=>{
	if(tellable === null){ tellable = [['AR', 'America/Argentina/Buenos_Aires'], ['US', 'America/Indiana/Indianapolis'], ['UA', 'Europe/Zaporozhye'], ['IN', 'Asia/Kolkata']].every(([c, tz])=>isOwn(c, tz)); }
	return tellable;
};
function homeZone(lat, lon, region, day){
	const tz = ianaTimezoneAt(lat, lon), country = tz ? countryOf(region) : '';
	if(!country || !canTell() || !zonesOf(country).size || isOwn(country, tz)){ return tz; }
	if(day < (KEEP_ZONE[`${country} ${tz}`] || '') && region !== '深圳市'){ return tz; }      // 盐田挨着香港,是深圳的
	if(LENT.some(([pair, west, from, to])=>pair === `${country} ${tz}` && Number(lon) > west && day >= from && day < to)){ return tz; }
	const key = `${country}|${spotKey(lat, lon)}`;
	if(!nearest.has(key)){
		if(nearest.size > 500){ nearest.clear(); }
		nearest.set(key, nearestOwn(Number(lat), Number(lon), country));
	}
	return nearest.get(key) || tz;
}
// 一圈一圈往外找,最远两度
function nearestOwn(lat, lon, country){
	for(let d = 0.05; d <= 2; d *= 1.5){
		for(let i = 0; i < 16; i += 1){
			const a = i * Math.PI / 8, la = lat + d * Math.sin(a), lo = lon + d * Math.cos(a) / Math.max(0.2, Math.cos(lat * Math.PI / 180));
			const tz = Math.abs(la) < 90 ? ianaTimezoneAt(la, (lo + 540) % 360 - 180) : null;
			if(tz && isOwn(country, tz)){ return tz; }
		}
	}
	return '';
}

// 这个地点在这一天的时区:与桌面版选地点时同一口径(resolveZone,边境上的城市照上面改过来),按「时区名 + 日期」记着 —— 推一次要起一个时间格式,查城市时一次要推十几个
const zoneMemo = new Map();
export function zoneForPlace(place, date){
	if(!place){
		return null;
	}
	const day = date || civilDateStrOfMs(Date.now()), iana = homeZone(place.gpsLat, place.gpsLon, regionOf(place), day), key = `${iana}|${day}`;
	if(!zoneMemo.has(key)){
		if(zoneMemo.size > 500){ zoneMemo.clear(); }
		zoneMemo.set(key, (iana && offsetForZoneAtDate(unifyCnZone(iana, day).zone, day)) || FALLBACK_ZONE);
	}
	return zoneMemo.get(key);
}

// 自动起的名字:日期 + 地点。两种语言的写法都认得出是自动起的(换界面语言跟着换,改了日期地点也跟着换)
const autoNames = (p)=>{
	const place = (p && p.place) || {}, date = (p && p.date) || '';
	return [`${date} ${place.name || ''}`.trim(), `${date} ${place.en || cityEnglishName(place) || place.name || ''}`.trim()];
};
export const autoProfileName = (p)=>L(...autoNames(p));
export const isAutoName = (p)=>!!p && (p.id === 'now' || !p.name || autoNames(p).includes(p.name));
// 日期、时刻或地点变了(was → next):原来的名字是自动起的就跟着换。不跟的话,旧日期留在名字里,从此还当成用户起的
export function followName(was, next){
	return was && was.id !== 'now' && was.name && isAutoName(was) ? { ...next, name: autoProfileName(next) } : next;
}

// 显示用的命盘名:「此刻」与自动起的名字按当前界面语言写(存着的是生成时的语言),其余用用户起的名字,没名字 = 未命名
export function profileDisplayName(p){
	if(p && isStillNow(p)){
		return L('此刻', 'Now');
	}
	if(!p || !p.name){ return L('未命名', 'Untitled'); }
	return isAutoName(p) ? autoProfileName(p) : p.name;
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

// 平面 3D 页里选了地点、改了日期:桌面版的组件只按坐标推时区,边境上的城市会落进邻国。是自动推的就照 zoneForPlace 重推一遍;亲手写的不动。
// p = 正用着的这一盘
export function settleZone(values, fields, p){
	const tm = values && values.tm;
	if(!tm || !tm.clone || !tm.setZone){ return values; }
	const date = tm.format('YYYY-MM-DD');
	let place = null;
	if(values.lon !== undefined && values.lon !== null){
		// 没换地方(打开看看又点了确定):还是正用着的那座城,国家照它的
		const here = p && p.place, same = !!here && !values.pos && Math.abs(Number(values.gpsLat) - Number(here.gpsLat)) <= 1e-4 && Math.abs(Number(values.gpsLon) - Number(here.gpsLon)) <= 1e-4;
		if(!values.zoneByHand && ianaTimezoneAt(values.gpsLat, values.gpsLon)){ place = same ? here : { gpsLat: values.gpsLat, gpsLon: values.gpsLon, name: values.pos }; }
	}else if(p && p.place && p.zoneAuto !== false && fields.date && fields.date.value){
		const was = fields.date.value.format('YYYY-MM-DD'), zone = fields.zone && fields.zone.value, { gpsLat, gpsLon } = p.place;
		const auto = p.zoneAuto || zoneForPlace(p.place, was) === zone;      // 早先存的盘没写是不是自动的:对得上才算
		// 连时区一起改了的(不是原来那个,也不是桌面版跟着日期换的)= 亲手写的
		if(auto && was !== date && (tm.zone === zone || tm.zone === zoneFollowingDate(gpsLat, gpsLon, zone, was, date))){ place = p.place; }
	}
	const z = place && zoneForPlace(place, date);
	if(!z || z === tm.zone){ return values; }
	const t = tm.clone();
	t.setZone(z);
	return { ...values, tm: t, zone: z };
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
	// 容许度(3D 星盘「样子」页):null = 回到引擎自己那张表
	if(values.orbs !== undefined){ set('orbs', values.orbs || undefined); }
	if(values.orbScale !== undefined){ set('orbScale', values.orbScale || undefined); }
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
	const next = Number.isFinite(step.months) ? shiftProfileMonths(p, step.months) : shiftProfileTime(p, step.ms);
	return next === p ? p : followName(p, next);
}

function withAutoZone(p, next){
	if(p.zoneAuto !== false && p.place){
		// 早先存的盘:边境上的城市那时按坐标推成了邻国的时区。挪时间照它原来的口径走,不能挪一步就换成另一刻(存着的钟面有的是由真实时刻换算来的,也不能替它改时区)
		const { gpsLat, gpsLon } = p.place, bare = { gpsLat, gpsLon }, old = p.zone !== zoneForPlace(p.place, p.date) && p.zone === zoneForPlace(bare, p.date);
		const z = zoneForPlace(old ? bare : p.place, next.date);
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
	const date = formatSignedDate(year, month, day);
	return dateInRange(date) ? withAutoZone(p, { ...p, date, time: normalizeTime(p.time) }) : p;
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
	return dateInRange(date) ? withAutoZone(p, { ...p, date, time }) : p;
}
