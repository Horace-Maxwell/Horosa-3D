// 三个 3D 页面的英文对照表:从桌面版自己的英文界面里挑出这几页用得到的,写成 app/quest/uiEnglish.json。
//   node scripts/make_ui_en.mjs [--check] [--list] [桌面版前端目录(缺省 build/horosa-next/… 有就用它,没有用 build/horosa-src/…)]
// --check 只核对、不写。桌面版的界面文字变了要重做(单测 uiEnglish.test.js 会报)。同一份源码每次做出来逐字节相同。
//
// 桌面版的英文转换器有十几兆对照和一大批句式,不能整个打包;这里照 ui_strings.js 收来的字逐条问它:
//   整段的直接记下;带变量的代入数字与星名各问两遍,从答案里把句式还原出来。
// 译错的、它没有的,在下面 FIX / MORE 里写;桌面版哪天改对了,FIX 里那条会被指出来(该删了)。
import fs from 'fs';
import path from 'path';
import { createRequire, registerHooks } from 'module';
import { fileURLToPath, pathToFileURL } from 'url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const QUEST = path.dirname(HERE);
const args = process.argv.slice(2).filter((x)=>!x.startsWith('--'));
const CHECK = process.argv.includes('--check');
const UI = path.resolve(args[0] || ['horosa-next', 'horosa-src'].map((d)=>path.join(QUEST, 'build', d, 'Horosa-Web/astrostudyui')).find((d)=>fs.existsSync(d)) || '');
const SRC = path.join(UI, 'src');
const OUT = path.join(QUEST, 'app/quest/uiEnglish.json');
const need = createRequire(path.join(UI, 'package.json'));
const { createHarvester, dropPrivate, PAGES, CJK } = createRequire(import.meta.url)('./ui_strings.js');
const { closure, harvest } = createHarvester({ parser: need('@babel/parser'), traverse: need('@babel/traverse').default, src: SRC });

// 桌面版的源码是给打包工具写的(不带扩展名、直接引 json):让 node 也读得懂;标着不随发布走的段落去掉
registerHooks({
	resolve(spec, ctx, next){
		const from = ctx.parentURL && ctx.parentURL.startsWith('file:') ? fileURLToPath(ctx.parentURL) : '';
		if(!spec.startsWith('.') || !(from.startsWith(SRC) || from.startsWith(path.join(QUEST, 'app')))){ return next(spec, ctx); }
		const p = path.resolve(path.dirname(from), spec);
		const hit = [p, `${p}.js`, `${p}/index.js`].find((x)=>fs.existsSync(x) && fs.statSync(x).isFile());
		return hit ? { url: pathToFileURL(hit).href, shortCircuit: true } : next(spec, ctx);
	},
	load(url, ctx, next){
		const f = url.startsWith('file:') ? fileURLToPath(url) : '';
		if(!(f.startsWith(SRC) || f.startsWith(path.join(QUEST, 'app')))){ return next(url, ctx); }
		const text = fs.readFileSync(f, 'utf8');
		return { format: 'module', source: f.endsWith('.json') ? `export default ${text}` : dropPrivate(text), shortCircuit: true };
	},
});
const load = (rel)=>import(pathToFileURL(path.join(SRC, rel)).href);
const converter = await load('utils/scriptConvert/enConverter.js');
converter.setHelpTable(JSON.parse(fs.readFileSync(path.join(SRC, 'utils/scriptConvert/en/help.json'), 'utf8')));
const { SCOPED } = await load('utils/scriptConvert/enCatalog.js');
const GEN_SCOPED = JSON.parse(fs.readFileSync(path.join(SRC, 'utils/scriptConvert/en/scoped.json'), 'utf8'));
const { ZONE_OFFSETS, zoneOptionLabel } = await load('utils/zoneOptions.js');
const HALF = { '：': ':', '，': ',', '；': ';', '（': '(', '）': ')', '。': '.', '、': ',' };
const ask = (s, scope)=>{ const e = converter.toEn(s, scope || undefined); return CJK.test(e) ? undefined : e.replace(/[：，；（）。、]/g, (c)=>HALF[c]).trim(); };

