/// <reference lib="webworker" />
/**
 * 시뮬레이션 루프는 여기서만 돈다. 메인 스레드는 스냅샷을 받아 그리기만 한다.
 * 스냅샷은 매 틱이 아니라 약 140ms마다 Transferable로 보낸다.
 */
import { type CodexWatch, createWatch, observe } from '../sim/codex';
import { dayOf, note, sample } from '../sim/journal';
import { JOURNAL, TIME } from '../sim/params';
import { catchUpTicks, deserialize, serialize } from '../sim/save';
import { newWorld } from '../sim/setup';
import { step } from '../sim/step';
import { applyTool, inspect, setLid } from '../sim/tools';
import { type World, morningTick } from '../sim/world';
import { packFrame } from './frame';
import { type FromWorker, SNAPSHOT_INTERVAL, type Snapshot, type Status, type ToWorker } from './protocol';
import { noteRain, packCells, packCritters, packDeco } from './snapshot';

const LOOP_INTERVAL = 8;
/** 한 번의 루프에서 계산에 쓰는 최대 시간(ms). 느린 기기에서 메시지 처리가 밀리지 않게 한다 */
const LOOP_BUDGET = 35;
/** 밀린 틱은 이만큼까지만 쌓는다. 그 이상은 버려서 느린 기기가 영영 못 따라잡는 일을 막는다 */
const MAX_BACKLOG = 30;
const TPS_WINDOW = 1000;
/** 화면에 보내는 일지 사건 수 */
const EVENTS_SHOWN = 40;
/** 이 간격(ms)마다 저장해 메인에 보낸다 (SPEC 10절) */
const SAVE_INTERVAL = 10_000;
/**
 * 따라잡을 때 한 번의 루프에서 계산에 쓰는 시간(ms)과 진행률을 보내는 간격.
 * 따라잡는 동안에도 스냅샷을 보내 빨리 감기로 보여 주고, 건너뛰면 스냅샷 없이 더 길게 돌린다.
 */
const CATCH_UP_BUDGET = 60;
const SKIP_BUDGET = 200;
const CATCH_UP_POST = 150;

const ctx = self as unknown as DedicatedWorkerGlobalScope;

let world: World | null = null;
let running = true;
let speed = 1;
let backlog = 0;
let last = performance.now();
let lastPost = 0;
let lastPostedTick = -1;
let lastPostedTps = -1;
let tps = 0;
let tpsCount = 0;
let tpsSince = performance.now();
/** 도구·뚜껑처럼 틱과 상관없이 바뀐 것이 있으면 바로 다시 보낸다 */
let changed = true;
/** 마지막으로 보낸 현황의 기준: 마지막 기록 틱과 마지막 일지 사건 */
let sentSampleTick = -1;
let sentEvent: unknown = null;
/** 따라잡기: 남은 틱과 전체 틱, 건너뛰는 중인지 */
let catchUpLeft = 0;
let catchUpTotal = 0;
let skipping = false;
let lastCatchUpPost = 0;
let lastSave = performance.now();
/** 도감 판정 (SPEC-v2 2절). "처음부터"를 눌러도 이어진다 */
let watch: CodexWatch = createWatch([]);
let codexFound: string[] = [];
let codexRaised = false;
/** 지난 스냅샷 뒤로 맺힌 결로 비 열 */
let rainLog: number[] = [];

/** 타임랩스는 하루에 한 번, 새 상자가 시작하는 아침 시각에 한 장 남긴다 */
const FRAME_PHASE = morningTick() % TIME.dayTicks;

function postFrame(w: World): void {
  const data = packFrame(w);
  ctx.postMessage({ type: 'frame', day: dayOf(w.tick), tick: w.tick, data } satisfies FromWorker, [data.buffer]);
}

/** 한 틱 돌리고, 개체 수 기록이 남은 틱이면 도감 판정을 한다 (따라잡는 동안에도). 타임랩스 시각이면 한 장 보낸다 */
function advance(w: World): void {
  step(w);
  if (w.tick % TIME.dayTicks === FRAME_PHASE) postFrame(w);
  // 화면 갱신 없이 건너뛰는 동안에는 결로 비를 모으지 않는다 (보여 줄 수 없다)
  if (!skipping) noteRain(w, rainLog);
  if (w.tick % JOURNAL.sampleTicks !== 0) return;
  const s = w.journal.samples[w.journal.samples.length - 1];
  if (!s || s.tick !== w.tick) return;
  const r = observe(w, s, watch);
  if (r.found.length) codexFound.push(...r.found);
  if (r.raised) codexRaised = true;
}

function postCodex(w: World): void {
  if (!codexFound.length && !codexRaised) return;
  ctx.postMessage({ type: 'codex', day: dayOf(w.tick), found: codexFound, max: { ...watch.max } } satisfies FromWorker);
  codexFound = [];
  codexRaised = false;
}

function buildSnapshot(w: World): Snapshot {
  const { cells, values } = packCells(w);
  const rain = Uint16Array.from(rainLog);
  rainLog = [];
  return { type: 'snapshot', tick: w.tick, cells, values, critters: packCritters(w), deco: packDeco(w), tps, humidity: w.humidity, rain, status: buildStatus(w) };
}

/** 기록이나 일지가 바뀌었을 때만 현황을 싣는다 */
function buildStatus(w: World): Status | undefined {
  const j = w.journal;
  const lastSample = j.samples[j.samples.length - 1];
  const lastEvent = j.events[j.events.length - 1];
  if (!changed && lastSample?.tick === sentSampleTick && lastEvent === sentEvent) return undefined;
  sentSampleTick = lastSample?.tick ?? -1;
  sentEvent = lastEvent;
  return { samples: j.samples, now: sample(w), events: j.events.slice(-EVENTS_SHOWN), lidOpen: w.lidOpen };
}

