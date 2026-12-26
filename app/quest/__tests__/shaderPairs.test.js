// 一个着色器分两段写,两段都声明的量,类型与数组长短得一样:不一样显卡就不收,那一样东西整个画不出来(没有显卡的测试看不见)。
import * as THREE from 'three';
import { loadCatalog } from './helpers/skyWorld';
import { ballWorld, paperPens } from './helpers/ballWorld';
import { LAYER_ROWS } from '../../components/astro3d/skyball/settings';

const mockMade = [];
jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);
	const { RawShaderMaterial } = m.exports;
	return Object.assign({}, m.exports, { RawShaderMaterial: class extends RawShaderMaterial{ constructor(o){ super(o); mockMade.push(this); } } });
});
jest.mock('../../services/planetarium', ()=>({ fetchPlanetariumState: jest.fn(()=>new Promise(()=>{})), fetchPlanetariumEphemeris: jest.fn(()=>new Promise(()=>{})) }));

// 声明的量:名字 → 类型与长短
function uniforms(code){
	const out = {};
	(code.replace(/\/\/.*$/gm, '').match(/uniform\s+[^;]+;/g) || []).forEach((line)=>{
		const [, type, names] = line.match(/uniform\s+(?:(?:highp|mediump|lowp)\s+)?(\w+)\s+([^;]+);/);
		names.split(',').forEach((n)=>{ const [, name, size] = n.trim().match(/^(\w+)\s*(\[[^\]]*\])?$/); out[name] = `${type}${size || ''}`; });
	});
	return out;
}
const odd = (m)=>{ const a = uniforms(m.vertexShader), b = uniforms(m.fragmentShader); return Object.keys(a).filter((k)=>b[k] && b[k] !== a[k]).map((k)=>`${k}: ${a[k]} / ${b[k]}`); };

test('认得出不一样的', ()=>{
	expect(odd({ vertexShader: 'uniform mat3 a[9];uniform vec4 b;', fragmentShader: 'uniform mat3 a[8];\nuniform vec4 b, c;' })).toEqual(['a: mat3[9] / mat3[8]']);
	expect(odd({ vertexShader: 'uniform highp vec4 b;', fragmentShader: 'uniform vec4 b;' })).toEqual([]);
});

test('浑天仪:图层全开,每个着色器两段对得上', async ()=>{
	const pens = paperPens(), w = ballWorld(THREE, await loadCatalog(), { layers: Object.fromEntries(LAYER_ROWS.flatMap((g)=>g.rows || g.items || [g]).map((x)=>[x.key || x[0], true])) });
	expect(mockMade.length).toBeGreaterThan(8);
	expect(mockMade.flatMap(odd)).toEqual([]);
	w.close(); pens.mockRestore();
});