// 桌面版译得不对的(分区 → 原文 → 英文)。skykind = 资料卡与搜索结果里「这是什么」那一格:说的是一个天体,图层名说的是一类
const FIX = {
	planetarium: { 东: 'E', 西: 'W', 南: 'S', 北: 'N', 星座: 'Constellation', 星官: 'Chinese constellation', 年: 'Year', 月: 'Month', 日: 'Day', 时: 'Hour', 分: 'Minute', 秒: 'Second' },
	skykind: { 恒星: 'Star', 小行星: 'Asteroid', 行星: 'Planet', 内行星: 'Inner planet', 外行星: 'Outer planet', 星座: 'Constellation' },
	astrochart3D: { 东: 'E', 西: 'W', 内行星: 'Inner planet', 外行星: 'Outer planet', 头顶: 'Overhead' },
	// 句式给 null = 不要这条(逐段译更准:「星宿 3°」会译成 Planet 3°)
	'': {
		'{0}宿 {1}°': null,
		...Object.fromEntries(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].map((m, i)=>[`${i + 1}月`, m])),
		星宿: 'Xing Mansion', 牛宿的距星: 'Determinative Star of Niu Mansion', 女宿的距星: 'Determinative Star of Nü Mansion', 星宿的距星: 'Determinative Star of Xing Mansion',
		北极: 'North Pole', '东点 · 升': 'East Point · Rising', '西点 · 落': 'West Point · Setting',
		'小限 {0} 年': 'Least: {0} years', '中限 {0} 年': 'Mean: {0} years', '大限 {0} 年': 'Greatest: {0} years',
		'预测寿数 ≈ {0} 年': 'Predicted Lifespan ≈ {0} years', '宫位：{0}（{1}）': 'Houses: {0} ({1})', '恒星 {0}': 'Star {0}',
		'第{0}宫非释放位': 'House {0} is not a releasing place', '落 {0} 宫（{1}）': 'In House {0} ({1})', '{0}的{1}界': '{1} Bounds of {0}', 底: 'IC',
		天社: 'Suhail', 帝星: 'Kochab', 天权: 'Megrez', 少卫增八: 'Errai',      // 星盘恒星表上的这几颗:与天文馆同名
	},
};
// 桌面版没有英文的
const MORE = {
	紫微垣: 'Purple Palace', 太微垣: 'Supreme Palace', 天市垣: 'Heavenly Market', 近南极星区: 'Stars near the south celestial pole',
	月远地点: 'Lunar Apogee', 月近地点: 'Lunar Perigee',
	停: 'Stop', 慢速: 'Slow',
	'{0} 日': { n: 'Day {0}' }, '{0}分': { n: '{0} min' }, '前{0} 年': { n: '{0} BCE' },
	'≈{0}日{1}时': '≈{0} d {1} h', '≈{0}时{1}分': '≈{0} h {1} min', '前≈{0}日{1}时': '≈{0} d {1} h before birth', '前≈{0}时{1}分': '≈{0} h {1} min before birth',
	'{0}世平行·{1}': 'Mundane parallel of {0} · {1}', '{0}急平行·{1}': 'Rapt parallel of {0} · {1}',
	'南偏西{0}º': 'S {0}º W', '西偏南{0}º': 'W {0}º S', '西偏北{0}º': 'W {0}º N', '北偏西{0}º': 'N {0}º W', '北偏东{0}º': 'N {0}º E', '东偏北{0}º': 'E {0}º N', '东偏南{0}º': 'E {0}º S', '南偏东{0}º': 'S {0}º E',
	'{0} 周': { 1: '{0} week', n: '{0} weeks' }, '照耀{0}星': { 1: 'shines on {0} planet', n: 'shines on {0} planets' }, '{0}联结': '{0} link', '{0} 落{1}': '{0}: {1}', '{0}→回退{1}': '{0} → fell back to {1}',
	'{0}180°': '{0} 180°', '黄道取相位 {0} · {1}相遇': 'Zodiacal aspect {0} · {1} crossing',
	'暗于 {0} 等': { n: 'fainter than mag {0}' },
	'当前分宫制{0}宫神星表': 'House Rulers in the Current System {0}',
	'渲染层装载异常（数据已到）：{0}。可点「重试」。': 'The sphere couldn’t be drawn (the data arrived): {0}. Press “Retry”.',
};
// 不许换的:语言按钮写的是那种语言自己的名字
const KEEP = ['中文'];

