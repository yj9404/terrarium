/// <reference lib="webworker" />
/**
 * 시뮬레이션 루프는 여기서만 돈다. 메인 스레드는 스냅샷을 받아 그리기만 한다.
 * 스냅샷은 매 틱이 아니라 약 140ms마다 Transferable로 보낸다.
 */
import { dayOf, note, sample } from '../sim/journal';
import { TIME } from '../sim/params';
import { catchUpTicks, deserialize, serialize } from '../sim/save';
import { newWorld } from '../sim/setup';
import { step } from '../sim/step';
import { applyTool, inspect, setLid } from '../sim/tools';
import { Cell, type Critter, Kind, N, TOP, type World, idx, isPlant } from '../sim/world';
import { CRITTER_STRIDE, type FromWorker, SNAPSHOT_INTERVAL, type Snapshot, type Status, type ToWorker } from './protocol';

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
/** 따라잡을 때 한 번의 루프에서 계산에 쓰는 시간(ms)과 진행률을 보내는 간격 */
const CATCH_UP_BUDGET = 60;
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
/** 따라잡기: 남은 틱과 전체 틱 */
let catchUpLeft = 0;
let catchUpTotal = 0;
let lastCatchUpPost = 0;
let lastSave = performance.now();

/**
 * 걷는 생물은 이끼·낙엽·잎·씨앗 칸 안에도 설 수 있는데, 그 칸은 상자로 그려져 생물을 가린다.
 * 화면에는 그 더미 위 첫 빈 칸에 올려 보인다 (시뮬레이션 위치는 그대로).
 */
function shownY(w: World, c: Critter): number {
  let y = c.y;
  while (y < TOP && w.type[idx(c.x, y, c.z)] !== Cell.AIR && w.type[idx(c.x, y, c.z)] !== Cell.WATER) y++;
  return y;
}

function buildSnapshot(w: World): Snapshot {
  const cells = w.type.slice();
  const values = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const t = cells[i];
    const v = t === Cell.SOIL ? w.moist[i] : isPlant(t) || t === Cell.FUNG ? w.energy[i] : 0;
    values[i] = v <= 0 ? 0 : v >= 1 ? 255 : (v * 255) | 0;
  }
  const cr = w.critters;
  const groups: Array<[Critter[], number]> = [
    [cr.bugs, Kind.BUG],
    [cr.spiders, Kind.SPIDER],
    [cr.snails, Kind.SNAIL],
    [cr.worms, Kind.WORM],
  ];
  const critters = new Int32Array(groups.reduce((n, [list]) => n + list.length, 0) * CRITTER_STRIDE);
  let o = 0;
  for (const [list, kind] of groups)
    for (const c of list) {
      critters[o++] = c.id;
      critters[o++] = c.x;
      critters[o++] = kind === Kind.WORM ? c.y : shownY(w, c);
      critters[o++] = c.z;
      critters[o++] = kind;
      critters[o++] = c.dir;
    }
  return { type: 'snapshot', tick: w.tick, cells, values, critters, tps, status: buildStatus(w) };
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
  ctx.postMessage(msg satisfies FromWorker, [msg.cells.buffer, msg.values.buffer, msg.critters.buffer]);
}

function save(w: World): void {
  ctx.postMessage({ type: 'saved', data: serialize(w, Date.now()) } satisfies FromWorker);
  lastSave = performance.now();
}

/** 자리 비운 시간을 화면 없이 돌린다. 끝나면 true */
function catchUp(w: World, now: number): boolean {
  while (catchUpLeft > 0 && performance.now() - now < CATCH_UP_BUDGET) {
    step(w);
    catchUpLeft--;
  }
  if (catchUpLeft > 0) {
    if (now - lastCatchUpPost >= CATCH_UP_POST) {
      ctx.postMessage({ type: 'catch-up', done: catchUpTotal - catchUpLeft, total: catchUpTotal } satisfies FromWorker);
      lastCatchUpPost = now;
    }
    return false;
  }
  catchUpTotal = 0;
  changed = true;
  save(w);
  return true;
}

function start(msg: Extract<ToWorker, { type: 'init' }>): void {
  const loaded = msg.save ? deserialize(msg.save) : null;
  if (loaded) {
    world = loaded.world;
    catchUpLeft = catchUpTotal = catchUpTicks(loaded.savedAt, msg.now);
    if (catchUpTotal > 0) note(world, { day: dayOf(world.tick), kind: 'away', days: catchUpTotal / TIME.dayTicks });
  } else {
    world = newWorld(msg.seed);
    catchUpLeft = catchUpTotal = 0;
    // 옛 형식 저장이 남아 있지 않게 바로 덮어쓴다
    save(world);
  }
  changed = true;
  const from = loaded ? 'save' : msg.save ? 'old-version' : 'new';
  ctx.postMessage({ type: 'started', from, catchUp: catchUpTotal } satisfies FromWorker);
}

function loop(): void {
  const now = performance.now();
  const dt = Math.min(250, now - last);
  last = now;
  if (world && catchUpLeft > 0) {
    // 따라잡는 동안에는 화면을 보내지 않는다
    if (!catchUp(world, now)) {
      setTimeout(loop, LOOP_INTERVAL);
      return;
    }
  } else if (world && now - lastSave >= SAVE_INTERVAL) save(world);
  if (world && running) {
    backlog = Math.min(MAX_BACKLOG, backlog + (dt * speed * TIME.ticksPerSecond) / 1000);
    while (backlog >= 1 && performance.now() - now < LOOP_BUDGET) {
      step(world);
      backlog--;
      tpsCount++;
    }
  }
  if (now - tpsSince >= TPS_WINDOW) {
    tps = (tpsCount * 1000) / (now - tpsSince);
    tpsCount = 0;
    tpsSince = now;
  }
  // 멈춰 있으면 바뀐 게 없으니 보내지 않는다 (틱 수 표시가 바뀔 때만 한 번 더 보낸다)
  if (world && now - lastPost >= SNAPSHOT_INTERVAL && (changed || world.tick !== lastPostedTick || tps !== lastPostedTps)) {
    post(buildSnapshot(world));
    changed = false;
    lastPost = now;
    lastPostedTick = world.tick;
    lastPostedTps = tps;
  }
  setTimeout(loop, LOOP_INTERVAL);
}

ctx.onmessage = (e: MessageEvent<ToWorker>) => {
  const msg = e.data;
  switch (msg.type) {
    case 'init':
      start(msg);
      break;
    case 'reset':
      world = newWorld(msg.seed);
      catchUpLeft = catchUpTotal = 0;
      changed = true;
      save(world);
      break;
    case 'save-now':
      if (world && catchUpLeft === 0) save(world);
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
