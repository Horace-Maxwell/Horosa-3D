// 两只眼此刻各画多大一块、一弧度多少像素、合起来看得见多宽(帧率保底会缩小渲染区域:每帧现读)。
const MARGIN_DEG = 6;       // 两眼的中线略有出入、头还在动:多算一圈

// cam = three 的头显相机(cameras = 每只眼一台);写进 out:{ width, height, pxPerRad, fovDeg }。还读不到 = false(out 不动)
export function readEyes(cam, out){
	const list = cam && cam.cameras && cam.cameras.length ? cam.cameras : null;
	const vp = list && list[0].viewport;
	if(!vp || !(vp.z > 0) || !(vp.w > 0)){
		return false;
	}
	out.width = vp.z;
	out.height = vp.w;
	let tx = 0;
	let ty = 0;
	for(let i = 0; i < list.length; i += 1){
		const m = list[i].projectionMatrix && list[i].projectionMatrix.elements;
		if(!m || !m[0] || !m[5]){ continue; }
		// 视锥左右、上下各不一样宽(靠鼻梁的一侧窄):取最宽的那边
		tx = Math.max(tx, Math.abs((1 + m[8]) / m[0]), Math.abs((m[8] - 1) / m[0]));
		ty = Math.max(ty, Math.abs((1 + m[9]) / m[5]), Math.abs((m[9] - 1) / m[5]));
		if(i === 0){ out.pxPerRad = out.height / 2 * m[5]; }
	}
	if(tx > 0){ out.fovDeg = Math.min(175, 2 * Math.atan(Math.hypot(tx, ty)) * 180 / Math.PI + MARGIN_DEG); }
	return true;
}
