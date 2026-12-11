import '@fontsource/gowun-batang/700.css';
import * as THREE from 'three';
import './style.css';
import { createControls, type PixelScale, type Projection } from './render/controls';
import { createCritters } from './render/critters';
import { aimPoint, pickCell } from './render/pick';
import { preview } from './render/preview';
import { AUTO_MEASURE_MS, AUTO_WATCH_MS, FpsMeter, PROFILES, type Quality, type QualityChoice, fpsOk, pickByFps, stepDown } from './render/quality';
import { CENTER, createStage, nightness } from './render/scene';
import { createCondensation } from './render/glass';
import { createTerrain } from './render/terrain';
import { createVoxels } from './render/voxels';
import { createWebs } from './render/webs';
import { TIME } from './sim/params';
import { DECO_ENTRY, codexEntry } from './sim/codex';
import { Cell, Kind, type Tool, Variant, X, XZ, Y, Z, daylight, idx, isCover, isGround, morningTick } from './sim/world';
import { createCodexPanel } from './ui/codex';
import { mergeCodex, readCodex, writeCodex } from './ui/codex-store';
import { type Key, type Lang, applyStatic, lang, onLang, setLang, setText, setTip, t } from './ui/i18n';
import { ICONS } from './ui/icons';
import { $, segmented, toggle } from './ui/panel';
import { createNameTag } from './ui/nametag';
import { createPip, pipSupported } from './ui/pip';
import { createStatus } from './ui/status';
import { readSave, writeSave } from './ui/storage';
import { type Aspect, type Recorder, createPlayer, createRecorder, recordingMime } from './ui/timelapse';
import { addFrame, clearFrames, readFrames, timelapseSupported } from './ui/timelapse-store';
import { type Followed, cellText, deathText, speciesNames, tagText, toolName } from './ui/text';
import { CRITTER_STRIDE, DECO_STRIDE, type FromWorker, type Snapshot, type ToWorker } from './worker/protocol';

/** 복셀 재구성은 이 간격(ms) 이상 벌어지게 한다 */
const REBUILD_INTERVAL = 100;
/** 햇빛이 이보다 약하면 글자·조작부를 밤 톤으로 바꾼다 */
const NIGHT_TONE_BELOW = 0.35;
/** 아침·저녁으로 부르는 햇빛 범위 (그보다 밝으면 낮) */
const TWILIGHT_BELOW = 0.75;
/** 타임랩스가 빠를 때 햇빛을 당겨 가는 값과, 하루가 1초에 몇 번 지나갈 때부터 얼마나 당기는지 */
const SOFT_DAYLIGHT = 0.8;
const SOFT_FROM_DAYS_PER_SECOND = 0.5;
const SOFT_PER_DAY_PER_SECOND = 0.4;
const SOFT_MAX = 0.85;
/** 조작법 안내는 처음 만지거나 이 시간(ms)이 지나면 사라진다 */
const HINT_TIMEOUT = 9000;
/** 이보다 덜 움직이고 짧게 누르면 돌리기가 아니라 '누르기'로 본다 */
const TAP_MOVE = 6;
const TAP_TIME = 450;
/** 마우스를 올려 둔 칸 정보는 이 간격(ms)으로만 묻는다 */
const HOVER_INTERVAL = 120;
/** 처음부터 버튼은 이 시간(ms) 안에 한 번 더 눌러야 한다 */
const RESET_CONFIRM = 3000;
/** 이름표는 개체 몸 바닥에서 이만큼(칸) 위에 붙인다 */
const TAG_LIFT = 1.2;
/** 눈높이에서는 개체가 가까워 같은 높이가 화면에서 멀다. 머리 바로 위에 붙인다 */
const EYE_TAG_LIFT = 0.55;
/** 이 폭 이상이면 현황 패널을 처음부터 펼쳐 둔다 */
const PANEL_OPEN_MIN_WIDTH = 1000;
/** 품질 선택을 저장하는 키 (상자 저장과 따로) */
const QUALITY_KEY = 'terrarium.quality';
/** 주소에 ?debug가 있을 때만 fps·tps·품질 개발용 표시를 보인다 */
const DEBUG = new URLSearchParams(location.search).has('debug');

const canvas = $<HTMLCanvasElement>('view');
const msg = $('msg');
const root = document.documentElement;

// 메뉴 문구를 고른 언어로 채운다. 보기 설정 끝의 작은 "EN · 한"으로 바꾸고 선택은 저장된다
applyStatic();
const langButtons = document.querySelectorAll<HTMLButtonElement>('[data-lang]');
function showLang(): void {
  for (const b of langButtons) b.setAttribute('aria-pressed', String(b.dataset.lang === lang()));
}
showLang();
for (const b of langButtons) b.addEventListener('click', () => setLang(b.dataset.lang as Lang));
onLang(showLang);

let worker: Worker;
try {
  worker = new Worker(new URL('./worker/sim.worker.ts', import.meta.url), { type: 'module' });
} catch {
  setText(msg, 'noWorker');
  throw new Error('Worker unavailable');
}
const send = (m: ToWorker) => worker.postMessage(m);

const stage = createStage(canvas);
// 실사풍 지형 (품질 보통·높음). 식물·생물 모델은 그 매끄러운 지표 높이(lift)에 붙이고, 물은 그 높이로 깊이를 잰다.
// 메시는 지형 Worker가 만든다. 준비되기 전에는 복셀 지형으로 그리고, 준비되면 실사풍으로 바꾼다
const terrain = createTerrain(stage.scene);
const voxels = createVoxels(stage.scene, stage.clipPlanes, terrain.lift, terrain.ground);
// 실사풍 유리 결로
const glass = createCondensation(stage.scene, stage.clipPlanes);
// 물 위의 생물은 화면의 수면 높이에 세운다
const critters = createCritters(stage.scene, stage.clipPlanes, voxels.waterLevel, terrain.lift);
// 거미가 머문 유리벽·줄기 곁의 거미줄 (화면 전용)
const webs = createWebs(stage.scene, stage.clipPlanes, terrain.lift);
critters.setWebs(webs.find);
const view = createControls(stage.renderer, canvas, stage.clipPlanes, [...stage.materials, ...voxels.materials]);

