// 天文馆交给头显的「天空几何与时钟」(拖太阳 / 月亮改时间、描二十八宿用),只读天文馆组件已有的东西:
//   · 当前显示时刻与观测点(渲染器每次投影时记下的读数上下文 _readoutJd / _readoutObserver,与「点空白处读坐标」同一套)
//   · 坐标换算一律用天文馆自己的函数(skyMath / planetariumProjection),不另写一份
//   · 拖动中的预览 = 天文馆播放时用的本地投影(updateProjectedTime,只挪画面、不发请求);松手按单步(stepTime)落定
// 场景坐标就是 Babylon 世界坐标(天球心在原点;头显那边挪的是人,不挪天)。
import { skyDirectionFromVector, horizontalToEquatorial, equatorialToEcliptic, toSkyVector } from '../../components/planetarium/babylon/skyMath';
import { projectedEquatorialItem, riseTransitSet } from '../../components/planetarium/planetariumProjection';
import { LINE_RADIUS, BODY_RADIUS } from '../../components/planetarium/babylon/constants';
import { skyStepArgs } from '../questXrBridge';

export const TRACE_RADIUS = LINE_RADIUS + 26;   // 描星宿的星与线:与天文馆画星官的那层同一半径
export const SKY_BODY_RADIUS = BODY_RADIUS;

export function planetariumSky(inst){
	const R = ()=>(inst && !inst._isUnmounted ? inst.renderer : null);
	const BAB = ()=>(typeof window !== 'undefined' && window.BABYLON) || null;
	const fields = ()=>(typeof inst.getEffectiveFields === 'function' ? inst.getEffectiveFields() : inst.props && inst.props.fields);
	let restoreTo = null;
	let restoreSpeed = 0;   // 拖之前在播的那一档:作废时接着播
	return {
		bodyRadius: SKY_BODY_RADIUS,
		// 此刻画面上的时刻与观测点:{ jd, obs, refr };还没投影过返回 null
		frame(){
			const r = R();
			if(!r || !Number.isFinite(Number(r._readoutJd)) || !r._readoutObserver){
				return null;
			}
			return { jd: Number(r._readoutJd), obs: r._readoutObserver, refr: typeof r.refractionActive === 'function' ? !!r.refractionActive() : true };
		},
		// 一颗星(J2000 赤经赤纬;ofDate = 当日历元的)在 f 那一刻的场景位置(半径 radius)与视高度
		project(star, f, radius = TRACE_RADIUS){
			if(!f || !BAB()){
				return null;
			}
			const p = projectedEquatorialItem({ ra: star.ra, decl: star.decl, ...(star.ofDate ? {} : { epoch: 'J2000' }) }, f.jd, f.obs, f.refr);
			const v = toSkyVector(p, radius);
			return { x: v.x, y: v.y, z: v.z, alt: Number(p.altitudeAppa) };
		},
		// 赤经赤纬(当日历元)在 f 那一刻之后:几小时后升起、几小时后最高、最高多少度;never = 在这个纬度升不起来
		risings(ra, decl, f){
			const day = 24 / 1.00273791;   // 恒星转一圈
			const r = riseTransitSet(ra, decl, f.jd, f.obs);
			const ahead = (jd)=>(((jd - f.jd) * 24) % day + day) % day;
			return {
				never: !!r.neverRises,
				rise: Number.isFinite(r.riseJd) ? ahead(r.riseJd) : null,
				top: ahead(r.transitJd),
				topAlt: 90 - Math.abs(Number(f.obs.lat) - decl),
			};
		},
		// 场景里的一个方向,按 f 那一刻换成赤经、赤纬与黄经(度)
		angles(dir, f){
			const B = BAB();
			if(!B || !f || !dir){
				return null;
			}
			const h = skyDirectionFromVector(new B.Vector3(dir.x, dir.y, dir.z));
			const eq = h ? horizontalToEquatorial(h.altitudeAppa, h.azimuth, f.jd, f.obs, f.refr) : null;
			if(!eq){
				return null;
			}
			const ec = equatorialToEcliptic(eq.ra, eq.decl, f.jd);
			return { ra: eq.ra, decl: eq.decl, lon: ec ? ec.lon : null };
		},
		clock: {
			// 开始拖:在播就先停下;返回起点时刻(画面上这一帧)
			begin(){
				if(!inst || inst._isUnmounted || !inst.state){
					return null;
				}
				const t = inst.playbackLastFrameTime || inst.state.time;
				restoreSpeed = Number(inst.state.speed || 0);
				if(restoreSpeed !== 0 && typeof inst.changeSpeed === 'function'){
					try{ inst.changeSpeed(0); }catch(e){ /* 停不下也照样拖 */ }
				}
				restoreTo = t && t.clone ? t.clone() : null;
				return restoreTo ? restoreTo.clone() : null;
			},
			// 预览挪了 hours 小时的天空(只投影,不改状态);返回那一刻的钟面文字
			preview(base, hours){
				const r = R();
				if(!r || !base || typeof base.clone !== 'function' || !inst.state || !inst.state.data){
					return '';
				}
				const t = base.clone();
				t.add(hours, 'h');   // 在儒略日轴上加,jdn 随之更新
				try{
					r.updateProjectedTime(t, fields());
				}catch(e){
					return '';
				}
				return t.format ? t.format('YYYY-MM-DD HH:mm') : '';
			},
			// 落定:从起点挪 hours 小时(与面板「+1 时」同一个单步方法:停播、本地外推、再校准落地)
			commit(hours){
				if(!inst || inst._isUnmounted || !Number.isFinite(hours)){
					return false;
				}
				const args = Math.abs(hours) < 1 / 120 ? null : skyStepArgs(inst.playbackLastFrameTime || inst.state.time, hours, 'h');
				if(args){
					restoreTo = null;
					restoreSpeed = 0;   // 落定了新时刻:停在那里(与面板单步一样)
					inst.stepTime(args[0], args[1]);
					return true;
				}
				this.cancel();   // 没挪(或挪出可排年代):画面回到原来的时刻、接着播
				return false;
			},
			// 作废(系统菜单盖上来、沉浸结束):画面回到起点
			cancel(){
				const r = R();
				const t = restoreTo || (inst && inst.state && inst.state.time);
				const speed = restoreSpeed;
				restoreTo = null;
				restoreSpeed = 0;
				if(r && t){
					try{ r.updateProjectedTime(t, fields()); }catch(e){ /* 已卸载 */ }
				}
				if(speed !== 0 && inst && !inst._isUnmounted && typeof inst.changeSpeed === 'function'){
					try{ inst.changeSpeed(speed); }catch(e){ /* 播不起来就停着 */ }
				}
			},
		},
	};
}
