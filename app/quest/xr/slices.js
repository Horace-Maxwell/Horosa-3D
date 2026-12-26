// 长活切成一小段一小段地做:每段约一毫秒,之间让出来,头显的画面不停(查城市那边是同一个节拍)。
//   step() 做一小份,返回 true = 全做完了;gone() 为真 = 不用做了。做完返回 true,半路不要了返回 false
export const SLICE_MS = 1;
const breathe = ()=>new Promise((r)=>{ setTimeout(r, 0); });
export async function inSlices(step, { gone = ()=>false, slice = SLICE_MS } = {}){
	let since = performance.now();
	while(!gone()){
		if(step()){ return true; }
		if(performance.now() - since > slice){ await breathe(); since = performance.now(); }      // eslint-disable-line no-await-in-loop
	}
	return false;
}