let snap: Snapshot | null = null;
// 확대하면 커서·손가락 아래 칸 윗면 쪽으로 회전 중심이 다가간다
// 확대 지점: 커서 아래 보이는 지표 (실사풍이면 매끄러운 지표)
view.setAim((x, y) =>
  snap ? aimPoint(snap.cells, view.camera, canvas, x, y, view.cutPlane(), realOn ? terrain.ground : null) : null,
);
let dirty = false;
let lastBuild = 0;
/** 해·달 자리에 쓰는 시각 (틱). 스냅샷 사이에도 해가 뚝뚝 끊기지 않게 받은 틱을 부드럽게 따라간다 */
let sunTick = -1;
/** 틱을 따라가는 빠르기: 프레임마다 남은 차이의 이 비율. 이보다 크게 벌어지면(따라잡기·처음) 바로 옮긴다 */
const SUN_EASE = 0.12;
const SUN_JUMP = 60;

// ---------- 하늘과 시계 ----------
const prefersDark = matchMedia('(prefers-color-scheme: dark)');
const dayEl = $('day');
const phaseEl = $('phase');
let shownDl = -1;
/** 상자를 PiP 창에 띄우면 그 창의 문서도 같은 하늘·톤으로 칠한다 */
let pipRoot: HTMLElement | null = null;

function phaseName(tick: number, dl: number): string {
  if (dl <= 0) return 'Night';
  if (dl >= TWILIGHT_BELOW) return 'Day';
  // 하루의 앞 1/4과 뒤 1/4은 해가 오르는 쪽
  const p = (tick % TIME.dayTicks) / TIME.dayTicks;
  return p < 0.25 || p > 0.75 ? 'Morning' : 'Evening';
}

/**
 * 하늘·빛을 tick 시각으로. soften(0~1)만큼 햇빛을 한낮 쪽으로 당긴다: 타임랩스가 하루를 1초 안에 지나가면
 * 밤낮이 깜빡이듯 바뀌어 눈이 피로하다
 */
function applySky(tick: number, soften = 0): void {
  const dl = daylight(tick) + (SOFT_DAYLIGHT - daylight(tick)) * soften;
  stage.setDaylight(dl);
  sunTick = sunTick < 0 || Math.abs(tick - sunTick) > SUN_JUMP ? tick : sunTick + (tick - sunTick) * SUN_EASE;
  stage.setTime(sunTick);
  glass.setDaylight(dl);
  terrain.setNight(nightness(dl));
  voxels.setDaylight(dl, nightness(dl));
  critters.setNight(nightness(dl));
  if (Math.abs(dl - shownDl) < 0.01) return;
  shownDl = dl;
  root.style.setProperty('--dl', dl.toFixed(2));
  pipRoot?.style.setProperty('--dl', dl.toFixed(2));
  const tone = prefersDark.matches || dl < NIGHT_TONE_BELOW ? 'dark' : 'light';
  if (pipRoot) pipRoot.dataset.tone = tone;
  if (root.dataset.tone !== tone) {
    root.dataset.tone = tone;
    status.redraw();
  }
}
prefersDark.addEventListener('change', () => (shownDl = -1));

// ---------- 현황 패널 ----------
const panel = $('panel');
const logToggle = $<HTMLButtonElement>('log-toggle');
const status = createStatus(panel);
logToggle.innerHTML = ICONS.journal;
function setPanel(open: boolean): void {
  panel.hidden = !open;
  logToggle.setAttribute('aria-expanded', String(open));
  if (open) status.redraw();
}
setPanel(innerWidth >= PANEL_OPEN_MIN_WIDTH);
// 첫 스냅샷이 오기 전에도 시작 시각(아침)의 하늘로 칠해 둔다 (패널이 만들어진 뒤라야 한다)
applySky(morningTick());
logToggle.addEventListener('click', () => setPanel(panel.hidden === true));

const lid = $<HTMLButtonElement>('lid');
function showLid(open: boolean): void {
  lid.setAttribute('aria-pressed', String(open));
  setText(lid, open ? 'lidClose' : 'lidOpen');
}

// ---------- 칸 정보 ----------
const info = $('info');
let infoId = 0;
/** 칸 정보·안내 한 줄. action을 주면 줄 전체가 그 일을 하는 버튼이 된다 (다음 안내가 오면 없어진다) */
function showInfo(text: string, action?: () => void): void {
  info.textContent = '';
  if (action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.addEventListener('click', action);
    info.append(b);
  } else info.textContent = text;
  info.classList.toggle('act', action !== undefined);
  info.hidden = false;
}

/** 전설 발견: 화면 위쪽에 크게 몇 초 동안 (다른 등급은 showInfo 한 줄) */
const legendEl = $('legend');
const legendPic = $<HTMLImageElement>('legend-pic');
const legendName = $('legend-name');
let legendTimer = 0;
function showLegend(ids: string[]): void {
  legendName.textContent = speciesNames(ids);
  const pic = preview(ids[0]);
  if (pic) legendPic.src = pic;
  else legendPic.removeAttribute('src');
  // 애니메이션을 처음부터 다시
  legendEl.hidden = true;
  void legendEl.offsetWidth;
  legendEl.hidden = false;
  clearTimeout(legendTimer);
  legendTimer = window.setTimeout(() => (legendEl.hidden = true), 6000);
}

