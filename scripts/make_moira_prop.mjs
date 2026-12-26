// 七政规则表:从桌面版服务层的 moira_s.prop(UTF-16,两千来条,连界面文字带格局)里挑出画盘用得到的,写成 app/quest/xr/flat/moiraProp.json。
//   node scripts/make_moira_prop.mjs [--check] [moira_s.prop 的位置(缺省 build/horosa-next/… 有就用它,没有用 build/horosa-src/…)]
// --check 只核对、不写。桌面版换了规则表要重做(单测 moiraRules.test.js 会报)。同一份源做出来逐字节相同。
//
// 值照抄(只收紧逗号后的空格),解析留给 moiraRules.js:挑漏了哪条、抄错了哪条,拿原表一比就知道。
// 神煞带神煞(「天德」那一行又列着几个)在原表里是拿名字再查一次表,所以要顺着名字一直找下去。
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const QUEST = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const REL = 'Horosa-Web/astrostudysrv/astrostudycn/src/main/resources/moira/moira_s.prop';
export const OUT = path.join(QUEST, 'app/quest/xr/flat/moiraProp.json');

// 与 Java 的 String.trim 同义:只去掉空格与控制符(js 的 trim 还会去掉全角空格)
const trim = (s)=>s.replace(/^[\0- ]+|[\0- ]+$/g, '');
const unquote = (s)=>{ const v = trim(s); return v.length >= 2 && ((v[0] === '"' && v.endsWith('"')) || (v[0] === '\'' && v.endsWith('\''))) ? v.slice(1, -1) : v; };
const list = (s)=>(s || '').split(',').map(unquote).filter(Boolean);

/** 读原表(与 MoiraPropRuleEngine.loadProp 同一套读法)→ Map */
export function readProp(buf){
	const raw = new Map();
	new TextDecoder('utf-16be', { ignoreBOM: true }).decode(buf).split(/\r\n|\r|\n/).forEach((line)=>{
		const s = trim(line), i = s.indexOf('=');
		if(i > 0 && s[0] !== '#'){ raw.set(trim(s.slice(0, i)), unquote(s.slice(i + 1))); }
	});
	return raw;
}

/** 挑出画盘用得到的 → { source, …, rules } */
export function pickRules(raw){
	const rules = {}, take = (k)=>{ if(raw.has(k)){ rules[k] = raw.get(k); } return list(raw.get(k)); };
	const name = (k)=>{ const v = raw.get(k); if(!v){ throw new Error(`表里没有 ${k}`); } rules[k] = v; return v; };
	const years = take('birth_year_names'), stems = [...new Set(years.map((p)=>p[0]))], branches = [...new Set(years.map((p)=>p[1]))];
	if(years.length !== 60 || stems.length !== 10 || branches.length !== 12){ throw new Error('六十甲子不齐'); }
	['year_star_seq', 'year_star_map', 'year_star_range', 'ten_god_list_org', 'ten_god_list_alt', 'birth_master_display_list', 'now_master_display_list', 'birth_wife_sign', 'wife_signs'].forEach(name);
	// 化曜:一条模板,里头的两位数字按年干支、月支、命宫地支逐个换成星
	['birth_year_info', 'current_year_info'].forEach(name);
	years.forEach(take);
	const earth = take('year_birth_earth_key'), marks = earth.slice(1, 2);
	take(earth[0]);
	take('month_key_seq').forEach(take); take('power_key').forEach(take);
	take('sky_key_seq').forEach((k)=>stems.forEach((s)=>take(k + s)));
	['month_index_seq', 'power_index', 'sky_index_seq'].forEach((k)=>marks.push(...take(k)));
	marks.forEach((m)=>{ if(!/^\d\d$/.test(m)){ throw new Error(`记号不是两位数字:${m}(Java 那边当正则用,这里当字面用)`); } });
	// 十二宫的命曜、行星庙旺
	take('birth_year_signs').forEach((h)=>take(h + name('year_sign_key')));
	['日', '月', '金', '木', '水', '火', '土', '计', '罗', '炁', '孛'].forEach((p)=>take(name('sign_status_key') + p));
	// 神煞:年干支、年干、年支、月支、月支 + 时支;卦气
	const gods = [];
	const godsOf = (k)=>take(k).forEach((v)=>{ const i = v.indexOf(':'); if(i > 0 && i < v.length - 1){ gods.push(trim(v.slice(i + 1))); } });
	years.forEach((p)=>godsOf(name('star_sky_earth_key') + p));
	stems.forEach((s)=>{ godsOf(name('star_sky_key') + s); take(name('star_sky_qi_key') + s); });
	branches.forEach((b)=>{ godsOf(name('star_earth_key') + b); godsOf(name('star_month_key') + b); branches.forEach((h)=>godsOf(name('star_month_hour_key') + b + h)); });
	gods.push(name('star_sky_qi_key'));
	const seen = new Set();
	while(gods.length){
		const g = gods.pop(), v = raw.get(g);
		if(seen.has(g)){ continue; }
		seen.add(g);
		if(v && !/^[+-]|[:[]/.test(v)){ gods.push(...take(g)); }
	}
	Object.keys(rules).forEach((k)=>{ if(!k.endsWith('_year_info')){ rules[k] = rules[k].replace(/,[\0- ]+/g, ','); } });
	return {
		source: 'moira_s.prop — Moira, A Chinese Astrology Charting Program. Copyright (C) 2004-2015 At Home Projects',
		license: 'GPL-2.0-or-later',
		changes: 'Horosa Quest, 2026-12-23: 只取画七政圆盘用得到的条目(神煞、化曜、虚实、庙旺),由 scripts/make_moira_prop.mjs 转成 JSON;条目的值未改',
		rules,
	};
}
export const jsonOf = (o)=>`${JSON.stringify(o, null, '\t')}\n`;

if(process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)){
	const given = process.argv.slice(2).find((x)=>!x.startsWith('--'));
	const src = given || ['horosa-next', 'horosa-src'].map((d)=>path.join(QUEST, 'build', d, REL)).find((p)=>fs.existsSync(p));
	if(!src){ console.error('找不到 moira_s.prop:先跑 scripts/horosa_src.sh,或把位置写在后面'); process.exit(2); }
	const raw = readProp(fs.readFileSync(src)), text = jsonOf(pickRules(raw));
	const now = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
	if(process.argv.includes('--check')){ console.log(now === text ? '规则表与桌面版一致' : '规则表与桌面版不一致,要重做'); process.exit(now === text ? 0 : 1); }
	if(now !== text){ fs.writeFileSync(OUT, text); }
	console.log(`${path.relative(QUEST, OUT)}:原表 ${raw.size} 条,取 ${Object.keys(JSON.parse(text).rules).length} 条,${(text.length / 1024).toFixed(1)} KB${now === text ? '(没有变化)' : ''}`);
}
