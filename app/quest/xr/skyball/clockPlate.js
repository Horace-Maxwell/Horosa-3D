// 浑天仪走着、或离开了起盘时刻时,「菜单」把手底下的一小块字:此刻是哪天几点、离起盘多远。面板开着不出(「时间」页上写着)。
// 字变了才重画,一秒最多四回;不该出的时候一次绘制也不多。
import * as THREE from 'three';
import { uiFont } from '../uiFont';
import { toDisplayScript } from '../../../utils/scriptMode';
import { canvasPlane, disposeMesh } from '../three/planes';
import { HANDLE_M } from '../xrPanel';

export const PLATE_W = 520, PLATE_H = 140;
export const PLATE_M = { width: 0.26, height: 0.07 };
const GAP = 0.012;              // 米。与把手之间
const EVERY = 250;              // 毫秒
const FONT = uiFont('"PingFang SC", "Noto Sans SC", "Noto Sans CJK SC", -apple-system');
const DOWN = new THREE.Vector3();

// words = { top: 日期与钟点, sub: 离起盘多远 }
function draw(g, words){
	const r = 30, x = 4, y = 4, w = PLATE_W - 8, h = PLATE_H - 8;
	g.clearRect(0, 0, PLATE_W, PLATE_H);
	g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
	g.fillStyle = 'rgba(18, 16, 13, 0.82)'; g.fill();
	g.lineWidth = 3; g.strokeStyle = 'rgba(216, 171, 82, 0.4)'; g.stroke();
	g.textAlign = 'center'; g.textBaseline = 'middle';
	g.font = `600 48px ${FONT}`; g.fillStyle = '#efe4d2'; g.fillText(words.top, PLATE_W / 2, words.sub ? 48 : 70);
	if(words.sub){ g.font = `500 34px ${FONT}`; g.fillStyle = '#d8ab52'; g.fillText(toDisplayScript(words.sub), PLATE_W / 2, 101); }
}

export class ClockPlate{
	constructor(){ this.mesh = null; this.words = { top: '', sub: '' }; this.at = -1e9; this.painted = 0; }

	/** 每帧一次(把手摆好以后)。on = 该不该出;read() = 上面写什么,只在要重画的时候才问 */
	step(now, handle, on, read){
		const shown = !!on && !!handle && !!handle.parent && handle.visible !== false;
		if(!shown){ if(this.mesh && this.mesh.visible){ this.mesh.visible = false; this.at = -1e9; } return; }
		if(!this.mesh){
			this.mesh = canvasPlane(PLATE_W, PLATE_H, PLATE_M, (g)=>draw(g, this.words), 4);
			if(!this.mesh){ return; }
			this.mesh.name = 'quest-clock';
			handle.parent.add(this.mesh);
		}
		if(now - this.at >= EVERY){
			const next = read();
			this.at = now;
			if(next.top !== this.words.top || next.sub !== this.words.sub){ this.words = next; this.mesh.userData.repaint(); this.painted += 1; }
		}
		// 跟着把手:它在哪、朝哪,这一块就贴在它底下
		this.mesh.quaternion.copy(handle.quaternion);
		this.mesh.position.copy(handle.position).add(DOWN.set(0, -(HANDLE_M.height + PLATE_M.height) / 2 - GAP, 0).applyQuaternion(handle.quaternion));
		this.mesh.visible = true;
	}

	/** 换了语言、简繁:字照新写法重写(正显示着就是这一帧) */
	repaint(){ this.words = { top: '', sub: '' }; this.at = -1e9; }

	drop(){ const m = this.mesh; this.mesh = null; if(m){ if(m.parent){ m.parent.remove(m); } disposeMesh(m); } }
}