worker.onmessage = (e: MessageEvent<FromWorker>) => {
  const m = e.data;
  if (m.type === 'info') {
    if (m.id === infoId && m.info) showInfo(cellText(m.x, m.y, m.z, m.info));
    return;
  }
  if (m.type === 'tool-failed') {
    showInfo(t('toolFailed', { tool: toolName(m.tool) }));
    return;
  }
  if (m.type === 'saved') {
    void writeSave(m.data);
    return;
  }
  if (m.type === 'frame') {
    if (tlSupported) void addFrame(m.day, m.tick, m.data).then((n) => (lastFrameBytes = n));
    return;
  }
  if (m.type === 'started') {
    // 새 상자면 지난 상자의 타임랩스를 지운다 (새 상자의 첫 장은 이 뒤에 온다)
    if (m.from !== 'save' && tlSupported) void clearFrames();
    if (m.from === 'old-version') showInfo(t('oldSave'));
    if (m.catchUp > 0) {
      // 바로 뒤에 오는 스냅샷이 따라잡기 전 상태다
      wantBefore = true;
      showCatchUp(0, m.catchUp, false);
    }
    return;
  }
  if (m.type === 'catch-up') {
    showCatchUp(m.done, m.total, m.skipping);
    return;
  }
  if (m.type === 'codex') {
    const added = mergeCodex(codex, m.day, m.found, m.max, Date.now());
    writeCodex(codex);
    const legends = added.filter((id) => codexEntry(id)?.grade === 'legendary');
    const others = added.filter((id) => !legends.includes(id));
    // 여러 종이면 이름 대신 개수만 짧게 보이고, 누르면 도감을 연다
    if (others.length === 1) showInfo(`${t('newSpecies')} · ${speciesNames(others)}`);
    else if (others.length > 1) showInfo(t('newSpeciesCount', { n: others.length }), () => setCodex(true));
    if (legends.length) showLegend(legends);
    if (codexPanel.hidden !== true) renderCodex();
    return;
  }
  // 타임랩스를 보는 동안은 지금 상자를 그리지 않고 기억만 해 둔다 (현황·일지는 계속 갱신한다)
  if (player.playing) {
    liveSnap = m;
    if (m.status) {
      status.update(m.status);
      showLid(m.status.lidOpen);
    }
    return;
  }
  if (wantBefore) {
    beforeCatchUp = m;
    wantBefore = false;
  }
  // 빨리 끝내는 동안에는 따라잡기 전 상태를 그대로 둔다 (끝나면 새 상태가 온다)
  if (finishing) return;
  showSnapshot(m);
};
function showSnapshot(m: Snapshot): void {
  snap = m;
  dirty = true;
  // 생물이 서는 높이가 매끄러운 지표를 따르도록 지형을 먼저 맞춘다
  terrain.sync(m, view.cutPlane());
  glass.setSnapshot(m);
  webs.setSnapshot(m);
  critters.setSnapshot(m, performance.now());
  refreshFollow();
  if (!pip.window) msg.hidden = true;
  dayEl.textContent = `Day ${Math.floor(m.tick / TIME.dayTicks) + 1}`;
  phaseEl.textContent = phaseName(m.tick, daylight(m.tick));
  if (m.status) {
    status.update(m.status);
    showLid(m.status.lidOpen);
  }
}
// ---------- 따라잡기: 빨리 감기로 보여 준다. "빨리 끝내기"를 누르면 남은 시간을 화면 갱신 없이 최대 속도로 돌리고,
// 그동안 화면은 따라잡기 전 상태로 돌려 둬 돌려 보고 확대해 볼 수 있게 한다. 진행률은 작은 표시로 줄인다 ----------
const catchUpBox = $('catchup');
const catchUpText = $('catchup-text');
const catchUpSkip = $<HTMLButtonElement>('catchup-skip');
/** 따라잡기 전 상태: started 바로 뒤에 오는 스냅샷 */
let beforeCatchUp: Snapshot | null = null;
let wantBefore = false;
/** 빨리 끝내는 중이면 Worker가 보내는 스냅샷을 그리지 않는다 */
let finishing = false;
catchUpSkip.addEventListener('click', () => {
  send({ type: 'skip-catch-up' });
  finishing = true;
  if (beforeCatchUp) {
    // 따라가던 개체는 따라잡기 전 상태에 없을 수 있어 놓는다
    stopFollow();
    showSnapshot(beforeCatchUp);
  }
  showCatchUp(lastCatchUp[0], lastCatchUp[1], true);
});
let lastCatchUp: [number, number, boolean] = [0, 0, false];
onLang(() => showCatchUp(...lastCatchUp));
function showCatchUp(done: number, total: number, skipping: boolean): void {
  lastCatchUp = [done, total, skipping];
  if (done >= total) {
    catchUpBox.hidden = true;
    finishing = false;
    beforeCatchUp = null;
    return;
  }
  const days = Math.max(1, Math.round(total / TIME.dayTicks));
  const pct = Math.floor((done / total) * 100);
  catchUpText.textContent = skipping ? t('skipping', { pct }) : t('catchUp', { days, pct });
  catchUpSkip.disabled = skipping;
  catchUpSkip.hidden = skipping;
  catchUpBox.hidden = false;
}

// 저장이 있으면 이어서, 없으면 새로 시작한다. 시드는 새로 시작할 때만 쓰며 매번 새로 뽑는다.
// 도감은 상자와 따로 저장되어 이미 아는 항목을 Worker에 알려 둔다
void readSave().then((save) =>
  send({
    type: 'init',
    seed: (Math.random() * 2 ** 32) >>> 0,
    save,
    now: Date.now(),
    codexKnown: Object.keys(codex.entries),
    codexMax: Object.fromEntries(Object.entries(codex.entries).map(([id, e]) => [id, e.maxCount])),
  }),
);
// 탭을 숨기거나 떠날 때 저장한다 (그 사이에도 Worker가 10초마다 저장한다)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') send({ type: 'save-now' });
});
addEventListener('pagehide', () => send({ type: 'save-now' }));

