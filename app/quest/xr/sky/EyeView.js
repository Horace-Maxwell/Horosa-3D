// 给眼睛用的那扇「窗」:主仓的 SkyView 是一张平面画面,朝哪看、多大视场都从它问。头显里没有画面边,
// 所以分成两件事:fov = 按多大视场决定标到几等、写哪些名字(肉眼 = 60 度);span = 真正铺开多宽(比头显看得见的再宽一圈,转头时名字已经在了)。
// 从外面看一颗球时:ball = 球半径 ÷ 眼睛到球心的距离。主仓从外面看用的是平行投影(正好半个球);眼睛看球是透视,离得越近看见的越少。
import { SkyView } from '../../../components/planetarium/sky/view';
import { apply, applyT } from '../../../components/planetarium/sky/vec';

export const UNIT = 573;                 // 一弧度多少格:一格 = 0.1 度
const EDGE = 0.05;                       // 名字离球边还有这么一点就不写了,贴着边的字是斜的、又挤

export class EyeView extends SkyView{
	setup({ fov = 60, span = 150, ball = 0 }){
		this.fov = fov;
		this.span = span;
		this.globe = ball > 0;
		this.near = Math.min(0.96, ball);
		const side = ball ? 2 * UNIT * this.near / Math.sqrt(1 - this.near * this.near) : UNIT * 4 * Math.tan(span * Math.PI / 720);
		this.width = side; this.height = side;
		this.refresh();
		return this;
	}

	globeSpan(){ return 1; }

	refresh(){
		const f = this.fov;
		if(this.span && !this.globe){ this.fov = this.span; }
		super.refresh();
		this.fov = f;
		if(this.globe){ this.pxPerRad = UNIT * this.near / (1 - this.near); }        // 正对着的那一点,球面上一弧度多少格
	}

	toScreen(h){
		if(!this.globe){ return super.toScreen(h); }
		const v = apply(this.matrix, h), k = this.near;
		if(v[2] < k + EDGE){ return null; }
		const s = UNIT * k / (1 - v[2] * k);
		return [this.width / 2 - v[0] * s, this.height / 2 - v[1] * s, v[2]];
	}

	fromScreen(x, y){
		if(!this.globe){ return super.fromScreen(x, y); }
		const a = (this.width / 2 - x) / UNIT, b = (this.height / 2 - y) / UNIT, k = this.near, n = a * a + b * b + 1, q = 1 - n * (1 - k * k);
		if(q < 0){ return null; }
		const s = (1 - Math.sqrt(q)) / n;
		return applyT(this.matrix, [a * s / k, b * s / k, (1 - s) / k]);
	}

	radius(){ return this.globe ? Math.acos(this.near) : super.radius(); }
}
