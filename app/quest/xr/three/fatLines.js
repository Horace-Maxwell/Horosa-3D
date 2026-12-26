// 按像素定宽的粗线(LineSegments2 / Line2)在沉浸里每只眼、每面镜子各有各的画布大小。
// three 自带的那一份读的是整张投影层的大小(两只眼并排):竖线比横线细一半,镜子里的线细得看不见。这里换成当下正画的这一块;
// 既没有分眼、也不在画镜子(退出沉浸以后)就照旧走 three 自带的。
const lens = { size: 0 };

// 正在画放大镜:镜面在眼睛里占多少像素(镜头相机没有 viewport,粗线从这里问);画完给 0
export function lensPixels(px){ lens.size = px > 0 ? px : 0; }

function sizeToView(renderer, scene, camera, ...rest){
	const v = camera && camera.viewport;
	const w = v && v.z > 0 ? v.z : lens.size;
	const h = v && v.w > 0 ? v.w : lens.size;
	const u = this.material && this.material.uniforms;
	const r = u && u.resolution && u.resolution.value;
	if(w > 0 && h > 0 && r){
		r.set(w, h);
		return;
	}
	const base = Object.getPrototypeOf(this).onBeforeRender;
	if(typeof base === 'function' && base !== sizeToView){ base.call(this, renderer, scene, camera, ...rest); }
}

export const isFatLine = (o)=>!!(o && (o.isLineSegments2 || o.isLine2));

export function fitFatLine(line){
	if(isFatLine(line) && line.onBeforeRender !== sizeToView){ line.onBeforeRender = sizeToView; }
}