// ---------- 조작 ----------
const play = $<HTMLButtonElement>('play');
let running = true;
function showPlay(): void {
  play.innerHTML = running ? ICONS.pause : ICONS.play;
  setTip(play, running ? 'pause' : 'play');
}
showPlay();
play.addEventListener('click', () => {
  running = !running;
  send({ type: 'running', running });
  showPlay();
});
// 1×는 초당 TIME.ticksPerSecond틱 (하루 약 2분). 하루당 틱 수는 그대로라 빠르기만 바뀐다
segmented($('speed'), [[1, '1×'], [3, '3×'], [10, '10×']], 1, (speed) => send({ type: 'speed', speed }));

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

// ---------- 눈높이 시점: 독의 눈 버튼으로 오가고, 눈높이에서는 위 막대의 "전체"로도 돌아간다 ----------
const eyeButton = $<HTMLButtonElement>('eye');
const eyeBar = $('eye-bar');
eyeButton.innerHTML = ICONS.eye;
function setEyeLevel(on: boolean): void {
  eyeButton.setAttribute('aria-pressed', String(on));
  eyeBar.hidden = !on;
  view.setEyeLevel(on);
  if (on) hideHint();
}
eyeButton.addEventListener('click', () => setEyeLevel(eyeButton.getAttribute('aria-pressed') !== 'true'));
$('eye-exit').addEventListener('click', () => setEyeLevel(false));
/** 눈높이 발밑: 장면 (x, z) 열의 지표(실사풍이면 매끄러운 지표)와 그 위를 덮은 이끼·클로버, 수면 중 가장 높은 곳 */
view.setGround((x, z) => {
  if (!snap) return NaN;
  const gx = Math.round(x + CENTER);
  const gz = Math.round(z + CENTER);
  if (gx < 1 || gz < 1 || gx > X - 2 || gz > Z - 2) return NaN;
  let g = realOn ? terrain.ground(gx, gz) : NaN;
  for (let y = Y - 1; y > 0; y--) {
    const t = snap.cells[idx(gx, y, gz)];
    if (!isGround(t) && !isCover(t)) continue;
    // 실사풍 지표는 칸 윗면보다 낮게 깎이기도 한다. 땅 칸이면 매끄러운 지표를 그대로 쓴다
    if (Number.isNaN(g) || isCover(t)) g = Math.max(Number.isNaN(g) ? -Infinity : g, y + 0.5);
    break;
  }
  const w = voxels.waterLevel(gx, gz);
  return Number.isNaN(w) ? g : Math.max(Number.isNaN(g) ? -Infinity : g, w);
});

// 보기 설정과 개입 도구 줄은 한 번에 하나만 펼친다
const settings = $('settings');
const more = $('more');
const tools = $('tools');
const hand = $('hand');
hand.innerHTML = ICONS.hand;
function openSub(which: 'settings' | 'tools' | null): void {
  settings.hidden = which !== 'settings';
  tools.hidden = which !== 'tools';
  more.setAttribute('aria-expanded', String(which === 'settings'));
  hand.setAttribute('aria-expanded', String(which === 'tools'));
  if (which) hideHint();
}
more.addEventListener('click', () => openSub(settings.hidden ? 'settings' : null));
hand.addEventListener('click', () => openSub(tools.hidden ? 'tools' : null));

let tool: Tool | 'look' = 'look';
const TOOL_ORDER = ['look', 'water', 'seed', 'moss', 'bug', 'snail', 'worm', 'spider'] as const;
segmented(
  $('tool-list'),
  TOOL_ORDER.map((k) => [k, { t: `tool.${k}` }] as const),
  tool,
  (k) => {
    tool = k;
    hand.classList.toggle('armed', k !== 'look');
    showInfo(k === 'look' ? t('lookHint') : t('toolHint', { tool: toolName(k) }));
  },
);
lid.addEventListener('click', () => send({ type: 'lid', open: lid.getAttribute('aria-pressed') !== 'true' }));

const reset = $<HTMLButtonElement>('reset');
let armedAt = 0;
reset.addEventListener('click', () => {
  if (performance.now() - armedAt < RESET_CONFIRM) {
    // 타임랩스도 새로 시작한다 (도감은 그대로). 지우기가 먼저 끝나고 새 상자의 첫 장이 들어간다
    if (player.playing) closeTimelapse();
    if (tlSupported) void clearFrames();
    send({ type: 'reset', seed: (Math.random() * 2 ** 32) >>> 0 });
    setText(reset, 'reset');
    armedAt = 0;
    return;
  }
  armedAt = performance.now();
  setText(reset, 'resetConfirm');
  setTimeout(() => {
    if (performance.now() - armedAt >= RESET_CONFIRM) setText(reset, 'reset');
  }, RESET_CONFIRM);
});

