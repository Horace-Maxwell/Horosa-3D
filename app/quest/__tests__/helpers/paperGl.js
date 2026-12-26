// 纸上的 WebGL 2:够真的 three 建渲染器、编着色器、画几遍。linked = 连过的着色器,live = 建了还没删的资源
export function paperGl(canvas){
	const live = new Set(), log = { linked: 0, draws: 0, live, calls: [] }, codes = new Map();
	const code = (k)=>{ if(!codes.has(k)){ codes.set(k, 0x9000 + codes.size); } return codes.get(k); };
	const gl = new Proxy({ canvas, drawingBufferWidth: 4, drawingBufferHeight: 4, log }, { get(t, k){
		if(k in t){ return t[k]; }
		if(typeof k !== 'string' || k === 'then'){ return undefined; }
		if(/^[A-Z][A-Z0-9_]*$/.test(k)){ return code(k); }
		if(k === 'getParameter'){ return (p)=>(p === code('VERSION') ? 'WebGL 2.0' : p === code('SCISSOR_BOX') || p === code('VIEWPORT') ? [0, 0, 4, 4] : 16); }
		if(k === 'getContextAttributes'){ return ()=>({ antialias: true, alpha: true, depth: true, stencil: false, xrCompatible: true }); }
		if(k === 'getShaderPrecisionFormat'){ return ()=>({ precision: 23, rangeMin: 127, rangeMax: 127 }); }
		if(k === 'getExtension' || k === 'getUniformLocation'){ return ()=>null; }
		if(k === 'getSupportedExtensions'){ return ()=>[]; }
		if(k === 'getProgramParameter'){ return (p, what)=>(what === code('ACTIVE_UNIFORMS') || what === code('ACTIVE_ATTRIBUTES') ? 0 : true); }
		if(k === 'getShaderParameter'){ return ()=>true; }
		if(k === 'getProgramInfoLog' || k === 'getShaderInfoLog'){ return ()=>''; }
		if(k === 'checkFramebufferStatus'){ return ()=>code('FRAMEBUFFER_COMPLETE'); }
		if(k === 'isContextLost'){ return ()=>false; }
		if(k === 'getError'){ return ()=>0; }
		if(/^create/.test(k)){ return ()=>{ const o = { kind: k.slice(6) }; live.add(o); return o; }; }
		if(/^delete/.test(k)){ return (o)=>{ live.delete(o); }; }
		return (...a)=>{ log.calls.push(k); if(k === 'linkProgram'){ log.linked += 1; } if(/^draw(A|E)/.test(k)){ log.draws += 1; } return a.length < 0 ? a : undefined; };
	} });
	return gl;
}
