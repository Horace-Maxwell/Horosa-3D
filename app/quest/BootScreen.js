// 头显版启动屏:计算引擎在本机起来之前的那几秒。一条黄道弧随阶段走完;失败时说清原因与下一步。
import { XQButton } from '../components/xq-ui';

const STEPS = [
	{ key: 'runtime', label: '载入计算环境' },
	{ key: 'packages', label: '载入星历与依赖' },
	{ key: 'source', label: '载入排盘程序' },
];
const ORDER = ['idle', 'starting', 'runtime', 'packages', 'source', 'ready'];

function stepState(stage, key){
	const at = ORDER.indexOf(stage);
	const me = ORDER.indexOf(key);
	if(stage === 'failed'){
		return 'idle';
	}
	// stage = 刚完成的阶段(starting = 刚开始):runtime 完成 → 正在 packages
	if(at >= me){
		return 'done';
	}
	if(at === me - 1){
		return 'active';
	}
	return 'idle';
}

export default function BootScreen({ engine, onRetry }){
	const stage = (engine && engine.stage) || 'idle';
	const doneCount = STEPS.filter((s)=>stepState(stage, s.key) === 'done').length;
	// 黄道弧:半径 120 的圆,按完成阶段数铺开(首段起步给一点,免得空着像卡住)
	const C = 2 * Math.PI * 120;
	const frac = stage === 'failed' ? 0 : Math.max(0.06, doneCount / STEPS.length);
	const failed = stage === 'failed';
	return (
		<div className="quest-boot" role="status" aria-live="polite">
			<svg className="quest-boot-orbit" viewBox="0 0 300 300" aria-hidden="true">
				<circle className="quest-boot-orbit-track" cx="150" cy="150" r="120" />
				<circle
					className="quest-boot-orbit-arc"
					cx="150" cy="150" r="120"
					strokeDasharray={`${C * frac} ${C}`}
					transform="rotate(-90 150 150)"
				/>
				<circle className="quest-boot-orbit-sun" cx="150" cy="150" r="7" />
			</svg>
			<div className="quest-boot-copy">
				<div className="quest-boot-title">星阙 3D</div>
				{failed ? (
					<div className="quest-boot-error">
						<div className="quest-boot-error-head">计算引擎没能启动</div>
						<div className="quest-boot-error-detail">{engine.error}</div>
						<div className="quest-boot-error-hint">多半是首次载入时网络中断、文件没下载完整。连上网络后重新载入;载入完成一次之后就能完全离线使用。</div>
						<XQButton type="primary" size="large" onClick={onRetry}>重新载入</XQButton>
					</div>
				) : (
					<ol className="quest-boot-steps">
						{STEPS.map((s)=>{
							const st = stepState(stage, s.key);
							return (
								<li key={s.key} className={`quest-boot-step is-${st}`}>
									<span className="quest-boot-step-mark" aria-hidden="true" />
									<span className="quest-boot-step-label">{s.label}</span>
									{st === 'done' && engine.timings && engine.timings[s.key] !== undefined ? (
										<span className="quest-boot-step-ms">{(engine.timings[s.key] / 1000).toFixed(1)} 秒</span>
									) : null}
								</li>
							);
						})}
					</ol>
				)}
				{failed ? null : <div className="quest-boot-note">全部计算都在这台头显上完成,不联网、不上传任何数据</div>}
			</div>
		</div>
	);
}
