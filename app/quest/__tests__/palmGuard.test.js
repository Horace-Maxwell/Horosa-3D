// 掌心朝着脸的手让给系统:朝向算得对(左右手、哪边是掌心),门槛两头不来回跳
import { createPalmGuard, FACE_OFF, FACE_ON, KEEP_MS, palmFacing } from '../xr/palmGuard';

const HEAD = { x: 0, y: 1.6, z: 0 };
// 手竖在眼前 40 厘米,绕竖轴转过 yaw 度(0 = 掌心正对着脸)
const hand = (side, yaw)=>{
	const a = yaw * Math.PI / 180, s = side === 'left' ? 1 : -1, w = { x: 0, y: 1.555, z: -0.4 }, at = (k, up)=>({ x: w.x + k * Math.cos(a), y: w.y + up, z: w.z - k * Math.sin(a) });
	const all = { wrist: w, 'middle-finger-phalanx-proximal': at(0, 0.09), 'index-finger-phalanx-proximal': at(-s * 0.03, 0.09), 'pinky-finger-phalanx-proximal': at(s * 0.03, 0.08) };
	return (n)=>all[n] || null;
};
test.each(['left', 'right'])('%s:掌心对着脸 = 1,侧着 = 0,手背 = -1', (side)=>{
	expect(palmFacing(hand(side, 0), side, HEAD)).toBeCloseTo(1, 2); expect(Math.abs(palmFacing(hand(side, 90), side, HEAD))).toBeLessThan(0.02); expect(palmFacing(hand(side, 180), side, HEAD)).toBeCloseTo(-1, 2);
	expect(palmFacing((n)=>(n === 'wrist' ? null : hand(side, 0)(n)), side, HEAD)).toBeNull(); expect(palmFacing(hand(side, 0), side, null)).toBeNull();
	expect(palmFacing(()=>({ x: 0, y: 1, z: -0.4 }), side, HEAD)).toBeNull();      // 关节叠成一点:说不出朝哪,不拦
});
test('转过来才拦、转开一截才放;手跟丢一会儿照刚才的算,久了才放;两只手各管各的', ()=>{
	const g = createPalmGuard(), deg = (k)=>Math.acos(k) * 180 / Math.PI, look = (yaw, now = 0)=>g.look('r', hand('right', yaw), 'right', HEAD, now), gone = (now)=>g.look('r', ()=>null, 'right', HEAD, now);
	expect(look(deg(FACE_ON) + 2)).toBe(false); expect(look(deg(FACE_ON) - 2)).toBe(true); expect(look(deg(FACE_OFF) - 2)).toBe(true); expect(g.facing('r')).toBe(true); expect(g.facing('l')).toBe(false);
	expect(look(deg(FACE_OFF) + 2)).toBe(false); expect(look(deg(FACE_OFF) - 2)).toBe(false); expect(gone(0)).toBe(false);
	look(0, 100); expect(gone(120)).toBe(true); expect(gone(100 + KEEP_MS)).toBe(true); expect(gone(101 + KEEP_MS)).toBe(false); look(0, 900); g.drop('r'); expect(g.facing('r')).toBe(false);
});