function post(msg: Snapshot): void {
  ctx.postMessage(msg satisfies FromWorker, [msg.cells.buffer, msg.values.buffer, msg.critters.buffer, msg.deco.buffer, msg.rain.buffer]);
}

function save(w: World): void {
  ctx.postMessage({ type: 'saved', data: serialize(w, Date.now()) } satisfies FromWorker);
  lastSave = performance.now();
}

function postCatchUp(): void {
  ctx.postMessage({ type: 'catch-up', done: catchUpTotal - catchUpLeft, total: catchUpTotal, skipping } satisfies FromWorker);
}

/** 자리 비운 시간을 속도와 상관없이 할 수 있는 만큼 돌린다. 끝나면 저장한다 */
function catchUp(w: World, now: number): void {
  const budget = skipping ? SKIP_BUDGET : CATCH_UP_BUDGET;
  while (catchUpLeft > 0 && performance.now() - now < budget) {
    advance(w);
    catchUpLeft--;
    tpsCount++;
  }
  if (catchUpLeft > 0) {
    if (now - lastCatchUpPost >= CATCH_UP_POST) {
      postCatchUp();
      lastCatchUpPost = now;
    }
    return;
  }
  postCatchUp();
  catchUpTotal = 0;
  skipping = false;
  changed = true;
  save(w);
}

function stopCatchUp(): void {
  catchUpLeft = catchUpTotal = 0;
  skipping = false;
}

function start(msg: Extract<ToWorker, { type: 'init' }>): void {
  watch = createWatch(msg.codexKnown, msg.codexMax);
  const loaded = msg.save ? deserialize(msg.save) : null;
  if (loaded) {
    world = loaded.world;
    catchUpLeft = catchUpTotal = catchUpTicks(loaded.savedAt, msg.now);
    if (catchUpTotal > 0) note(world, { day: dayOf(world.tick), kind: 'away', days: catchUpTotal / TIME.dayTicks });
  } else {
    world = newWorld(msg.seed);
    stopCatchUp();
    // 옛 형식 저장이 남아 있지 않게 바로 덮어쓴다
    save(world);
  }
  changed = true;
  const from = loaded ? 'save' : msg.save ? 'old-version' : 'new';
  ctx.postMessage({ type: 'started', from, catchUp: catchUpTotal } satisfies FromWorker);
  // 새 상자의 첫 장은 started 뒤에 보낸다 (메인이 started를 받고 지난 상자의 타임랩스를 지운다)
  if (!loaded) postFrame(world);
  // 따라잡기 전 상태를 먼저 한 번 보낸다. 건너뛰면(빨리 끝내기) 끝날 때까지 화면이 이 상태를 보여 준다
  if (catchUpTotal > 0) post(buildSnapshot(world));
}

function loop(): void {
  const now = performance.now();
  const dt = Math.min(250, now - last);
  last = now;
  // 따라잡는 동안에는 일시정지·속도와 상관없이 돌리고, 저장은 끝난 뒤에 한다 (중간 저장은 남은 시간을 잃는다)
  if (world && catchUpLeft > 0) catchUp(world, now);
  else if (world) {
    if (now - lastSave >= SAVE_INTERVAL) save(world);
    if (running) {
      backlog = Math.min(MAX_BACKLOG, backlog + (dt * speed * TIME.ticksPerSecond) / 1000);
      while (backlog >= 1 && performance.now() - now < LOOP_BUDGET) {
        advance(world);
        backlog--;
        tpsCount++;
      }
    }
  }
  if (world) postCodex(world);
  if (now - tpsSince >= TPS_WINDOW) {
    tps = (tpsCount * 1000) / (now - tpsSince);
    tpsCount = 0;
    tpsSince = now;
  }
  // 멈춰 있으면 바뀐 게 없으니 보내지 않는다 (틱 수 표시가 바뀔 때만 한 번 더 보낸다). 건너뛰는 동안은 보내지 않는다
  if (
    world &&
    !skipping &&
    now - lastPost >= SNAPSHOT_INTERVAL &&
    (changed || world.tick !== lastPostedTick || tps !== lastPostedTps)
  ) {
    post(buildSnapshot(world));
    changed = false;
    lastPost = now;
    lastPostedTick = world.tick;
    lastPostedTps = tps;
  }
  setTimeout(loop, skipping ? 0 : LOOP_INTERVAL);
}

ctx.onmessage = (e: MessageEvent<ToWorker>) => {
  const msg = e.data;
  switch (msg.type) {
    case 'init':
      start(msg);
      break;
    case 'reset':
      world = newWorld(msg.seed);
      if (catchUpLeft > 0) {
        catchUpLeft = 0;
        postCatchUp();
      }
      stopCatchUp();
      changed = true;
      save(world);
      postFrame(world);
      break;
    case 'save-now':
      if (world && catchUpLeft === 0) save(world);
      break;
    case 'skip-catch-up':
      if (catchUpLeft > 0) {
        skipping = true;
        postCatchUp();
      }
      break;
    case 'running':
      running = msg.running;
      backlog = 0;
      break;
    case 'speed':
      speed = msg.speed;
      break;
    case 'tool':
      if (!world) break;
      if (applyTool(world, msg.tool, msg.x, msg.y, msg.z)) changed = true;
      else ctx.postMessage({ type: 'tool-failed', tool: msg.tool } satisfies FromWorker);
      break;
    case 'lid':
      if (world) setLid(world, msg.open);
      changed = true;
      break;
    case 'inspect':
      if (world) ctx.postMessage({ type: 'info', id: msg.id, x: msg.x, y: msg.y, z: msg.z, info: inspect(world, msg.x, msg.y, msg.z) } satisfies FromWorker);
      break;
  }
};

loop();
