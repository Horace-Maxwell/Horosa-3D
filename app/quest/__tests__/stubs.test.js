// 顶替桌面版的几件空替身(app/quest/stubs,由 .umirc.quest.js 换上):原件还在、别处从它们那里取的名字替身都有
import fs from 'fs';
import path from 'path';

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
])('%s:原件在,用到的名字替身都给了', (stub, original)=>{
	const have = exportsOf(read(`quest/stubs/${stub}.js`));
	const need = wanted(stub);
	expect(need.length).toBeGreaterThan(0);
	expect(exportsOf(read(original))).toEqual(expect.arrayContaining(have));
	expect(have).toEqual(expect.arrayContaining(need));
});

test('整站对照表:桌面版还是只在切语言档时按需载入(头显版从不切)', ()=>{
	const code = read('utils/scriptMode.js');
	['hantConverter', 'enConverter'].forEach((n)=>{
		expect(fs.existsSync(path.join(SRC, `utils/scriptConvert/${n}.js`))).toBe(true);
		expect(code).toMatch(new RegExp(`import\\([^)]*scriptConvert/${n}'\\)`));
		expect(code).not.toMatch(new RegExp(`from '\\./scriptConvert/${n}'`));
	});
	expect(read('quest/questBoot.js') + read('quest/QuestApp.js')).not.toMatch(/bootScriptMode|setScriptMode/);
});

test('node-forge:网络层只拿它给请求签名(sha256),替身给了这一个入口', ()=>{
	const uses = [...read('utils/request.js').matchAll(/forge\.([\w.]+)/g)].map((m)=>m[1]);
	expect(new Set(uses)).toEqual(new Set(['md.sha256.create']));
	expect(read('quest/stubs/nodeForge.js')).toContain('export const md = { sha256: { create:');
});

test('配置里换上的就是这几件,替身文件都在', ()=>{
	const conf = fs.readFileSync(path.join(SRC, '../.umirc.quest.js'), 'utf8');
	const used = [...conf.matchAll(/, '(\w+)'\],/g)].map((m)=>m[1]).sort();
	const files = fs.readdirSync(path.join(SRC, 'quest/stubs')).map((f)=>f.replace(/\.js$/, '')).sort();
	expect(used).toEqual(files);
});
