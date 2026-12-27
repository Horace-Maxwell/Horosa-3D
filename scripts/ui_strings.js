// 从桌面版源码里收「页面上看得见的中文」:字串、模板句(变量记成 {0} {1} …)、JSX 里一行字夹着变量的整行。
// 生成英文表(make_ui_en.mjs)与核对它的单测(uiEnglish.test.js)用同一份,免得一个收得到、另一个收不到。
// 解析器由调用方给(依赖装在桌面版的 node_modules 里):createHarvester({ parser, traverse, src })
const fs = require('fs');
const path = require('path');

const CJK = /[㐀-鿿]/;

// 三个 3D 页面从这几个组件长出来
const PAGES = {
	planetarium: ['components/planetarium/PlanetariumPage.js'],
	astrochart3D: ['components/astro3d/AstroChartMain3D.js'],
	direction: ['components/astro3d/AstroPDSphere.js'],
};
// 头显版打包时换成空替身的(见 app/.umirc.quest.js):原件的字不会出现
const STUBBED = /(ChartServiceErrorModal|utils\/aiCaseShapeMigration|\/idleWarmQueue|\/rsahelper|\/forgeLite|\/backendIdentity|\/pageOwnExport|\/skyExport)$|scriptConvert\//;
// 跟着打包进来、字却不会显示在这三页上的
const UNSEEN = [
	/^constants\/AstroConst\/(indiaOptions|colors)\.js$/, /^constants\/(AstroColor\d|wuxingColors)\.js$/,
	/^components\/astro\/AstroMeaning(Data|Popover)\.js$/,        // 释义浮层:头显版不开(showAstroMeaning = 0)
	/^components\/geomancy\//, /^divination\/data\/(egyptian|houseMeanings|hellenistic)/, /^divination\/zeri\//, /^integrations\//,
	/^utils\/(storageKeyRegistry|safeStorage|localcases|localcharts|localRecordStore|trueRandom|rareChars|classicalParamSpec|customCalibreStores|kentangCaseSave|requestTelemetry|birthTimeKnown|mixinMethods|appearance|caseOutcomeStatus|aiAgent)/,
	/^components\/common\/(MultiInstanceNotice|SystemNotice|recentRecords)\.js$/,
	/^components\/amap\/cityEnglish\.js$/,                         // 地名自己另有英文(按城市库),这里的字是拆地名用的
	/^components\/planetarium\/(sky\/shaders|SkySubject)\.js$/,   // 着色器注释;「看谁的天空」头显版另做
];
// 只有一部分字会显示的:文件 → 收哪几个函数里的(天文馆搜索:别名只用来对字,结果那一行才显示)
const ONLY = { 'components/planetarium/sky/search.js': ['describeEntry'] };
const seen = (rel)=>rel.endsWith('.js') && !UNSEEN.some((re)=>re.test(rel));

