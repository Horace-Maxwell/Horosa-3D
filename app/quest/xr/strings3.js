// 拨响的相位线怎么抖(three.js,3D 星盘):被拨的那条原线先藏起来,换一根同色的粗线按弦的样子抖、慢慢停下,停了再把原线放回。
// 粗线按像素定宽(与头显里加粗的线同一种画法,见 legible3.js),画在叠画层里(世界坐标)。
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial';
import { STRING_S, STRING_SEGS, wobble, wobbleSide, stringPoints, lineEnds } from './aspectStrum';

const WIDTH_PX = 4.5;

// res() → [每眼宽, 高](像素;还不知道就给 0)
export function createStrings(overlay, res = ()=>[0, 0]){
	const ok = typeof LineSegments2 === 'function' && typeof LineSegmentsGeometry === 'function' && typeof LineMaterial === 'function';
	const live = new Map();   // 相位线 key → { item, t, side, mesh, geo, mat }
	const pts = new Float32Array((STRING_SEGS + 1) * 3);
	const segs = new Float32Array(STRING_SEGS * 6);
	const fill = ()=>{
		for(let i = 0; i < STRING_SEGS; i += 1){
			segs[i * 6] = pts[i * 3];
			segs[i * 6 + 1] = pts[i * 3 + 1];
			segs[i * 6 + 2] = pts[i * 3 + 2];
			segs[i * 6 + 3] = pts[i * 3 + 3];
			segs[i * 6 + 4] = pts[i * 3 + 4];
			segs[i * 6 + 5] = pts[i * 3 + 5];
		}
	};
	const restore = (e)=>{
		if(e.item.line){
			e.item.line.visible = e.wasVisible;
			if(e.item.line.userData){ delete e.item.line.userData.questStrum; }
		}
		if(e.mesh && e.mesh.parent){ e.mesh.parent.remove(e.mesh); }
		if(e.geo){ e.geo.dispose(); }
		if(e.mat){ e.mat.dispose(); }
	};
	return {
		get count(){ return live.size; },
		// 拨一下 item(chartAspects 给的一条);eye = 头位(定抖的方向)
		pluck(item, eye){
			if(!ok || !item || !item.a || !item.b){
				return false;
			}
			let e = live.get(item.key);
			if(!e){
				try{
					const src = item.line && item.line.material;
					const color = src && src.color ? src.color.getHex() : 0xffffff;
					const geo = new LineSegmentsGeometry();
					stringPoints(item.a, item.b, { x: 0, y: 0, z: 0 }, 0, pts);
					fill();
					geo.setPositions(segs);
					const mat = new LineMaterial({ color, linewidth: WIDTH_PX, transparent: true, opacity: 1, depthTest: false, depthWrite: false, worldUnits: false });
					const [w, h] = res();
					mat.resolution.set(w > 0 ? w : 2000, h > 0 ? h : 2000);
					const mesh = new LineSegments2(geo, mat);
					mesh.frustumCulled = false;
					mesh.renderOrder = 10002;
					overlay.add(mesh);
					e = { item, t: 0, side: null, mesh, geo, mat, wasVisible: item.line ? item.line.visible !== false : true };
					live.set(item.key, e);
				}catch(err){
					return false;   // 抖不起来:声音照样响
				}
			}
			e.item = { ...item, line: e.item.line || item.line };
			e.t = 0;
			e.side = wobbleSide(item.a, item.b, eye || { x: 0, y: 1.6, z: 0 });
			if(e.item.line){
				e.item.line.visible = false;
				if(e.item.line.userData){ e.item.line.userData.questStrum = true; }   // 相位线表照样算它(见 chartAspects)
			}
			return true;
		},
		step(dt){
			if(!live.size){
				return;
			}
			const [w, h] = res();
			live.forEach((e, key)=>{
				e.t += Math.max(0, dt || 0);
				if(e.t > STRING_S){
					restore(e);
					live.delete(key);
					return;
				}
				// 天球这时可能刚转过(拇指划、摇杆):两端按线此刻的世界位置算
				const ends = lineEnds(e.item.line);
				if(ends){
					e.item.a = ends.a;
					e.item.b = ends.b;
				}
				stringPoints(e.item.a, e.item.b, e.side, wobble(e.t), pts);
				fill();
				const ib = e.geo.attributes && e.geo.attributes.instanceStart && e.geo.attributes.instanceStart.data;
				if(ib && ib.array && ib.array.length === segs.length){
					ib.array.set(segs);
					ib.needsUpdate = true;
				}else{
					e.geo.setPositions(segs);
				}
				if(w > 0 && (e.mat.resolution.x !== w || e.mat.resolution.y !== h)){ e.mat.resolution.set(w, h); }
				e.mat.opacity = 0.6 + 0.4 * Math.max(0, 1 - e.t / STRING_S);
			});
		},
		clear(){
			live.forEach(restore);
			live.clear();
		},
	};
}
