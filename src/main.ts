import '@fontsource/gowun-batang/700.css';
import './style.css';
import { createControls, type PixelScale, type Projection } from './render/controls';
import { createCritters } from './render/critters';
import { createStage } from './render/scene';
import { createVoxels } from './render/voxels';
import { TIME } from './sim/params';
import { daylight, morningTick } from './sim/world';
import { ICONS } from './ui/icons';
import { $, segmented, toggle } from './ui/panel';
import type { FromWorker, Snapshot, ToWorker } from './worker/protocol';

/** 복셀 재구성은 이 간격(ms) 이상 벌어지게 한다 */
const REBUILD_INTERVAL = 100;
/** 햇빛이 이보다 약하면 글자·조작부를 밤 톤으로 바꾼다 */
const NIGHT_TONE_BELOW = 0.35;
/** 아침·저녁으로 부르는 햇빛 범위 (그보다 밝으면 낮) */
const TWILIGHT_BELOW = 0.75;
/** 조작법 안내는 처음 만지거나 이 시간(ms)이 지나면 사라진다 */
const HINT_TIMEOUT = 9000;

const canvas = $<HTMLCanvasElement>('view');
const msg = $('msg');
const root = document.documentElement;

let worker: Worker;
try {
  worker = new Worker(new URL('./worker/sim.worker.ts', import.meta.url), { type: 'module' });
} catch {
  msg.textContent = '이 브라우저에서는 백그라운드 계산(Web Worker)을 쓸 수 없습니다.';
  throw new Error('Worker unavailable');
}
const send = (m: ToWorker) => worker.postMessage(m);

const stage = createStage(canvas);
const voxels = createVoxels(stage.scene, stage.clipPlanes);
const critters = createCritters(stage.scene, stage.clipPlanes);
const view = createControls(stage.renderer, canvas, stage.clipPlanes, [...stage.materials, ...voxels.materials]);

let snap: Snapshot | null = null;
let dirty = false;
let lastBuild = 0;

// ---------- 하늘과 시계 ----------
const prefersDark = matchMedia('(prefers-color-scheme: dark)');
const dayEl = $('day');
const phaseEl = $('phase');
let shownDl = -1;

function phaseName(tick: number, dl: number): string {
  if (dl <= 0) return '밤';
  if (dl >= TWILIGHT_BELOW) return '낮';
  // 하루의 앞 1/4과 뒤 1/4은 해가 오르는 쪽
  const p = (tick % TIME.dayTicks) / TIME.dayTicks;
  return p < 0.25 || p > 0.75 ? '아침' : '저녁';
}

function applySky(tick: number): void {
  const dl = daylight(tick);
  stage.setDaylight(dl);
  if (Math.abs(dl - shownDl) < 0.01) return;
  shownDl = dl;
  root.style.setProperty('--dl', dl.toFixed(2));
  root.dataset.tone = prefersDark.matches || dl < NIGHT_TONE_BELOW ? 'dark' : 'light';
}
prefersDark.addEventListener('change', () => (shownDl = -1));
// 첫 스냅샷이 오기 전에도 시작 시각(아침)의 하늘로 칠해 둔다
applySky(morningTick());

worker.onmessage = (e: MessageEvent<FromWorker>) => {
  snap = e.data;
  dirty = true;
  critters.setSnapshot(snap, performance.now());
  msg.hidden = true;
  dayEl.textContent = `${Math.floor(snap.tick / TIME.dayTicks) + 1}일차`;
  phaseEl.textContent = phaseName(snap.tick, daylight(snap.tick));
};
// 시뮬레이션 쪽 난수만 시드를 따른다. 시드 자체는 매번 새로 뽑는다
send({ type: 'init', seed: (Math.random() * 2 ** 32) >>> 0 });

// ---------- 조작 ----------
const play = $<HTMLButtonElement>('play');
let running = true;
function showPlay(): void {
  play.innerHTML = running ? ICONS.pause : ICONS.play;
  play.setAttribute('aria-label', running ? '일시정지' : '재생');
  play.title = running ? '일시정지' : '재생';
}
showPlay();
play.addEventListener('click', () => {
  running = !running;
  send({ type: 'running', running });
  showPlay();
});
segmented($('speed'), [[1, '1×'], [3, '3×'], [6, '6×']], 1, (speed) => send({ type: 'speed', speed }));

$('rl').innerHTML = ICONS.rotateLeft;
$('rr').innerHTML = ICONS.rotateRight;
$('cut').innerHTML = ICONS.cut;
$('more').innerHTML = ICONS.sliders;
$('rl').addEventListener('click', () => view.snap(1));
$('rr').addEventListener('click', () => view.snap(-1));
toggle($<HTMLButtonElement>('cut'), (on) => {
  view.setCut(on);
  dirty = true;
});

const hint = $('hint');
const hideHint = () => hint.classList.add('gone');
canvas.addEventListener('pointerdown', hideHint, { once: true });
setTimeout(hideHint, HINT_TIMEOUT);

const settings = $('settings');
const more = $('more');
more.addEventListener('click', () => {
  settings.hidden = !settings.hidden;
  more.setAttribute('aria-expanded', String(!settings.hidden));
  hideHint(); // 설정 줄이 안내 문구 자리를 덮는다
});
segmented<Projection>($('cam'), [['iso', '등각'], ['persp', '원근']], 'iso', (p) => {
  view.setProjection(p);
  dirty = true;
});
segmented<PixelScale>($('px'), [[0, '끔'], [2, '2'], [3, '3'], [4, '4']], 2, (s) => view.setPixelScale(s));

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
  critters.update(now);
  if (snap) applySky(snap.tick);
  stage.renderer.render(stage.scene, view.camera);

  frames++;
  if (now - fpsSince > 1000) {
    const fps = (frames * 1000) / (now - fpsSince);
    perf.textContent = `${fps.toFixed(0)} fps · ${(snap?.tps ?? 0).toFixed(1)} 틱/초`;
    frames = 0;
    fpsSince = now;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
