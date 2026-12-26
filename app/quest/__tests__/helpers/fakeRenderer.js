// 只管编着色器的一块假显卡:交代编的都记下名字(sent);done 拨成 true 才算编好
export function fakeRenderer(){
	const props = new Map();
	const r = {
		sent: [], done: false,
		properties: { get: (m)=>{ if(!props.has(m)){ props.set(m, {}); } return props.get(m); } },
		compile(object){
			const mine = new Set();
			object.traverse((m)=>{ if(m.material){ mine.add(m.material); r.sent.push(m.name); r.properties.get(m.material).currentProgram = { isReady: ()=>r.done }; } });
			return mine;
		},
		initTexture(){},
	};
	return r;
}
