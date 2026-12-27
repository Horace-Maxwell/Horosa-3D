// 顶替桌面版的几件空替身(app/quest/stubs,由 .umirc.quest.js 换上):原件还在、别处从它们那里取的名字替身都有
import fs from 'fs';
import path from 'path';
import { profileToFields } from '../questProfile';

const SRC = path.resolve(__dirname, '../..');
const read = (p)=>fs.readFileSync(path.join(SRC, p), 'utf8');
const exportsOf = (code)=>[...code.matchAll(/^export (?:async )?(?:function|const|let|class) (\w+)/gm)].map((m)=>m[1]).sort();
const walk = (dir)=>fs.readdirSync(dir, { withFileTypes: true }).flatMap((e)=>{
	const p = path.join(dir, e.name);
	if(e.isDirectory()){ return e.name === '__tests__' || e.name === 'quest' || e.name.startsWith('.umi') ? [] : walk(p); }
	return e.name.endsWith('.js') ? [p] : [];
});
// 名字 → 从它那里具名引入的全部名字(静态 import 与 import().then((m)=>m.x))
const wanted = (file)=>{
	const names = new Set();
	walk(SRC).forEach((f)=>{
		const code = fs.readFileSync(f, 'utf8');
		if(!code.includes(file)){ return; }
		for(const m of code.matchAll(new RegExp(`import \\{([^}]*)\\} from '[^']*/${file}'`, 'g'))){
			m[1].split(',').map((x)=>x.trim().split(' as ')[0]).filter(Boolean).forEach((x)=>names.add(x));
		}
		for(const m of code.matchAll(new RegExp(`import\\([^)]*/${file}'\\)\\.then\\(\\((\\w+)\\)=>\\1\\.(\\w+)`, 'g'))){ names.add(m[2]); }
	});
	return [...names].sort();
};

test.each([
	['idleWarmQueue', 'utils/idleWarmQueue.js'],
	['aiCaseShapeMigration', 'utils/aiCaseShapeMigration.js'],
	['rsahelper', 'utils/rsahelper.js'],
	['backendIdentity', 'utils/backendIdentity.js'],
	['pageScreenshot', 'utils/pageScreenshot.js'],
	['pageOwnExport', 'utils/pageOwnExport.js'],
	['skyExport', 'components/planetarium/skyExport.js'],
	['skyMoment', 'utils/skyMoment.js'],
	['projection', 'components/projection/index.js'],
	['flattenMenu', 'components/projection/FlattenMenu.js', 'FlattenMenu'],
	['skySubject', 'components/planetarium/SkySubject.js', 'SkySubject'],
])('%s:原件在,用到的名字替身都给了', (stub, original, file = stub)=>{
	const have = exportsOf(read(`quest/stubs/${stub}.js`)).filter((x)=>x !== 'SUBJECT_MAX');
	const need = wanted(file);
	expect(need.length).toBeGreaterThan(0);
	expect(exportsOf(read(original))).toEqual(expect.arrayContaining(have));
	expect(have).toEqual(expect.arrayContaining(need));
});