// 标着「不随发布走」的段落(/* @…-private:名 */ … /* @…-private:end */ 与 // 写法):不收。留着换行,行号不变
const blank = (m)=>m.replace(/[^\n]/g, '');
const dropPrivate = (code)=>code
	.replace(/\/\*\s*@\w+-private:(?!end)[\s\S]*?@\w+-private:end\s*\*\//g, blank)
	.replace(/^[ \t]*\/\/\s*@\w+-private:(?!end).*\n[\s\S]*?^[ \t]*\/\/\s*@\w+-private:end.*$/gm, blank);

const squeeze = (s)=>s.replace(/\s+/g, ' ').trim();
// JSX 文字的空白按 React 的规矩收
function jsxText(v){
	const lines = v.split(/\r?\n/);
	let last = 0;
	lines.forEach((l, i)=>{ if(/[^ \t]/.test(l)){ last = i; } });
	let out = '';
	lines.forEach((l, i)=>{
		let t = l.replace(/\t/g, ' ');
		if(i !== 0){ t = t.replace(/^ +/, ''); }
		if(i !== lines.length - 1){ t = t.replace(/ +$/, ''); }
		if(t){ out += i !== last ? `${t} ` : t; }
	});
	return out;
}

function createHarvester({ parser, traverse, src }){
	const asts = new Map();
	const parse = (file)=>{
		if(!asts.has(file)){ asts.set(file, parser.parse(dropPrivate(fs.readFileSync(file, 'utf8')), { sourceType: 'module', plugins: ['jsx'] })); }
		return asts.get(file);
	};
	const find = (from, req)=>{
		const p = req.startsWith('@/') ? path.join(src, req.slice(2)) : (req.startsWith('.') ? path.resolve(path.dirname(from), req) : null);
		return p && [p, `${p}.js`, `${p}/index.js`].find((x)=>fs.existsSync(x) && fs.statSync(x).isFile());
	};
	const importsOf = (file)=>{
		const out = [];
		const take = (p)=>{ if(p.node.source){ out.push(p.node.source.value); } };
		traverse(parse(file), {
			ImportDeclaration: take, ExportNamedDeclaration: take, ExportAllDeclaration: take,
			CallExpression(p){
				const a = p.node.arguments[0];
				if((p.node.callee.type === 'Import' || p.node.callee.name === 'require') && a && a.type === 'StringLiteral'){ out.push(a.value); }
			},
		});
		return out;
	};
	// 某一页牵着的全部源文件(相对 src)
	const closure = (page)=>{
		const all = new Set();
		const queue = PAGES[page].map((x)=>path.join(src, x));
		while(queue.length){
			const f = queue.shift();
			if(all.has(f)){ continue; }
			all.add(f);
			if(!f.endsWith('.js')){ continue; }
			importsOf(f).forEach((r)=>{ const t = STUBBED.test(r) ? null : find(f, r); if(t){ queue.push(t); } });
		}
		return [...all].map((f)=>path.relative(src, f)).filter(seen).sort();
	};

	// 一个文件里的字:{ texts:Set, lines:Map(模板句 → { slots:每个变量可能取的字, whole:画出来是不是一整段字 }), scopes:Set(写在 data-horosa-i18n 上的分区) }
	// whole = false 的是 JSX 的一行:几段字各自成节点,整行没有对照时逐段换也行
	const harvest = (rel)=>{
		const texts = new Set();
		const lines = new Map();
		const scopes = new Set();
		const add = (parts, whole)=>{
			let z = '';
			const slots = [];
			parts.forEach((p)=>{ if(typeof p === 'string'){ z += p; }else{ z += `{${slots.length}}`; slots.push(p.alts); } });
			z = squeeze(z);
			if(z.startsWith('#version') || !CJK.test(z.replace(/\{\d+\}/g, ''))){ return; }
			if(!slots.length){ texts.add(z); return; }
			const old = lines.get(z) || { slots: slots.map(()=>new Set()), whole: false };
			slots.forEach((s, i)=>s.forEach((x)=>old.slots[i].add(x)));
			old.whole = old.whole || whole;
			lines.set(z, old);
		};
		const alts = (e)=>{
			if(!e){ return []; }
			if(e.type === 'StringLiteral'){ return [e.value]; }
			if(e.type === 'ConditionalExpression'){ return alts(e.consequent).concat(alts(e.alternate)); }
			return e.type === 'LogicalExpression' ? alts(e.left).concat(alts(e.right)) : [];
		};
		const ofTemplate = (n)=>{
			const out = [];
			n.quasis.forEach((q, i)=>{
				if(q.value.cooked){ out.push(q.value.cooked); }
				const x = n.expressions[i];
				if(x){ out.push(x.type === 'StringLiteral' ? x.value : { alts: alts(x) }); }
			});
			return out;
		};
		const ofSum = (e)=>{
			if(e.type === 'BinaryExpression' && e.operator === '+'){ return ofSum(e.left).concat(ofSum(e.right)); }
			if(e.type === 'StringLiteral'){ return [e.value]; }
			return e.type === 'TemplateLiteral' ? ofTemplate(e) : [{ alts: alts(e) }];
		};
		const only = ONLY[rel];
		traverse(parse(path.join(src, rel)), {
			ImportDeclaration(p){ p.skip(); },
			FunctionDeclaration(p){ if(only && !only.includes(p.node.id.name)){ p.skip(); } },
			VariableDeclaration(p){ if(only && p.parentPath.isProgram()){ p.skip(); } },
			StringLiteral(p){ if(CJK.test(p.node.value)){ texts.add(squeeze(p.node.value)); } },
			TemplateLiteral(p){ add(ofTemplate(p.node), true); },
			BinaryExpression(p){
				if(p.node.operator !== '+' || (p.parent.type === 'BinaryExpression' && p.parent.operator === '+')){ return; }
				const parts = ofSum(p.node);
				if(parts.some((x)=>typeof x === 'string')){ add(parts, true); }
			},
			JSXText(p){ const v = squeeze(jsxText(p.node.value)); if(CJK.test(v)){ texts.add(v); } },
			JSXAttribute(p){
				const v = p.node.value;
				if(p.node.name.name === 'data-horosa-i18n' && v && v.type === 'StringLiteral'){ v.value.split(/\s+/).filter(Boolean).forEach((s)=>scopes.add(s)); }
			},
			// 画布上的字没有元素可标:分区写在画字函数的第五个参数上(chartMeshes.text(字, 字号, 颜色, 字体, 分区))
			CallExpression(p){
				const f = p.node.callee, at = p.node.arguments[4];
				if(!at || f.type !== 'MemberExpression' || f.property.name !== 'text'){ return; }
				(at.type === 'ConditionalExpression' ? [at.consequent, at.alternate] : [at]).forEach((x)=>{ if(x.type === 'StringLiteral' && x.value){ scopes.add(x.value); } });
			},
			// 「第 {n} 宫」渲染成几个相邻的文字节点,显示层先按整行换:照整行收一条
			JSXElement(p){
				const parts = [];
				let words = false;
				p.node.children.forEach((c)=>{
					if(c.type === 'JSXText'){ const v = jsxText(c.value); if(v){ parts.push(v); words = true; } return; }
					if(c.type !== 'JSXExpressionContainer'){ parts.push({ alts: [] }); return; }
					const e = c.expression;
					if(e.type === 'JSXEmptyExpression'){ return; }
					if(e.type === 'StringLiteral'){ parts.push(e.value); }else if(e.type === 'TemplateLiteral'){ parts.push(...ofTemplate(e)); }else{ parts.push({ alts: alts(e) }); }
				});
				if(parts.length > 1 && words){ add(parts, false); }
			},
		});
		return { texts, lines, scopes };
	};
	return { closure, harvest };
}

module.exports = { createHarvester, dropPrivate, PAGES, CJK };