const PAGE_KEYS = Object.keys(PAGES);
const SCOPES = [...PAGE_KEYS, ''];
const MANSIONS = [...'角亢氐房心尾箕斗牛女虚危室壁奎娄胃昴毕觜参井鬼柳星张翼轸'];
const SIGNS = ['白羊', '金牛', '双子', '巨蟹', '狮子', '处女', '天秤', '天蝎', '射手', '摩羯', '水瓶', '双鱼'];
// 变量只取这几样、答案又随取值变的:逐个列出来
const LISTED = [['{0}宿', MANSIONS], ['{0}宿的距星', MANSIONS], ['{0}宫', SIGNS], ['{0}座', SIGNS]];

// 1. 收字
const texts = new Map();    // 原文 → 出现在哪几页
const lines = new Map();
const asked = new Set();    // 页里嵌的小分区
const put = (map, k, page)=>{ if(!map.has(k)){ map.set(k, new Set()); } map.get(k).add(page); };
PAGE_KEYS.forEach((page)=>closure(page).forEach((rel)=>{
	const h = harvest(rel);
	h.texts.forEach((t)=>put(texts, t, page));
	h.lines.forEach((slots, z)=>put(lines, z, page));
	h.scopes.forEach((s)=>{ if(PAGE_KEYS.indexOf(s) < 0 && s !== 'astrochart'){ asked.add(s); } });
}));
LISTED.forEach(([z, all])=>all.forEach((x)=>PAGE_KEYS.forEach((p)=>put(texts, z.replace('{0}', x), p))));
SIGNS.forEach((x)=>PAGE_KEYS.forEach((p)=>put(texts, x, p)));
// 星官资料里会写出来的分组与垣墙名
const sky = (f)=>JSON.parse(fs.readFileSync(path.join(SRC, 'data', f), 'utf8'));
[...sky('sanyuanWalls.json').walls.map((w)=>w.name), ...sky('chineseAsterisms.json').asterisms.map((a)=>a.group)].forEach((t)=>put(texts, t, 'planetarium'));