// ---------- 도감 (SPEC-v2 2절): 상자와 따로 저장하고 "처음부터"에도 남는다 ----------
const codex = readCodex();
const codexPanel = $('codex-panel');
const codexButton = $<HTMLButtonElement>('codex');
codexButton.innerHTML = ICONS.codex;
/** 도감 id → 상자 안에서 찾는 방법: 생물 종류(변이가 있으면 그 변이만), 칸 종류, 장식 개체 종류 */
type Find = { kind: number; variant?: number } | { cells: number[] } | { deco: number };
const FIND: Record<string, Find> = {
  moss: { cells: [Cell.MOSS] },
  grass: { cells: [Cell.LEAF, Cell.STEM] },
  fern: { cells: [Cell.FERN] },
  succulent: { cells: [Cell.SUCC] },
  clover: { cells: [Cell.CLOVER] },
  flower: { cells: [Cell.FLOWER, Cell.FLOWER_BLUE] },
  mushroom: { cells: [Cell.FUNG, Cell.FUNG_GLOW] },
  bug: { kind: Kind.BUG },
  snail: { kind: Kind.SNAIL },
  worm: { kind: Kind.WORM },
  spider: { kind: Kind.SPIDER },
  'white-bug': { kind: Kind.BUG, variant: Variant.WHITE },
  'gold-snail': { kind: Kind.SNAIL, variant: Variant.GOLD },
  'rainbow-snail': { kind: Kind.SNAIL, variant: Variant.RAINBOW },
  'silver-spider': { kind: Kind.SPIDER, variant: Variant.SILVER },
  'blue-flower': { cells: [Cell.FLOWER_BLUE] },
  'glow-mushroom': { cells: [Cell.FUNG_GLOW] },
  ...Object.fromEntries(Object.entries(DECO_ENTRY).map(([kind, id]) => [id, { deco: Number(kind) }])),
};
/** 지금 스냅샷에서 id에 해당하는 것 하나: 생물이면 id, 칸이면 칸 번호. 없으면 null */
function locateEntry(id: string): { critter: number } | { cell: number } | null {
  const f = FIND[id];
  if (!f || !snap) return null;
  const ids: number[] = [];
  if ('kind' in f) {
    const C = snap.critters;
    for (let o = 0; o < C.length; o += CRITTER_STRIDE) if (C[o + 4] === f.kind && (f.variant === undefined || C[o + 8] === f.variant)) ids.push(C[o]);
  }
  if ('deco' in f) {
    const D = snap.deco;
    for (let o = 0; o < D.length; o += DECO_STRIDE) if (D[o + 1] === f.deco) ids.push(D[o]);
  }
  if (!('cells' in f)) return ids.length ? { critter: ids[Math.floor(Math.random() * ids.length)] } : null;
  const hits: number[] = [];
  const cells = snap.cells;
  for (let i = 0; i < cells.length; i++) if (f.cells.includes(cells[i])) hits.push(i);
  return hits.length ? { cell: hits[Math.floor(Math.random() * hits.length)] } : null;
}
const codexView = createCodexPanel(codexPanel, (id) => {
  const at = locateEntry(id);
  if (!at) return;
  setCodex(false);
  if ('critter' in at) return startFollow(at.critter);
  // 칸은 움직이지 않으니 그 자리를 화면 가운데에 둔다
  const i = at.cell;
  startFocus(new THREE.Vector3((i % X) - CENTER, Math.floor(i / XZ), (Math.floor(i / X) % Z) - CENTER));
});
function renderCodex(): void {
  codexView.render(codex, (id) => FIND[id] !== undefined && locateEntry(id) !== null);
}
function setCodex(open: boolean): void {
  codexPanel.hidden = !open;
  codexButton.setAttribute('aria-expanded', String(open));
  if (!open) return;
  // 좁은 화면에서는 현황 패널과 겹치므로 닫는다
  if (innerWidth < PANEL_OPEN_MIN_WIDTH) setPanel(false);
  renderCodex();
}
codexButton.addEventListener('click', () => setCodex(codexPanel.hidden === true));
onLang(() => {
  if (codexPanel.hidden !== true) renderCodex();
});

// ---------- 타임랩스: 하루 한 장씩 남긴 상자 모습을 1일차부터 오늘까지 흘려 보낸다. 보는 동안에도 돌리고 확대할 수 있고,
// 영상으로 저장할 수 있다 (MediaRecorder를 지원하는 브라우저만) ----------
const tlSupported = timelapseSupported();
const tlButton = $<HTMLButtonElement>('timelapse');
const tlBar = $('tl-bar');
const tlDay = $('tl-day');
const tlFill = $('tl-fill');
const tlRecord = $<HTMLButtonElement>('tl-record');
tlButton.innerHTML = ICONS.timelapse;
tlButton.hidden = !tlSupported;
const player = createPlayer();
/** 타임랩스를 보는 동안 Worker가 보낸 지금 상자 (닫으면 이것으로 돌아온다) */
let liveSnap: Snapshot | null = null;
/** 마지막으로 남긴 한 장의 압축 크기 (개발용 표시) */
let lastFrameBytes = 0;
const videoMime = recordingMime();
$('tl-rec').hidden = !videoMime;
let videoAspect: Aspect = 'portrait';
segmented<Aspect>($('tl-aspect'), [['portrait', { t: 'tlPortrait' }], ['square', { t: 'tlSquare' }]], videoAspect, (v) => (videoAspect = v));
let recorder: Recorder | null = null;
const dayNumber = (tick: number) => Math.floor(tick / TIME.dayTicks) + 1;

/** 처음부터 재생한다. record면 화면을 영상 비율로 바꾸고 녹화하면서 */
async function openTimelapse(record: boolean): Promise<void> {
  if (!catchUpBox.hidden) return;
  const frames = await readFrames();
  if (frames.length < 2) {
    showInfo(t('tlEmpty'));
    return;
  }
  if (!player.playing) liveSnap = snap;
  stopFollow();
  setCodex(false);
  openSub(null);
  hideHint();
  await stopRecording(false);
  if (record && videoMime) {
    root.dataset.rec = videoAspect;
    // 캔버스 크기가 바뀐 뒤(두 프레임 뒤)부터 녹화한다
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    recorder = createRecorder(canvas, videoAspect, videoMime);
    setText(tlRecord, 'tlRecording');
    tlRecord.disabled = true;
  }
  player.start(frames, performance.now());
  tlBar.hidden = false;
  tlButton.setAttribute('aria-pressed', 'true');
}

