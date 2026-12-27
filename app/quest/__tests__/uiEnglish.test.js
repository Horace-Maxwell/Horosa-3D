// 桌面版三个 3D 页面的英文:页面上看得见的中文逐条都要有英文;对照表与桌面版源码对得上;
// 真的天体资料、天象、图层面板渲染出来没有中文;切语言当场换、切回中文一字不差、不碰桌面版的语言设置
import React from 'react';
import ReactDOM from 'react-dom';
import { act } from 'react-dom/test-utils';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { toEn } from '../uiEnglish';
import TABLE from '../uiEnglish.json';

jest.mock('../../utils/scriptConvert/enConverter', ()=>require('../stubs/uiConverter'));
jest.mock('../../utils/scriptConvert/hantConverter', ()=>require('../stubs/uiConverter'));
global.React = React;

const UI = path.resolve(__dirname, '../../..');
const SCRIPTS = path.resolve(process.cwd(), '../../../../scripts');
const { createHarvester, PAGES } = require(path.join(SCRIPTS, 'ui_strings.js'));
const { closure, harvest } = createHarvester({ parser: require('@babel/parser'), traverse: require('@babel/traverse').default, src: path.join(UI, 'src') });
const CJK = /[㐀-鿿]/;

// 收得到、却不会这样单独显示的字
const NOT_SHOWN = [
	[/^\[(AstroPDSphere|PDSphereEngine|pageScreenshot)\]/, '控制台里的话'],
	[/^画法存档$/, '设置里的键'],
	[/^(本地服务响应异常\(|返回了非本应用协议的内容[,，].*)$/, '一整句拆成的两截(整句另有对照)'],
	[/^(（本盘取|淡红行 = 落在预测寿数（约|岁）之内的危险窗口。|⚠ 极区该制无解 · 已回退)$/, '一整行拆成的几截(整行另有对照)'],
	[/^(区|访问|每秒)$/, '拼句子、拆句子用的'],
	[/^[角亢氐房心尾箕斗牛女虚危室壁奎娄胃昴毕觜参井鬼柳星张翼轸]+$/, '二十八宿逐字的表:显示时是「角宿」「角木蛟」'],
	[/^[子丑寅卯辰巳午未申酉戌亥]$/, '十二支逐字的表'],
	[/^(命|荣|衰|安|成|坏|友|亲|业|胎|危|贼寇)$/, '印度宿的分类:另一页用'],
	[/^(父|背|母|妻|胸|肺|喉|肾|腰|肝|仆|骨|踝|脚|脸|眼|鼻|耳|颈|肩|牙|胰|脾|头|足|胃|心)$/, '按身体部位、宫位拆开比对用的字;显示时在各自的分区里另有对照'],
	[/^(法|本体|大限|玄|环|与|被|底)$/, '一行字里的连接词,在各自的分区或整行里有对照'],
	[/^(北東|南東|南西|北西|プレセペ星団)$/, '日文界面的写法'],
];
const skipped = (t)=>NOT_SHOWN.some(([re])=>re.test(t));

describe('页面上的字都有英文', ()=>{
	test.each(Object.keys(PAGES))('%s:整段的', (page)=>{
		const files = closure(page);
		expect(files.length).toBeGreaterThan(40);
		const left = [];
		let n = 0;
		files.forEach((f)=>harvest(f).texts.forEach((t)=>{
			n += 1;
			if(CJK.test(toEn(t, page)) && !skipped(t)){ left.push(`${f}:${t}`); }
		}));
		expect(n).toBeGreaterThan(600);
		expect(left).toEqual([]);
	});
	test.each(Object.keys(PAGES))('%s:带变量的整句(变量代入数字、星名、宿名、座名、空,有一样译得出就行)', (page)=>{
		const words = ['金星', '木星', '土星', '火星', '水星', '太阳', '月亮', '海王星', '冥王星', '天王星'];
		const fills = [(i)=>`${i + 5}`, (i)=>words[i], (i)=>(i ? `${i + 5}` : words[0]), (i)=>(i ? words[i] : '5'), ()=>'角', (i)=>(i ? `${i + 5}` : '角'), ()=>'白羊', (i)=>(i ? `${i + 5}` : ''), (i)=>(i ? `${i + 5}` : '12.3º，')];
		// 前面总接着别的字的半句,连起来的整句
		const joined = { '{0}日{1}时': '前≈5日6时', '{0}时{1}分': '≈5时6分', '黄道取相位 {0} ·': '黄道取相位 60° · 半弧位置圈相遇', '{0}·照耀{1}星{2}': '强吉·照耀3星·庙', '{0} 落{1}': '金星 落光明度，事显而顺', '{0}联结·{1}': '8·12联结·昼生·非八杀朝天' };
		const left = [];
		closure(page).forEach((f)=>harvest(f).lines.forEach(({ whole }, z)=>{
			if(!whole){ return; }           // JSX 的一行:几段字各自有对照,上一项已经查过
			const tries = joined[z] ? [joined[z]] : fills.map((fill)=>z.replace(/\{(\d+)\}/g, (x, i)=>fill(Number(i) % 10)));
			if(tries.every((t)=>CJK.test(toEn(t, page))) && !skipped(z)){ left.push(`${f}:${z}`); }
		}));
		expect(left).toEqual([]);
	});
});

test('对照表与桌面版源码对得上(对不上就照提示重做)', ()=>{
	const say = execFileSync(process.execPath, [path.join(SCRIPTS, 'make_ui_en.mjs'), '--check', UI], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
	expect(JSON.parse(say.split('\n')[0]).words).toBe(Object.keys(TABLE.words).length);
}, 120000);
test('表里的英文不夹中文,不留全角标点', ()=>{
	const all = Object.values(TABLE.words).concat(...Object.values(TABLE.pages).map((t)=>Object.values(t)), ...TABLE.lines.map((l)=>(typeof l[1] === 'string' ? [l[1]] : Object.values(l[1]))));
	expect(all.filter((x)=>/[㐀-鿿：，；（）。、]/.test(x))).toEqual([]);
});

test('查法:分区、数字、日期、时区、逐段;有一处译不出就整段原样', ()=>{
	const p = 'planetarium';
	[['天顶', 'Zenith'], ['星座', 'Constellation'], ['12.3 天', '12.3 days'], ['1 天', '1 day'], ['照亮 88%', '88% lit'], ['第10宫', 'House 10'], ['高度 −12°', 'Alt −12°'], ['6.0 等', 'mag 6.0'],
		['8月12日', 'Aug 12'], ['2027年8月12日', '2027-08-12'], ['18:32 升起', '18:32 rise'], ['22:15 最高，64°', 'Highest at 22:15, 64°'], ['木星冲日', 'Jupiter at opposition'], ['木星与土星靠近', 'Jupiter close to Saturn'],
		['角宿 3°12′', 'Jiao Mansion 3°12′'], ['星宿 3°', 'Xing Mansion 3°'], ['女宿 9°', 'Nü Mansion 9°'], ['东5:45', 'UTC+5:45'], ['东8区', 'UTC+8'], ['西11', 'UTC-11'], ['每小时最多约 100 颗，月光很亮', 'Up to about 100 an hour; bright moonlight'], ['白羊 15°03′', 'Aries 15°03′'],
		['倒退，每秒 1 天', 'Backwards, 1 day a second'], ['  太阳 ', '  Sun ']].forEach(([zh, en])=>expect([zh, toEn(zh, p)]).toEqual([zh, en]));
	expect(toEn('天顶', 'astrochart3D')).toBe('Midheaven');
	expect(toEn('恒星', 'skykind planetarium')).toBe('Star');
	expect(toEn('恒星', p)).toBe('Fixed Stars');
	expect(toEn('分', 'skyclock')).toBe('Min');
	['中文', '张三', '李四的太阳', 'Sun', '', '3.5'].forEach((x)=>expect(toEn(x, p)).toBe(x));
	expect(toEn(null)).toBe('');
});

describe('真的数据', ()=>{
	const sky = path.join(UI, 'public/planetarium/sky');
	const golden = JSON.parse(fs.readFileSync(path.join(UI, 'src/components/planetarium/sky/__tests__/fixtures/skyGolden.json'), 'utf8'));
	let mode, scriptMode, catalog, scene, host;
	const inScene = (el)=>act(()=>{ ReactDOM.render(<div data-horosa-i18n="planetarium">{el}</div>, host); });
	// 看得见的字与读屏的字
	const words = ()=>{
		const out = [];
		const walk = (n)=>{
			if(n.nodeType === 3){ out.push(n.nodeValue); return; }
			['title', 'aria-label', 'placeholder'].forEach((a)=>{ if(n.getAttribute && n.hasAttribute(a)){ out.push(n.getAttribute(a)); } });
			n.childNodes.forEach(walk);
		};
		walk(host);
		return out.map((x)=>x.trim()).filter(Boolean);
	};
	const settle = ()=>act(async ()=>{ await new Promise((r)=>setTimeout(r, 0)); });
	beforeAll(async ()=>{
		global.fetch = (url)=>{
			const buf = fs.readFileSync(path.join(sky, `${url}`.split('/planetarium/sky/')[1]));
			return Promise.resolve({ ok: true, json: ()=>Promise.resolve(JSON.parse(buf.toString('utf8'))), arrayBuffer: ()=>Promise.resolve(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)) });
		};
		const { SkyCatalog } = require('../../components/planetarium/sky/catalog');
		const { decodeBlock, sampleBlock } = require('../../components/planetarium/sky/ephemeris');
		const { computeScene } = require('../../components/planetarium/sky/scene');
		scriptMode = require('../../utils/scriptMode');
		mode = require('../questI18n');
		mode.setLang('en');
		await require('../questCanvasLang').installUiLang(Object.assign(window, { CanvasRenderingContext2D: window.CanvasRenderingContext2D || function Ctx(){} }));
		catalog = new SkyCatalog();
		await catalog.loadCore();
		await Promise.all([catalog.loadDeep(), catalog.loadFeatures()]);
		const c = golden.cases[0];
		scene = computeScene(sampleBlock(decodeBlock(c.block), c.jd), { lat: c.lat, lon: c.lon, height: c.h });
	}, 60000);
	beforeEach(()=>{ host = document.createElement('div'); document.body.appendChild(host); });
	afterEach(()=>{ act(()=>{ ReactDOM.unmountComponentAtNode(host); }); host.remove(); mode.setLang('en'); });

	test('资料卡:日月行星、每一类恒星、每个深空天体、星座、星官、流星雨', ()=>{
		expect(scriptMode.currentScriptMode()).toBe('en');
		const { objectInfo } = require('../../components/planetarium/sky/info');
		const { SHOWERS } = require('../../components/planetarium/sky/tonight');
		const chart = { cusps: Array.from({ length: 12 }, (x, i)=>i * 30), starts: [] };
		const bad = new Set();
		const look = (t, scope = 'planetarium')=>{ const e = toEn(t, scope); if(CJK.test(e)){ bad.add(`${t}`); } };
		const card = (sel)=>{
			const d = objectInfo(sel, scene, catalog, 'en', chart);
			if(!d){ return; }
			[d.title, d.type, d.belongs, ...d.names].filter(Boolean).forEach((t)=>look(t, 'skykind planetarium'));
			[d.at, ...d.groups].filter(Boolean).forEach((g)=>{ if(g.title){ look(g.title); } g.rows.forEach((r)=>{ look(r[0]); if(r[2] !== 'keep'){ look(r[1]); } }); });
			return true;
		};
		let n = 0;
		Object.keys(scene.bodies).forEach((id)=>{ n += card({ kind: 'body', id }) ? 1 : 0; });
		expect(n).toBeGreaterThan(14);
		catalog.dso.forEach((o)=>card({ kind: 'dso', o }));
		catalog.asterisms.forEach((a, id)=>card({ kind: 'asterism', id, dir: [1, 0, 0] }));
		Object.keys(catalog.figureByKey).forEach((id)=>card({ kind: 'constellation', id, dir: [1, 0, 0] }));
		Object.keys(SHOWERS).forEach((id)=>card({ kind: 'radiant', id, name: SHOWERS[id], dir: [1, 0, 0], zhr: 20, speed: 41, days: '8月12日 – 8月14日' }));
		expect([...bad]).toEqual([]);
	});

	test('接下来的天象:每一种都是整句英文', ()=>{
		const { eventText } = require('../../components/planetarium/sky/tonight');
		const events = [
			...['total', 'annular', 'partial'].map((type)=>({ kind: 'solarEclipse', type, obscuration: 0.63 })), ...['total', 'partial', 'penumbral'].flatMap((type)=>[1, -1].map((altitude)=>({ kind: 'lunarEclipse', type, altitude }))),
			...['new', 'first', 'full', 'last'].map((phase)=>({ kind: 'moonPhase', phase })), ...['perigee', 'apogee'].map((side)=>({ kind: 'moonDistance', side, km: 356500 })), { kind: 'opposition', body: 'Jupiter' },
			...['inferior', 'superior', undefined].map((side)=>({ kind: 'conjunction', body: 'Venus', side })), ...['east', 'west'].map((side)=>({ kind: 'elongation', body: 'Mercury', side, angle: 18.2 })),
			...['retrograde', 'direct'].map((turn)=>({ kind: 'station', body: 'Mars', turn })), { kind: 'approach', body: 'Moon', other: 'Saturn', angle: 1.2 }, ...['march', 'june', 'september', 'december'].map((season)=>({ kind: 'season', season })),
			...[0.1, 0.5, 0.9].flatMap((moon)=>[0, 100].map((zhr)=>({ kind: 'meteors', code: 'PER', zhr, moon }))),
		].map(eventText);
		const all = events.flatMap((e)=>[e.text, e.note]).filter(Boolean);
		expect(all.length).toBeGreaterThan(35);
		expect(all.map((t)=>toEn(t, 'planetarium')).filter((t)=>CJK.test(t))).toEqual([]);
	});

	test('图层、快慢、天体清单:画到页面上没有中文;切中文当场换回原字,再切回来;桌面版的语言设置没有动过', async ()=>{
		const { LayerPanel, SpeedMenu, BodyListPanel } = require('../../components/planetarium/PlanetariumParts');
		const { DEFAULT_LAYERS } = require('../../components/planetarium/sky/settings');
		inScene(<div>
			<LayerPanel layers={DEFAULT_LAYERS} onLayers={()=>{}} starLimit={6} onStarLimit={()=>{}} mount="horizon" onMount={()=>{}} bigDiscs={false} onBigDiscs={()=>{}} />
			<SpeedMenu level={1} onSpeed={()=>{}} />
			<BodyListPanel scene={scene} catalog={catalog} cusps={Array.from({ length: 12 }, (x, i)=>i * 30)} minors selected="Sun" stars={4100} onPick={()=>{}} />
			<button type="button">中文</button>
		</div>);
		await settle();
		const en = words();
		expect(en.length).toBeGreaterThan(120);
		expect(en.filter((x)=>CJK.test(x))).toEqual(['中文']);
		expect(en).toEqual(expect.arrayContaining(['Naked Eye', 'Chinese Constellations', 'Sun', 'Julian Day']));
		const stars = fs.readFileSync(path.join(__dirname, '../../../../flatlib-ctrad2/flatlib/const.py'), 'utf8').match(/^STAR_NAMES = \{\n([\s\S]*?)^\}/m)[1].match(/': '[^'，,]+/g).map((x)=>x.slice(4));      // 星盘上的恒星:名字由计算服务给
		expect(stars.length).toBeGreaterThan(60); expect(stars.filter((x)=>CJK.test(toEn(x, 'astrochart3D')))).toEqual([]);
		expect(['牛', '女', '星'].map((x)=>toEn(x, 'xiu'))).toEqual(['Niu', 'Nü', 'Xing']);      // 画布上的宿名:单个字的不当普通词译
		act(()=>{ mode.setLang('zh'); });
		const zh = words();                                      // 不等下一拍:对照早已在手
		expect(scriptMode.currentScriptMode()).toBe('hans');
		expect(zh).toEqual(expect.arrayContaining(['肉眼星空', '中国星官', '太阳', '儒略日']));
		expect(zh.filter((x)=>/[A-Za-z]{4,}/.test(x))).toEqual([]);
		act(()=>{ mode.setLang('en'); });
		expect(scriptMode.currentScriptMode()).toBe('en');
		await settle();
		expect(words()).toEqual(en);
		expect(window.localStorage.getItem('horosa.ui.script')).toBeNull();
	});

	test('浑天仪「细目」:日月行星、宫、座、宿、四轴、圈、点、方位、相位,每一张都没有中文;「显示」三页也是', async ()=>{
		const fixture = JSON.parse(fs.readFileSync(path.join(UI, 'src/components/astro3d/__tests__/__fixtures__/skyballChart.json'), 'utf8'));
		const { chartObj } = fixture, [origin, later] = fixture.samples;
		const ctx = new Proxy({}, { get: (t, k)=>(k in t ? t[k] : (k === 'measureText' ? (x)=>({ width: `${x}`.length * 9 }) : ()=>({ addColorStop(){}, data: [] }))), set: (t, k, v)=>{ t[k] = v; return true; } });
		const get = jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(()=>ctx);
		const { SkyBallEngine } = require('../../components/astro3d/skyball/SkyBallEngine');
		const { SKYBALL_PAGE_SETTINGS } = require('../../components/astro3d/skyball/settings');
		const { CIRCLES, POINTS } = require('../../components/astro3d/skyball/names');
		const Detail = require('../../components/astro3d/skyball/SkyBallDetail').default;
		const Settings = require('../../components/astro3d/skyball/SkyBallSettings').default;
		const canvas = document.createElement('canvas');
		Object.defineProperty(canvas, 'clientWidth', { value: 900 });
		Object.defineProperty(canvas, 'clientHeight', { value: 700 });
		const e = new SkyBallEngine({ canvas, settings: SKYBALL_PAGE_SETTINGS.defaults(), catalog });
		e.store.ensure = ()=>{};
		e.store.at = (jd)=>(Math.abs(jd - origin.jd) < 1e-6 ? origin : later);
		e.store.find = ()=>true;
		e.resize();
		const objects = chartObj.chart.objects.map((o)=>o.id);
		e.setChart({ chartObj, planetDisp: new Set(objects), chartDisp: [], fields: {} });
		const refs = [...objects.map((id)=>`b:${id}`), ...Array.from({ length: 12 }, (x, i)=>`h:${i + 1}`), ...Array.from({ length: 12 }, (x, i)=>`z:${i}`), ...[...'角亢氐房心尾箕斗牛女虚危室壁奎娄胃昴毕觜参井鬼柳星张翼轸'].map((x)=>`m:${x}`),
			...['Asc', 'Desc', 'MC', 'IC'].map((x)=>`x:${x}`), ...Object.keys(CIRCLES).map((x)=>`c:${x}`), ...Object.keys(POINTS).map((x)=>`p:${x}`), 'p:here', 'w:90', 'w:0', ...e.aspects.map((a)=>`r:${a.a}|${a.b}|${a.asp}`)];
		const bad = [];
		const show = (el)=>act(()=>{ ReactDOM.render(<div data-horosa-i18n="astrochart3D">{el}</div>, host); });
		for(let i = 0; i < refs.length; i += 1){
			e.pick = refs[i];
			show(<Detail key={refs[i]} engine={e} />);
			await settle();      // eslint-disable-line no-await-in-loop
			words().filter((x)=>CJK.test(x)).forEach((x)=>bad.push(`${refs[i]} ${x}`));
		}
		expect(bad).toEqual([]);
		show(<Settings key="set" engine={e} />);
		for(let i = 0; i < 3; i += 1){
			act(()=>{ host.querySelectorAll('input[type="radio"]')[i].click(); });
			await settle();      // eslint-disable-line no-await-in-loop
			expect(words().length).toBeGreaterThan(15);
			expect(words().filter((x)=>CJK.test(x))).toEqual([]);
		}
		get.mockRestore();
	}, 60000);

	test('主限天球:每一次推运的说明、提示与时间,各种点名', ()=>{
		const { rows } = JSON.parse(fs.readFileSync(path.join(UI, 'src/components/astro3d/__tests__/__fixtures__/pd3d.alcabitius.json'), 'utf8'));
		const { rowSummary, rowStory, skyTimeText, ageText, pdPointShortName } = require('../../components/astro3d/pdSphereText');
		const { formatElapsedHM } = require('../../components/astro3d/pdSphereMath');
		const birth = Date.UTC(1990, 0, 1);
		const texts = new Set();
		rows.forEach((r)=>{ const st = rowStory(r, birth); texts.add(rowSummary(r)); [st.age, st.from, st.to, st.aspect].forEach((t)=>texts.add(t)); });
		[-1.7, -0.02, 0.01, 0.3, 2.4].forEach((d)=>{ texts.add(skyTimeText(d)); texts.add(formatElapsedHM(d)); });
		[0.2, 1, 41.4].forEach((a)=>texts.add(ageText(a)));
		['N_Sun_0', 'D_Moon_60', 'S_Venus_120', 'N_Mars_180', 'A_Sun_0', 'C_Moon_0', 'T_Venus_Aries', 'HC_5_0', 'PD_Sun_0', 'PC_Sun_0', 'MP_Sun_MC', 'RP_Moon_Asc', 'N_Pars Fortuna_0', 'N_Asc_0', 'N_MC_0', 'N_North Node_0'].forEach((id)=>texts.add(pdPointShortName(id)));
		expect(toEn('顺向 8°34′ 木星 180° → 天王星', 'direction')).toBe('Direct 8°34′ Jupiter 180° → Uranus');
		expect(['顺推', '逆推', '逆向 0°47′ 太阳 → 月亮'].map((t)=>toEn(t, 'direction'))).toEqual(['Direct', 'Converse', 'Converse 0°47′ Sun → Moon']);      // 与头显里、方法表里的说法是同一对
		expect(toEn('★天狼右60°', 'direction')).toBe('★Sirius dexter 60°');
		expect(toEn('恒星 天狼的60度右相位处', 'direction')).toBe('At the dexter 60° aspect of Star Sirius');
		expect(texts.size).toBeGreaterThan(400);
		expect([...texts].filter((t)=>CJK.test(toEn(t, 'direction')))).toEqual([]);
	});
});

test('推运方法小表:此刻不起作用的项,悬停提示是两行(为什么、它管什么),每一行都有英文', ()=>{
	const { PdExtensionBody } = require('../../components/astro/PdExtensionPanel');
	const { SUPPORTED_PD_TYPES, SUPPORTED_PD_PROJECTIONS, pdExtraSettingsDefaults } = require('../../utils/primaryDirectionSync');
	const titles = new Set(), box = document.createElement('div');
	SUPPORTED_PD_TYPES.forEach((pdtype)=>SUPPORTED_PD_PROJECTIONS.forEach((projection)=>{
		act(()=>{ ReactDOM.render(<PdExtensionBody significators={[]} promissorTypes={[]} extraSettings={pdExtraSettingsDefaults()} onExtraSettingChange={()=>{}} inertContext={{ pdtype, projection, geometry: 'classic', timeKey: 'Naibod' }} />, box); });
		box.querySelectorAll('[title]').forEach((el)=>titles.add(el.getAttribute('title')));
	}));
	act(()=>{ ReactDOM.unmountComponentAtNode(box); });
	const two = [...titles].filter((t)=>t.includes('\n'));
	expect(two.length).toBeGreaterThan(6);
	expect(two.filter((t)=>{ const e = toEn(t, 'direction'); return CJK.test(e) || e.split('\n').length !== 2; })).toEqual([]);
	expect(toEn('只对度数Key「真太阳弧 / Van Dam」起作用\n张三', 'direction')).toBe('只对度数Key「真太阳弧 / Van Dam」起作用\n张三');      // 有一行译不出:整段原样
});

test('页面外框没标分区、弹层挂在 body 下:都按眼下开着的那一页译;换了页就换译法', async ()=>{
	const { MODULES } = require('../questModules');
	const { applyScriptMode, UI_EN, SCRIPT_HANS } = require('../../utils/scriptMode');
	const panes = MODULES.map((m)=>{
		const src = fs.readFileSync(path.resolve(__dirname, `../panes/${{ planetarium: 'PlanetariumPane', chart3d: 'Chart3DPane', pdsphere: 'PdSpherePane' }[m.key]}.js`), 'utf8');
		expect(src).toContain(`className="quest-pane quest-pane-${m.key}"`);      // 外框的类名改了,这里先知道
		return [m.key, m.page];
	});
	const want = { planetarium: ['Zenith', 'By Sign'], astrochart3D: ['Midheaven', 'By Sign'], direction: ['Midheaven', 'By Sign'] };
	await applyScriptMode(UI_EN);
	try{
		for(const [key, page] of panes){
			document.body.innerHTML = `<div class="quest-pane quest-pane-${key}"><p>天顶</p></div>`;
			const pop = document.createElement('div');
			pop.innerHTML = '<span>随星座</span>';
			document.body.appendChild(pop);
			await new Promise((r)=>setTimeout(r, 30));      // eslint-disable-line no-await-in-loop
			expect([document.querySelector('.quest-pane p').textContent, pop.textContent]).toEqual(want[page]);
		}
		// 换走了还留在页面上的一页(藏着,排在前头也不算)
		document.body.innerHTML = '<div class="quest-slot is-parked"><div class="quest-pane quest-pane-planetarium"></div></div><div class="quest-slot"><div class="quest-pane quest-pane-chart3d"></div></div>';
		expect(toEn('天顶 ')).toBe('Midheaven ');
		document.body.innerHTML = '';
		expect(toEn('天顶', 'planetarium')).toBe('Zenith');
		expect(toEn('天顶')).toBe('Midheaven');
	}finally{
		document.body.innerHTML = '';
		await applyScriptMode(SCRIPT_HANS);
	}
});
