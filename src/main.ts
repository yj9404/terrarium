import './style.css';
import { createControls, type PixelScale, type Projection } from './render/controls';
import { createStage } from './render/scene';
import { createVoxels } from './render/voxels';
import { TIME } from './sim/params';
import { daylight } from './sim/world';
import { $, segmented, toggle } from './ui/panel';
import type { FromWorker, Snapshot, ToWorker } from './worker/protocol';

/** 단면을 돌릴 때 복셀 재구성은 이 간격(ms) 이상 벌어지게 한다 */
const REBUILD_INTERVAL = 100;

const stageEl = $('stage');
const canvas = $<HTMLCanvasElement>('view');
const msg = $('msg');

let worker: Worker;
try {
  worker = new Worker(new URL('./worker/sim.worker.ts', import.meta.url), { type: 'module' });
} catch {
  msg.textContent = '이 환경에서는 백그라운드 계산(Web Worker)을 쓸 수 없습니다.';
  throw new Error('Worker unavailable');
}

const stage = createStage(canvas);
const voxels = createVoxels(stage.scene, stage.clipPlanes);
const view = createControls(stage.renderer, stageEl, stage.clipPlanes, [...stage.materials, ...voxels.materials]);

let snap: Snapshot | null = null;
let dirty = false;
let lastBuild = 0;

worker.onmessage = (e: MessageEvent<FromWorker>) => {
  snap = e.data;
  dirty = true;
  msg.hidden = true;
  const dl = daylight(snap.tick);
  $('hud').innerHTML = `<b>${Math.floor(snap.tick / TIME.dayTicks) + 1}일차</b>${dl > 0 ? '낮' : '밤'}`;
};
// 시뮬레이션 쪽 난수만 시드를 따른다. 시드 자체는 매번 새로 뽑는다
worker.postMessage({ type: 'init', seed: (Math.random() * 2 ** 32) >>> 0 } satisfies ToWorker);

// ---------- 조작 ----------
toggle($<HTMLButtonElement>('cut'), (on) => {
  view.setCut(on);
  dirty = true;
});
$('rl').addEventListener('click', () => view.snap(1));
$('rr').addEventListener('click', () => view.snap(-1));
segmented<Projection>($('cam'), [['iso', '아이소메트릭'], ['persp', '원근']], 'iso', (p) => {
  view.setProjection(p);
  dirty = true;
});
segmented<PixelScale>($('px'), [[0, '끄기'], [2, '2'], [3, '3'], [4, '4']], 2, (s) => view.setPixelScale(s));

// ---------- 그리기 ----------
const perf = $('perf');
let frames = 0;
let fpsSince = performance.now();

function frame(now: number): void {
  if (view.update()) dirty = true;
  if (snap && dirty && now - lastBuild > REBUILD_INTERVAL) {
    voxels.rebuild(snap, view.cutPlane());
    dirty = false;
    lastBuild = now;
  }
  stage.setDaylight(snap ? daylight(snap.tick) : 1);
  stage.renderer.render(stage.scene, view.camera);

  frames++;
  if (now - fpsSince > 1000) {
    const fps = (frames * 1000) / (now - fpsSince);
    perf.textContent = `화면 ${fps.toFixed(0)} fps · 시뮬레이션 초당 ${(snap?.tps ?? 0).toFixed(1)}틱`;
    frames = 0;
    fpsSince = now;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
