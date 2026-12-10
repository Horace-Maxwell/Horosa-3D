// 放大镜圆盘的贴图坐标(真 Babylon 7.54.3 NullEngine):Babylon 的 CreateDisc 把顶端对到 v = 0,
// 渲染目标的图 v = 0 是画面底边 —— 不翻镜内上下颠倒。摆正后:顶端 v = 1(画面顶边)、右端 u = 1(画面右边)
import path from 'path';
import { lensDiscUvUpright } from '../xr/babylonXR';

test('放大镜圆盘:顶端取画面顶边、右端取画面右边(镜内不颠倒、不左右反)', ()=>{
	// eslint-disable-next-line global-require
	const B = require(path.resolve(__dirname, '../../../node_modules/babylonjs/babylon.max.js'));
	const scene = new B.Scene(new B.NullEngine());
	const disc = B.MeshBuilder.CreateDisc('d', { radius: 0.2, tessellation: 96, sideOrientation: B.Mesh.DOUBLESIDE }, scene);
	const uvAt = (want)=>{
		const pos = disc.getVerticesData(B.VertexBuffer.PositionKind);
		const uv = disc.getVerticesData(B.VertexBuffer.UVKind);
		for(let i = 0; i < pos.length / 3; i++){
			if(Math.abs(pos[i * 3] - want[0]) < 1e-6 && Math.abs(pos[i * 3 + 1] - want[1]) < 1e-6){
				return [uv[i * 2], uv[i * 2 + 1]];
			}
		}
		return null;
	};
	expect(uvAt([0, 0.2])[1]).toBeCloseTo(0, 5);   // 原样:顶端 v = 0(会颠倒)
	expect(lensDiscUvUpright(B, disc)).toBe(true);
	const near = (got, want)=>want.forEach((w, i)=>expect(got[i]).toBeCloseTo(w, 5));
	near(uvAt([0, 0.2]), [0.5, 1]);
	near(uvAt([0.2, 0]), [1, 0.5]);
	near(uvAt([0, 0]), [0.5, 0.5]);
	expect(lensDiscUvUpright(B, null)).toBe(false);
});