/** 녹화를 멈춘다. save면 파일로 내려받는다 */
async function stopRecording(save: boolean): Promise<void> {
  const r = recorder;
  if (!r) return;
  recorder = null;
  delete root.dataset.rec;
  setText(tlRecord, 'tlRecord');
  tlRecord.disabled = false;
  const blob = await r.stop();
  if (!save) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `terrarium-timelapse-${videoAspect === 'portrait' ? '9x16' : '1x1'}.${blob.type.includes('mp4') ? 'mp4' : 'webm'}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  showInfo(t('tlSaved'));
}

function closeTimelapse(): void {
  void stopRecording(false);
  player.stop();
  tlBar.hidden = true;
  tlButton.setAttribute('aria-pressed', 'false');
  if (liveSnap) showSnapshot(liveSnap);
  liveSnap = null;
}

/** 매 프레임: 재생 중이면 그날 모습으로 바꾸고 해·날짜를 흘린다. 끝나면 녹화를 저장하고 닫는다 */
function playFrame(now: number): { tick: number; soften: number } | null {
  const f = player.frame(now);
  if (!f) return null;
  if (f.snap) showSnapshot(f.snap);
  const day = dayNumber(f.tick);
  tlDay.textContent = t('tlDay', { day });
  tlFill.style.width = `${(f.progress * 100).toFixed(1)}%`;
  dayEl.textContent = `Day ${day}`;
  phaseEl.textContent = phaseName(Math.floor(f.tick), daylight(f.tick));
  if (f.done) {
    void stopRecording(true);
    closeTimelapse();
  }
  const soften = Math.min(SOFT_MAX, Math.max(0, (f.daysPerSecond - SOFT_FROM_DAYS_PER_SECOND) * SOFT_PER_DAY_PER_SECOND));
  return { tick: f.tick, soften };
}

tlButton.addEventListener('click', () => (player.playing ? closeTimelapse() : void openTimelapse(false)));
tlRecord.addEventListener('click', () => void openTimelapse(true));
$('tl-close').addEventListener('click', closeTimelapse);

// ---------- 따라가기 (SPEC-v2 3절): 개체 id로 쫓는다 ----------
const tag = createNameTag(document.body);
let followId: number | null = null;
/** 따라가던 개체의 마지막 종류: 스냅샷에서 사라지면(죽거나 먹힘) 안내에 쓴다 */
let followKind: Followed = { kind: 0, variant: 0 };
const followAt = new THREE.Vector3();
/** 도감 "찾기"로 고른 칸: 움직이지 않으니 그 자리를 가운데에 둔다 */
let focusAt: THREE.Vector3 | null = null;
function startFocus(p: THREE.Vector3): void {
  stopFollow();
  focusAt = p;
  view.follow(p, true);
}
const tagAt = new THREE.Vector3();

function startFollow(id: number): void {
  const i = critters.info(id);
  if (!i) return;
  followId = id;
  followKind = i;
  tag.setText(tagText(i));
  if (critters.locate(id, followAt)) view.follow(followAt, true);
}
function stopFollow(): void {
  if (focusAt) {
    focusAt = null;
    view.follow(null);
  }
  if (followId === null) return;
  followId = null;
  view.follow(null);
  tag.hide();
}
/** 스냅샷이 올 때: 이름표 글자를 바꾸고, 개체가 사라졌으면 안내하고 놓는다 */
function refreshFollow(): void {
  if (followId === null) return;
  const i = critters.info(followId);
  if (!i) {
    showInfo(deathText(followKind));
    stopFollow();
    return;
  }
  followKind = i;
  tag.setText(tagText(i));
}
/** 매 프레임: 카메라 중심을 개체로 옮기고 이름표를 머리 위에 둔다 */
function followFrame(): void {
  if (focusAt) view.follow(focusAt);
  if (followId === null || !critters.locate(followId, followAt)) return;
  view.follow(followAt);
  // 이름표는 원래 창에 있어 PiP 창의 상자 위에는 붙일 수 없다
  if (pip.window) return tag.hide();
  tagAt.copy(followAt).setY(followAt.y + (view.eyeLevel() ? EYE_TAG_LIFT : TAG_LIFT)).project(view.camera);
  if (tagAt.z < -1 || tagAt.z > 1) return tag.hide();
  const r = canvas.getBoundingClientRect();
  tag.place(r.left + ((tagAt.x + 1) / 2) * r.width, r.top + ((1 - tagAt.y) / 2) * r.height);
}

// ---------- 상자 누르기: 도구 쓰기, 칸 정보, 따라가기 ----------
function cellAt(clientX: number, clientY: number) {
  return snap ? pickCell(snap.cells, view.camera, canvas, clientX, clientY, view.cutPlane()) : null;
}
function ask(x: number, y: number, z: number): void {
  send({ type: 'inspect', id: ++infoId, x, y, z });
}
let down: { x: number; y: number; t: number } | null = null;
canvas.addEventListener('pointerdown', (e) => {
  down = e.isPrimary ? { x: e.clientX, y: e.clientY, t: performance.now() } : null;
});
canvas.addEventListener('pointerup', (e) => {
  if (!down || e.button !== 0) return;
  const tap = Math.hypot(e.clientX - down.x, e.clientY - down.y) < TAP_MOVE && performance.now() - down.t < TAP_TIME;
  down = null;
  // 타임랩스 중에는 돌리고 확대만 한다 (지난날 모습이라 칸 정보·도구·따라가기는 맞지 않는다)
  if (!tap || player.playing) return;
  if (tool === 'look') {
    // 생물을 누르면 따라가고, 빈 곳을 누르면 놓는다
    const id = critters.pick(view.camera, canvas, e.clientX, e.clientY);
    if (id !== null) return startFollow(id);
    stopFollow();
  }
  const hit = cellAt(e.clientX, e.clientY);
  if (!hit) return;
  if (tool === 'look') ask(hit.x, hit.y, hit.z);
  else send({ type: 'tool', tool, x: hit.x, y: hit.y, z: hit.z });
});
let lastHover = 0;
canvas.addEventListener('pointermove', (e) => {
  // 끌어서 돌리면 따라가기를 놓는다 (중심은 상자 가운데로 돌아간다). 눈높이에서는 개체 둘레를 도는 것이라 놓지 않는다
  if (down && e.buttons !== 0 && !view.eyeLevel() && Math.hypot(e.clientX - down.x, e.clientY - down.y) >= TAP_MOVE) stopFollow();
  if (e.pointerType !== 'mouse' || e.buttons !== 0 || player.playing || performance.now() - lastHover < HOVER_INTERVAL) return;
  lastHover = performance.now();
  const hit = cellAt(e.clientX, e.clientY);
  if (hit) ask(hit.x, hit.y, hit.z);
});
segmented<Projection>($('cam'), [['iso', { t: 'iso' }], ['persp', { t: 'persp' }]], 'iso', (p) => {
  view.setProjection(p);
  dirty = true;
});

// ---------- 품질 (낮음·보통·높음·자동). 자동은 보통으로 처음 10초 fps를 재서 고르고, 그 뒤로는 5초 평균이 45 아래면
// 한 단계 내린다 (다시 올리지 않는다). 직접 고르면 자동 조정은 멈춘다 ----------
const QUALITY_NAME: Record<Quality, Key> = { low: 'qLow', medium: 'qMedium', high: 'qHigh' };
function readQuality(): QualityChoice {
  try {
    const v = localStorage.getItem(QUALITY_KEY);
    if (v === 'low' || v === 'medium' || v === 'high' || v === 'auto') return v;
  } catch {
    // 저장소를 못 쓰면 자동으로
  }
  return 'auto';
}
let qualityChoice = readQuality();
let quality: Quality = qualityChoice === 'auto' ? 'medium' : qualityChoice;
/** 자동: 처음 재는 중(measure), 고른 뒤 지켜보는 중(watch). 자동이 아니면 null */
let autoPhase: 'measure' | 'watch' | null = qualityChoice === 'auto' ? 'measure' : null;
let autoMeter = new FpsMeter();
/** 개발용 표시: 자동이 마지막으로 바꾼 일 */
let autoNote = '';

/** 도트 배율 버튼. 품질을 바꾸면 그 품질의 기본값으로 다시 그린다 (그 뒤 사용자가 따로 고를 수 있다) */
function showPixels(s: PixelScale): void {
  segmented<PixelScale>($('px'), [[0, { t: 'off' }], [1, '1'], [2, '2'], [3, '3'], [4, '4']], s, (v) => view.setPixelScale(v));
  view.setPixelScale(s);
}
/** 실사풍 화면: 품질이 실사풍이고 지형 메시가 준비됐을 때만. 그림자 종류가 이에 따라 다르므로 setQuality보다 먼저 부른다 */
/** 실사풍으로 그리고 있다 (품질이 실사풍이고 지형 메시가 준비됨) */
let realOn = false;
function applyRealistic(): void {
  const on = PROFILES[quality].realistic && terrain.ready();
  realOn = on;
  stage.setRealistic(on);
  voxels.setRealistic(on);
  critters.setRealistic(on);
  glass.setVisible(on);
  dirty = true;
}
terrain.onReady(() => {
  realAt = performance.now();
  applyRealistic();
  stage.setQuality(PROFILES[quality]);
});
function applyQuality(q: Quality): void {
  quality = q;
  const p = PROFILES[q];
  terrain.setEnabled(p.realistic);
  applyRealistic();
  stage.setQuality(p);
  voxels.setQuality(p);
  critters.setQuality(p);
  showPixels(p.pixelScale);
}
function showQuality(): void {
  const auto = autoPhase === 'measure' ? { t: 'qAuto' as const } : t('qAutoPicked', { q: t(QUALITY_NAME[quality]) });
  segmented<QualityChoice>(
    $('quality'),
    [['low', { t: 'qLow' }], ['medium', { t: 'qMedium' }], ['high', { t: 'qHigh' }], ['auto', qualityChoice === 'auto' ? auto : { t: 'qAuto' }]],
    qualityChoice,
    (v) => {
      qualityChoice = v;
      try {
        localStorage.setItem(QUALITY_KEY, v);
      } catch {
        // 저장하지 못해도 이번에는 바꾼다
      }
      autoPhase = v === 'auto' ? 'measure' : null;
      autoMeter = new FpsMeter();
      autoNote = '';
      applyQuality(v === 'auto' ? 'medium' : v);
      showQuality();
    },
  );
}
/** 자동: 상자를 그리기 시작한 뒤의 프레임만 잰다. 품질을 바꾸면 측정을 새로 시작한다 (셰이더 컴파일로 생긴 긴 프레임은 FpsMeter가 뺀다) */
function stepAuto(now: number): void {
  if (!autoPhase || !snap) return;
  autoMeter.frame(now);
  if (autoPhase === 'measure') {
    if (autoMeter.elapsed < AUTO_MEASURE_MS) return;
    const q = pickByFps(autoMeter.fps);
    autoNote = `picked ${q} at ${autoMeter.fps.toFixed(0)}fps`;
    applyQuality(q);
    autoPhase = 'watch';
    autoMeter = new FpsMeter();
    showQuality();
    return;
  }
  if (autoMeter.elapsed < AUTO_WATCH_MS) return;
  const fps = autoMeter.fps;
  autoMeter = new FpsMeter();
  if (fpsOk(fps) || quality === 'low') return;
  autoNote = `${quality}→${stepDown(quality)} at ${fps.toFixed(0)}fps`;
  applyQuality(stepDown(quality));
  showQuality();
}
/** 개발용 표시의 품질 부분: 단계, 자동이면 재는 중·지켜보는 중과 마지막으로 바꾼 일 */
function qualityLine(): string {
  if (!autoPhase) return `${quality} · manual`;
  const state = autoPhase === 'measure' ? `auto measuring ${Math.floor(autoMeter.elapsed / 1000)}/${AUTO_MEASURE_MS / 1000}s` : 'auto watching';
  return `${quality} · ${state}${autoNote ? ` · ${autoNote}` : ''}`;
}
applyQuality(quality);
showQuality();
onLang(showQuality);

// ---------- 상자만 따로 띄우기 (Document Picture-in-Picture). 지원하지 않는 브라우저에서는 버튼을 숨긴다 ----------
const pipButton = $<HTMLButtonElement>('pip');
pipButton.innerHTML = ICONS.pip;
/** 그리기 루프가 도는 창. 원래 창이 가려지면 그 창의 requestAnimationFrame이 멈추므로 PiP 창의 것으로 돌린다 */
let loopWin: Window = window;
const pip = createPip(canvas, {
  enter(win) {
    pipRoot = win.document.documentElement;
    pipRoot.lang = lang();
    shownDl = -1;
    win.addEventListener('resize', () => view.resize());
    view.resize();
    loopWin = win;
    schedule();
    pipButton.setAttribute('aria-pressed', 'true');
    setTip(pipButton, 'pipClose');
    setText(msg, 'pipAway');
    msg.hidden = false;
  },
  leave() {
    pipRoot = null;
    shownDl = -1;
    view.resize();
    loopWin = window;
    schedule();
    pipButton.setAttribute('aria-pressed', 'false');
    setTip(pipButton, 'pipOpen');
    // 아직 첫 스냅샷 전이면 시작 안내로 되돌린다
    setText(msg, 'loading');
    msg.hidden = snap !== null;
  },
});
pipButton.hidden = !pipSupported();
pipButton.addEventListener('click', () => {
  if (pip.window) pip.close();
  else pip.open().catch(() => (pipButton.hidden = true));
});

// ---------- 그리기 ----------
const perf = $('perf');
perf.hidden = !DEBUG;
let frames = 0;
let fpsSince = performance.now();
/** 첫 화면(첫 스냅샷을 그린 프레임)과 실사풍 지형이 붙은 때 (페이지를 열고부터 ms) */
let firstAt = 0;
let realAt = 0;

function schedule(): void {
  const w = loopWin;
  // 창을 바꾸기 전에 걸어 둔 호출은 버린다 (두 루프가 함께 돌지 않게)
  w.requestAnimationFrame(() => {
    if (w === loopWin) frame();
  });
}

function frame(): void {
  // 창마다 시간 기준이 달라 requestAnimationFrame이 주는 시각 대신 이 창의 시계를 쓴다
  const now = performance.now();
  voxels.update(now);
  critters.setView(view.camera, canvas.height);
  critters.update(now);
  glass.update(now);
  webs.update(now, glass.fog(), view.cellPixels());
  followFrame();
  if (view.update()) dirty = true;
  voxels.setDetail(view.cellPixels());
  if (snap && dirty && now - lastBuild > REBUILD_INTERVAL) {
    terrain.sync(snap, view.cutPlane());
    voxels.rebuild(snap, view.cutPlane());
    dirty = false;
    lastBuild = now;
  }
  const play = playFrame(now);
  if (play) applySky(play.tick, play.soften);
  else if (snap) applySky(snap.tick);
  const focus = view.focus();
  const dof = PROFILES[quality].dof;
  stage.setDof(focus && dof && realOn ? { ...focus, mode: dof } : null);
  stage.render(view.camera);
  // 그린 직후에 옮겨 그려야 WebGL 캔버스가 비워지기 전이다
  if (recorder && play) recorder.frame(`Day ${dayNumber(play.tick)}`, 'Glass Terrarium');
  if (snap && !firstAt) firstAt = performance.now();
  stepAuto(now);

  if (DEBUG) showPerf(now);
  schedule();
}
/** 개발용 표시의 지형 부분 (실사풍): 꼭짓점 수, 처음 만든 시간, 다시 만든 횟수와 마지막 시간 */
function terrainLine(): string {
  if (!PROFILES[quality].realistic) return '';
  const s = terrain.stats();
  const k = (n: number) => `${(n / 1000).toFixed(1)}k`;
  const ms = (n: number) => `${n.toFixed(0)}ms`;
  return (
    ` · mesh ${k(s.soilVertices)}+${k(s.rockVertices)}v · build ${ms(s.firstMs)} (worker, ${ms(s.firstWallMs)} wall, main ${ms(s.firstApplyMs)})` +
    ` · rebuilt ${s.rebuilds}× (last ${s.lastChunks} chunks ${ms(s.lastMs)}) · fog ${glass.fog().toFixed(2)}`
  );
}
function showPerf(now: number): void {
  frames++;
  if (now - fpsSince <= 1000) return;
  const fps = (frames * 1000) / (now - fpsSince);
  const boot = `first ${firstAt.toFixed(0)}ms${realAt ? ` · real ${realAt.toFixed(0)}ms` : ''}`;
  const tl = lastFrameBytes ? ` · time-lapse frame ${(lastFrameBytes / 1024).toFixed(1)}KB` : '';
  perf.textContent = `${fps.toFixed(0)} fps · ${(snap?.tps ?? 0).toFixed(1)} tps · ${qualityLine()} · ${boot}${terrainLine()}${tl}`;
  frames = 0;
  fpsSince = now;
}
schedule();
