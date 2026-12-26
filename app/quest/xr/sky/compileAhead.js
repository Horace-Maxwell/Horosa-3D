// 单独一个文件:放大镜(three/lens.js)也用它,而那一份 3D 星盘、主限天球都要装,不能把整套天空的着色器一起带过去。
import * as THREE from 'three';

// 着色器头一回用时显卡现编,画它的那一帧就卡在那儿。先交给后台编,编好以前这个网格藏着不画:
// 每帧问一次返回的函数,true = 拿得出来了。显卡一直不说编好:等 LONGEST 毫秒照画,顶多卡那一下。
// 不用 renderer.compileAsync:它自己拿定时器轮询,编到一半退出模块、材质已经收掉时会在定时器里抛错,没人接得住
const LONGEST = 2500;
export function compileAhead(renderer, object){
	let left = null;
	let since = 0;
	return ()=>{
		if(left ? !left.size : !(renderer && renderer.compile && renderer.properties)){ return true; }
		if(!left){
			since = performance.now();
			try{ left = renderer.compile(object, new THREE.PerspectiveCamera()); }catch(e){ left = new Set(); }
			return !left.size;
		}
		left.forEach((m)=>{ const p = renderer.properties.get(m).currentProgram; if(!p || p.isReady()){ left.delete(m); } });
		if(performance.now() - since > LONGEST){ left.clear(); }
		return !left.size;
	};
}