// 星盘上的恒星名由计算服务给(flatlib 的 STAR_NAMES),界面源码里没有
const stars = fs.readFileSync(path.join(SRC, '..', '..', 'flatlib-ctrad2', 'flatlib', 'const.py'), 'utf8').match(/^STAR_NAMES = \{\n([\s\S]*?)^\}/m)[1];
[...stars.matchAll(/^\s*'[^']*':\s*'([^'，,]+)/gm)].forEach((m)=>put(texts, m[1], 'astrochart3D'));

// 2. 整段
const words = {};
const pages = {};
const setIn = (scope, zh, en)=>{ (pages[scope] = pages[scope] || {})[zh] = en; };
[...texts.keys()].forEach((t)=>{
	const by = {};
	SCOPES.forEach((s)=>{ by[s] = ask(t, s); });
	const base = by[''] !== undefined ? by[''] : (by.astrochart3D !== undefined ? by.astrochart3D : (by.direction !== undefined ? by.direction : by.planetarium));
	if(base === undefined){ return; }
	words[t] = base;
	PAGE_KEYS.forEach((p)=>{ if(by[p] !== undefined && by[p] !== base){ setIn(p, t, by[p]); } });
});
asked.forEach((s)=>[GEN_SCOPED[s], SCOPED[s]].forEach((t)=>Object.keys(t || {}).forEach((k)=>{ if(typeof t[k] === 'string' && !CJK.test(t[k])){ setIn(s, k, t[k]); } })));

// 3. 带变量的句子:每个变量代入数(n)或字(w),问两遍;两遍还原出同一个句式才算
// (句子里本来就有这个数、这颗星时答案里分不清哪个是变量,那一遍作废,换下一组再问)
const NUM = [[5, 8, 3, 6, 9], [7, 4, 2, 11, 10], [17, 14, 22, 19, 16], [47, 39, 53, 61, 26]];
const WORD = [[['金星', 'Venus'], ['木星', 'Jupiter'], ['土星', 'Saturn'], ['火星', 'Mars'], ['水星', 'Mercury']], [['海王星', 'Neptune'], ['天王星', 'Uranus'], ['冥王星', 'Pluto'], ['金星', 'Venus'], ['土星', 'Saturn']],
	[['火星', 'Mars'], ['水星', 'Mercury'], ['金星', 'Venus'], ['木星', 'Jupiter'], ['天王星', 'Uranus']], [['谷神星', 'Ceres'], ['灶神星', 'Vesta'], ['海王星', 'Neptune'], ['冥王星', 'Pluto'], ['木星', 'Jupiter']]];
function shape(zh, kind, round, scope, nums = NUM[round]){
	const en = ask(zh.replace(/\{(\d)\}/g, (x, i)=>(kind[i] === 'n' ? nums[i] : WORD[round][i][0])), scope);
	if(en === undefined){ return undefined; }
	let out = en;
	for(let i = 0; i < kind.length; i += 1){
		const re = kind[i] === 'n' ? new RegExp(`(?<![\\d{])${nums[i]}(?![\\d}])`, 'g') : new RegExp(`\\b${WORD[round][i][1]}\\b`, 'g');
		if((out.match(re) || []).length !== 1){ return undefined; }
		out = out.replace(re, `{${i}}`);
	}
	return out;
}
const kindsOf = (n)=>(n > 3 ? ['n'.repeat(n), 'w'.repeat(n)] : Array.from({ length: 2 ** n }, (x, i)=>i.toString(2).padStart(n, '0').replace(/0/g, 'n').replace(/1/g, 'w')));
function lineIn(zh, scope){
	const n = (zh.match(/\{\d\}/g) || []).length;
	if(n > NUM[0].length){ return undefined; }      // 变量比备着的还多:只有几句日文长句,英文界面用不上
	const got = {};
	kindsOf(n).forEach((k)=>{
		const all = NUM.map((x, round)=>shape(zh, k, round, scope)).filter((x)=>x !== undefined);
		const twice = all.find((x, i)=>all.indexOf(x) !== i);
		if(twice !== undefined){ got[k] = twice; }
	});
	if(n === 1 && got.n){ const one = shape(zh, 'n', 0, scope, [1]); if(one && one !== got.n){ got[1] = one; } }
	// 只写死一个单位字的(「{0}天」):只认数字,免得把「木星 → 天」也当成天数
	if(/^\{0\}\s?[天年月日时分秒度岁等颗周点]$/.test(zh) && (got.n || got[1])){ delete got.w; return got; }
	const all = Object.keys(got);
	if(!all.length){ return undefined; }
	return all.length === kindsOf(n).length && new Set(Object.values(got)).size === 1 ? got[all[0]] : got;
}
const listed = LISTED.map((x)=>x[0]);
// 「高度 {负号}{度数}°」这样两个变量紧挨着的分不开:并成一个再收一条
[...lines].forEach(([z, on])=>{
	if(!/\}\{/.test(z)){ return; }
	let n = -1;
	const one = z.replace(/(\{\d\})+/g, ()=>`{${n += 1}}`);
	if(!lines.has(one)){ lines.set(one, new Set(on)); }
	lines.delete(z);
});
const table = [];
[...lines.keys()].filter((z)=>listed.indexOf(z) < 0).sort().forEach((z)=>{
	const by = new Map();
	SCOPES.forEach((s)=>{ const e = lineIn(z, s); if(e !== undefined){ const k = JSON.stringify(e); by.set(k, (by.get(k) || []).concat(s)); } });
	if(!by.size){ return; }
	if(by.size === 1){ table.push([z, JSON.parse([...by.keys()][0])]); return; }
	by.forEach((scopes, k)=>table.push([z, JSON.parse(k), scopes]));
});

// 4. 手写的
Object.keys(FIX).forEach((scope)=>Object.keys(FIX[scope]).forEach((zh)=>{
	const en = FIX[scope][zh];
	if(/\{0\}/.test(zh)){
		const at = table.map((x)=>x[0]).lastIndexOf(zh);
		if(at < 0 || (en && table.filter((x)=>x[0] === zh).length === 1 && table[at][1] === en)){ console.warn(`FIX 里这条用不上了,可以删:${zh}`); }
		for(let i = table.length - 1; i >= 0; i -= 1){ if(table[i][0] === zh){ table.splice(i, 1); } }
		if(en){ table.push([zh, en]); }
		return;
	}
	if((scope ? [scope] : SCOPES).every((x)=>ask(zh, x) === en)){ console.warn(`桌面版已经改对了,FIX 里这条可以删:${scope} ${zh}`); }
	if(scope){ setIn(scope, zh, en); }else{ words[zh] = en; PAGE_KEYS.forEach((p)=>{ if(pages[p]){ delete pages[p][zh]; } }); }
}));
Object.keys(MORE).forEach((zh)=>{
	if(/\{0\}/.test(zh)){
		if(table.some((x)=>x[0] === zh)){ console.warn(`桌面版已经有英文了,MORE 里这条可以删:${zh}`); }
		table.push([zh, MORE[zh]]);
	}else{ if(words[zh] !== undefined){ console.warn(`桌面版已经有英文了,MORE 里这条可以删:${zh}`); } words[zh] = MORE[zh]; }
});
KEEP.forEach((zh)=>{ delete words[zh]; Object.values(pages).forEach((t)=>{ delete t[zh]; }); });

const byKey = (o)=>Object.fromEntries(Object.keys(o).sort().map((k)=>[k, o[k]]));
const result = { words: byKey(words), pages: byKey(Object.fromEntries(Object.entries(pages).filter(([, t])=>Object.keys(t).length).map(([s, t])=>[s, byKey(t)]))), lines: table.sort((a, b)=>(a[0] < b[0] ? -1 : (a[0] > b[0] ? 1 : JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))) };
const text = `${JSON.stringify(result, null, '\t').replace(/\n\t\t\t+/g, ' ').replace(/\n\t\t\]/g, ' ]')}\n`;
if(CHECK){
	if(fs.readFileSync(OUT, 'utf8') !== text){ console.error('app/quest/uiEnglish.json 与桌面版源码对不上:node scripts/make_ui_en.mjs 重做'); process.exit(1); }
}else{ fs.writeFileSync(OUT, text); }
console.log(JSON.stringify({ words: Object.keys(words).length, pages: Object.fromEntries(Object.entries(result.pages).map(([k, t])=>[k, Object.keys(t).length])), lines: table.length, bytes: Buffer.byteLength(text) }));

// 5. 用头显版自己那一小段查表程序(app/quest/uiEnglish.js)回查:这几页的字还有哪些没有英文、哪些和桌面版译得不一样
const { toEn } = await import(pathToFileURL(path.join(QUEST, 'app/quest/uiEnglish.js')).href);
const none = new Set();
const other = new Set();
const fixed = (t)=>Object.values(FIX).some((o)=>t in o) || t in MORE;
[...texts].forEach(([t, on])=>on.forEach((p)=>{
	const mine = toEn(t, p);
	const host = ask(t, p);
	if(CJK.test(mine)){ none.add(t); }else if(host !== undefined && host !== mine && !fixed(t)){ other.add(`${p}\t${t}\t${host}\t${mine}`); }
}));
[...lines].forEach(([z, on])=>on.forEach((p)=>[[['5', '12', '7', '3', '9']], [['金星', '木星', '土星', '火星', '水星']]].forEach(([v])=>{
	const t = z.replace(/\{(\d)\}/g, (x, i)=>v[i]);
	const mine = toEn(t, p);
	const host = ask(t, p);
	if(CJK.test(mine)){ if(host !== undefined){ none.add(t); } }else if(host !== undefined && host !== mine && !fixed(z)){ other.add(`${p}\t${t}\t${host}\t${mine}`); }
})));
console.log(`没有英文的 ${none.size} 条,与桌面版不同的 ${other.size} 条${process.argv.includes('--list') ? `\n${[...none].join('\n')}\n----\n${[...other].join('\n')}` : '(--list 列出来)'}`);
