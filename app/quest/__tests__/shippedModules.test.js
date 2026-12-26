/**
 * @jest-environment node
 */
// 构建配置里记「脚本打进了哪些文件」的那个插件(.umirc.quest.js):第三方声明按它列,漏一个包就少一份署名。拿真的 webpack 打一小段来看
import fs from 'fs';
import os from 'os';
import path from 'path';
import cfg from '../../../.umirc.quest';

const UI = path.resolve(__dirname, '../../..');

test('合并在一起的、分包里的、包里头套着的都记下;没打进去的不记', async ()=>{
	let plugin = null;
	const pack = require('@umijs/deps/compiled/webpack');
	pack.init(false);
	// 只要那一个插件;桌面版的配置链一概应付过去
	const chain = new Proxy(()=>{}, { apply: ()=>chain, get: (t, k)=>(k === 'plugin' ? (name)=>({ use: (C)=>{ if(name === 'quest-modules'){ plugin = new C(); } } }) : chain) });
	cfg.chainWebpack(chain, { webpack: pack.default });
	expect(plugin).toBeTruthy();
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quest-modules-'));
	const entry = path.join(UI, 'src/quest/questStorageKeys.js');
	fs.writeFileSync(path.join(dir, 'in.js'), `import ${JSON.stringify(entry)};\nimport { isElement } from ${JSON.stringify(path.join(UI, 'node_modules/react-is'))};\nimport(${JSON.stringify(path.join(UI, 'node_modules/classnames'))}).then((m)=>console.log(m, isElement));\n`);
	const stats = await new Promise((ok, no)=>pack.default({ mode: 'production', context: dir, entry: path.join(dir, 'in.js'), output: { path: dir, filename: 'out.js' }, plugins: [plugin], optimization: { minimize: false } }, (e, s)=>(e ? no(e) : ok(s))));
	expect(stats.compilation.errors).toEqual([]);
	const list = JSON.parse(fs.readFileSync(path.join(dir, 'modules.json'), 'utf8'));
	fs.rmSync(dir, { recursive: true });
	expect(list).toContain('src/quest/questStorageKeys.js');
	expect(list.some((f)=>/^node_modules\/react-is\/(index|cjs\/.*)\.js$/.test(f))).toBe(true);
	expect(list).toContain('node_modules/classnames/index.js');
	expect(list.filter((f)=>f.startsWith('/') || /antd|umi/.test(f))).toEqual([]);
	expect(list).toEqual([...list].sort());
}, 60000);
