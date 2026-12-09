import '@fontsource/gowun-batang/700.css';
import * as THREE from 'three';
import './style.css';
import { createControls, type PixelScale, type Projection } from './render/controls';
import { createCritters } from './render/critters';
import { pickCell } from './render/pick';
import { preview } from './render/preview';
import { CENTER, createStage } from './render/scene';
import { createVoxels } from './render/voxels';
import { TIME } from './sim/params';
import { DECO_ENTRY, codexEntry } from './sim/codex';
import { Cell, Kind, type Tool, Variant, X, XZ, Z, daylight, morningTick } from './sim/world';
import { createCodexPanel } from './ui/codex';
import { mergeCodex, readCodex, writeCodex } from './ui/codex-store';
import { ICONS } from './ui/icons';
import { $, segmented, toggle } from './ui/panel';
import { createNameTag } from './ui/nametag';
import { createStatus } from './ui/status';
import { readSave, writeSave } from './ui/storage';
import { type Followed, TOOL_NAMES, deathText, infoText, tagText } from './ui/text';
import { CRITTER_STRIDE, DECO_STRIDE, type FromWorker, type Snapshot, type ToWorker } from './worker/protocol';

/** 복셀 재구성은 이 간격(ms) 이상 벌어지게 한다 */
const REBUILD_INTERVAL = 100;
/** 햇빛이 이보다 약하면 글자·조작부를 밤 톤으로 바꾼다 */
const NIGHT_TONE_BELOW = 0.35;
/** 아침·저녁으로 부르는 햇빛 범위 (그보다 밝으면 낮) */
const TWILIGHT_BELOW = 0.75;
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
/** 이 폭 이상이면 현황 패널을 처음부터 펼쳐 둔다 */
const PANEL_OPEN_MIN_WIDTH = 1000;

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
// 물 위의 생물은 화면의 수면 높이에 세운다
const critters = createCritters(stage.scene, stage.clipPlanes, voxels.waterLevel);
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
  if (dl <= 0) return 'Night';
  if (dl >= TWILIGHT_BELOW) return 'Day';
  // 하루의 앞 1/4과 뒤 1/4은 해가 오르는 쪽
  const p = (tick % TIME.dayTicks) / TIME.dayTicks;
  return p < 0.25 || p > 0.75 ? 'Morning' : 'Evening';
}

function applySky(tick: number): void {
  const dl = daylight(tick);
  stage.setDaylight(dl);
  if (Math.abs(dl - shownDl) < 0.01) return;
  shownDl = dl;
  root.style.setProperty('--dl', dl.toFixed(2));
  const tone = prefersDark.matches || dl < NIGHT_TONE_BELOW ? 'dark' : 'light';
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
  lid.textContent = open ? '뚜껑 닫기' : '뚜껑 열기';
}

// ---------- 칸 정보 ----------
const info = $('info');
let infoId = 0;
function showInfo(text: string): void {
  info.textContent = text;
  info.hidden = false;
}

/** 전설 발견: 화면 위쪽에 크게 몇 초 동안 (다른 등급은 showInfo 한 줄) */
const legendEl = $('legend');
const legendPic = $<HTMLImageElement>('legend-pic');
const legendName = $('legend-name');
let legendTimer = 0;
function showLegend(ids: string[]): void {
  legendName.textContent = ids.map((id) => codexEntry(id)?.name.ko ?? id).join(', ');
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
    if (m.id === infoId && m.info) showInfo(`(${m.x}, ${m.z}) 높이 ${m.y} · ${infoText(m.info)}`);
    return;
  }
  if (m.type === 'tool-failed') {
    showInfo(`${TOOL_NAMES[m.tool]} · 여기에는 놓을 수 없어요`);
    return;
  }
  if (m.type === 'saved') {
    void writeSave(m.data);
    return;
  }
  if (m.type === 'started') {
    if (m.from === 'old-version') showInfo('저장 형식이 바뀌어 새 상자로 시작합니다');
    if (m.catchUp > 0) showCatchUp(0, m.catchUp, false);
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
    if (others.length) showInfo(`새 종 발견 · ${others.map((id) => codexEntry(id)?.name.ko ?? id).join(', ')}`);
    if (legends.length) showLegend(legends);
    if (codexPanel.hidden !== true) renderCodex();
    return;
  }
  snap = m;
  dirty = true;
  critters.setSnapshot(m, performance.now());
  refreshFollow();
  msg.hidden = true;
  dayEl.textContent = `Day ${Math.floor(m.tick / TIME.dayTicks) + 1}`;
  phaseEl.textContent = phaseName(m.tick, daylight(m.tick));
  if (m.status) {
    status.update(m.status);
    showLid(m.status.lidOpen);
  }
};
// ---------- 따라잡기: 빨리 감기로 보여 주고, 건너뛰면 화면 갱신 없이 끝낸다 ----------
const catchUpBox = $('catchup');
const catchUpText = $('catchup-text');
const catchUpSkip = $<HTMLButtonElement>('catchup-skip');
catchUpSkip.addEventListener('click', () => send({ type: 'skip-catch-up' }));
function showCatchUp(done: number, total: number, skipping: boolean): void {
  if (done >= total) {
    catchUpBox.hidden = true;
    return;
  }
  const days = Math.max(1, Math.round(total / TIME.dayTicks));
  const pct = Math.floor((done / total) * 100);
  catchUpText.textContent = skipping
    ? `남은 시간을 건너뛰는 중… ${pct}%`
    : `자리를 비운 사이 ${days}일을 빨리 감는 중… ${pct}%`;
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
segmented($('tool-list'), TOOL_ORDER.map((t) => [t, TOOL_NAMES[t]] as const), tool, (t) => {
  tool = t;
  hand.classList.toggle('armed', t !== 'look');
  showInfo(t === 'look' ? '상자를 누르면 그 칸의 상태가 보입니다' : `${TOOL_NAMES[t]} · 상자를 눌러서 넣기`);
});
lid.addEventListener('click', () => send({ type: 'lid', open: lid.getAttribute('aria-pressed') !== 'true' }));

const reset = $<HTMLButtonElement>('reset');
let armedAt = 0;
reset.addEventListener('click', () => {
  if (performance.now() - armedAt < RESET_CONFIRM) {
    send({ type: 'reset', seed: (Math.random() * 2 ** 32) >>> 0 });
    reset.textContent = '처음부터';
    armedAt = 0;
    return;
  }
  armedAt = performance.now();
  reset.textContent = '한 번 더 누르면 처음부터';
  setTimeout(() => {
    if (performance.now() - armedAt >= RESET_CONFIRM) reset.textContent = '처음부터';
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
  tagAt.copy(followAt).setY(followAt.y + TAG_LIFT).project(view.camera);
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
  if (!tap) return;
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
  // 끌어서 돌리거나 옮기면 따라가기를 놓는다
  if (down && e.buttons !== 0 && Math.hypot(e.clientX - down.x, e.clientY - down.y) >= TAP_MOVE) stopFollow();
  if (e.pointerType !== 'mouse' || e.buttons !== 0 || performance.now() - lastHover < HOVER_INTERVAL) return;
  lastHover = performance.now();
  const hit = cellAt(e.clientX, e.clientY);
  if (hit) ask(hit.x, hit.y, hit.z);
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
  voxels.update(now);
  critters.update(now);
  followFrame();
  if (view.update()) dirty = true;
  voxels.setDetail(view.cellPixels());
  if (snap && dirty && now - lastBuild > REBUILD_INTERVAL) {
    voxels.rebuild(snap, view.cutPlane());
    dirty = false;
    lastBuild = now;
  }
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