test('整站对照表:桌面版还是只在切语言档时按需载入;英文档换上头显版自己那份小表,别的档没有', ()=>{
	const code = read('utils/scriptMode.js');
	['hantConverter', 'enConverter'].forEach((n)=>{
		expect(fs.existsSync(path.join(SRC, `utils/scriptConvert/${n}.js`))).toBe(true);
		expect(code).toMatch(new RegExp(`import\\([^)]*scriptConvert/${n}'\\)`));
		expect(code).not.toMatch(new RegExp(`from '\\./scriptConvert/${n}'`));
	});
	const m = require('../stubs/uiConverter');
	expect(m.default).toBeNull();                              // 繁体 / 日文档:没有对照表,原样显示
	expect(m.toEn('天体清单', 'planetarium')).toBe('Object List');
	['toHant', 'toJa', 'setHelpTable'].forEach((k)=>expect(m[k]).toBeUndefined());
	// 桌面版的语言设置(它自己的存储键)头显版从不写
	const mine = walk(path.join(SRC, 'quest')).map((f)=>fs.readFileSync(f, 'utf8')).join('\n');
	expect(mine).not.toMatch(/\b(bootScriptMode|setScriptMode)\s*\(|horosa\.ui\.script/);
});

test('node-forge:网络层只拿它给请求签名(sha256),替身给了这一个入口;经 forgeLite 一处引', ()=>{
	const uses = [...read('utils/request.js').matchAll(/forge\.([\w.]+)/g)].map((m)=>m[1]);
	expect(new Set(uses)).toEqual(new Set(['md.sha256.create']));
	expect(read('utils/request.js')).toMatch(/from '\.\/forgeLite'/);
	const stub = require('../stubs/nodeForge');   // eslint-disable-line global-require
	expect(typeof stub.default.md.sha256.create).toBe('function');
	expect(()=>stub.default.md.sha256.create()).toThrow(/no server/);
});

test('天文馆此刻的时间地点起成一盘:字段与桌面版那份逐键相同', ()=>{
	const real = require('../../utils/skyMoment');       // eslint-disable-line global-require
	const mine = require('../stubs/skyMoment');          // eslint-disable-line global-require
	const base = profileToFields({ id: 'a', name: '甲', date: '1990-06-15', time: '08:30:00', zone: '+08:00', place: { name: '北京', lat: '39n54', lon: '116e24', gpsLat: 39.9042, gpsLon: 116.4074 } });
	[[-33.8688, 151.2093, '悉尼'], [0.05, -0.05, ''], [89.99, 179.99, 'x']].forEach(([lat, lon, place])=>{
		const at = { time: base.time.value, lat, lon, place };
		expect(mine.fieldsAtMoment(base, at)).toEqual(real.fieldsAtMoment(base, at));
	});
	expect([mine.takeSkyMoment(), mine.skyMomentOfCase({ divTime: '1990-01-01' })]).toEqual([null, null]);
	expect(typeof mine.subscribeSkyMoment(()=>{})).toBe('function');
});

test('盘面用的那一件:三分主星只有盘面来问,答没有', ()=>{
	const uses = walk(path.join(SRC, 'components/astro/chartCircle')).flatMap((f)=>[...fs.readFileSync(f, 'utf8').matchAll(/utils\/triplicityRulers'\)\.(\w+)/g)].map((m)=>m[1]));
	expect(new Set(uses)).toEqual(new Set(['resolveTripletForSign']));
	expect(exportsOf(read('utils/triplicityRulers.js'))).toContain('resolveTripletForSign');
	expect(require('../stubs/triplicityRulers').resolveTripletForSign('Aries')).toBeNull();
	// 别的都是头显里没有的页面(推运设置、AI 分析);换上替身以后它们就拿不到了 —— 多出一处来要看看头显用不用得着
	expect(walk(SRC).filter((f)=>/from '[^']*\/triplicityRulers'|import '[^']*\/triplicityRulers'/.test(fs.readFileSync(f, 'utf8'))).map((f)=>path.relative(SRC, f)).sort()).toEqual([
		'components/astro/AstroTriplicityRulers.js', 'utils/aiAnalysisContext.js', 'utils/aiAnalysisContext/regenChart.js', 'utils/aiTools/settingsFacets.js', 'utils/directionPageSettings.js', 'utils/techniqueMountSettings/astroFields.js',
	]);
});

test('配置里换上的就是这几件,替身文件都在', ()=>{
	const conf = fs.readFileSync(path.join(SRC, '../.umirc.quest.js'), 'utf8');
	const used = [...conf.matchAll(/, '(\w+)'\],/g)].map((m)=>m[1]).sort();
	const files = fs.readdirSync(path.join(SRC, 'quest/stubs')).map((f)=>f.replace(/\.js$/, '')).sort();
	expect(used).toEqual(files);
});

test('换件的规则只认得它要换的那一个引用', ()=>{
	const conf = fs.readFileSync(path.join(SRC, '../.umirc.quest.js'), 'utf8');
	const rules = [...conf.matchAll(/\[(\/.+\/), '(\w+)'\],/g)].map(([, re, stub])=>[new RegExp(re.slice(1, -1)), stub]);
	const of = (request)=>rules.filter(([re])=>re.test(request)).map(([, stub])=>stub);
	expect(of('../projection')).toEqual(['projection']);
	expect(of('../../projection')).toEqual(['projection']);
	expect(of('../projection/FlattenMenu')).toEqual(['flattenMenu']);
	expect(of('./SkySubject')).toEqual(['skySubject']);
	expect(of('../amap/GeoCoordModal')).toEqual(['geoCoordModal']);
	expect(of('../../utils/pageScreenshot')).toEqual(['pageScreenshot']);
	expect(of('./forgeLite')).toEqual(['nodeForge']);
	expect(of('../../../utils/triplicityRulers')).toEqual(['triplicityRulers']);
	// 引擎自己用的投影换算、第三方库里同名的文件不动
	['../../projection/camera', './projection', 'd3-geo/src/projection', './sky/horizon', './sky/projection.js'].forEach((x)=>expect(of(x)).toEqual([]));
});
