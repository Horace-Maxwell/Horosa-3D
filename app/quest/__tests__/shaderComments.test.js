// 着色器里的注释不能带英文分号:Babylon 预处理按分号断句,后半截会被当成代码,整块画面变黑(踩过两次)。
// 花括号、井号开头也一样会被当真,一并看着。
import fs from 'fs';
import path from 'path';

const DIR = path.resolve(__dirname, '../xr');

test('每段着色器的注释都干净', ()=>{
	const bad = [];
	let seen = 0;
	fs.readdirSync(DIR).filter((f)=>/\.js$/.test(f)).forEach((f)=>{
		const code = fs.readFileSync(path.join(DIR, f), 'utf8');
		(code.match(/`[^`]*`/g) || []).filter((s)=>/\b(void main|gl_FragColor|uniform |varying |sampler)/.test(s)).forEach((s)=>{
			seen += 1;
			s.split('\n').forEach((line)=>{
				const at = line.indexOf('//');
				if(at >= 0 && /[;{}]/.test(line.slice(at).replace(/\$\{[^}]*\}/g, ''))){ bad.push(`${f}: ${line.trim()}`); }
			});
		});
	});
	expect(seen).toBeGreaterThan(12);
	expect(bad).toEqual([]);
});
