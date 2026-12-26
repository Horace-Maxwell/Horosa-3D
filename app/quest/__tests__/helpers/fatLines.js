// three 自己的粗线那几个模块:测试环境把 examples/jsm 全指到空壳,这里从源码拼出真的(只去掉 import / export)。
// 用法:three 与 examples/jsm 指着同一个空壳文件,所以在 jest.mock('three', …) 里把这几样并进去就都有了(见 plainStyle.test.js)。
import fs from 'fs';
import path from 'path';

const DIR = path.join(process.cwd(), 'node_modules/three/examples/jsm/lines'), ORDER = ['LineSegmentsGeometry', 'LineMaterial', 'LineSegments2', 'LineGeometry', 'Line2'];
export function fatLines(THREE){
	const made = { __esModule: true, OrbitControls: class {} };
	ORDER.forEach((name)=>{
		const src = fs.readFileSync(path.join(DIR, `${name}.js`), 'utf8');
		const body = src.replace(/import\s*\{([^}]*)\}\s*from\s*'([^']*)';/g, (m, what, from)=>`const {${what}} = ${from === 'three' ? 'THREE' : 'made'};`).replace(/export\s*\{[^}]*\};?/g, '');
		made[name] = new Function('THREE', 'made', `${body}\nreturn ${name};`)(THREE, made);
	});
	return made;
}
