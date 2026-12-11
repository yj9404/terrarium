/**
 * 렌더 bench (개발용, bench.html). 시드를 고정한 세계를 며칠 돌리고 쥐며느리를 상한(700) 근처까지 채운 뒤,
 * 미리 만든 스냅샷을 140ms마다 바꿔 끼우며 실제 화면과 같은 순서로 갱신·그리기를 잰다.
 * 시뮬레이션 계산은 측정 전에 끝내 두므로 숫자에는 렌더 쪽 비용만 들어간다.
 * ?moss=N: 맨흙 지표 위 빈 칸을 N개까지 이끼로 덮는다 (이끼가 수천 칸일 때의 그리기 비용 확인용). 에너지는 칸마다 달라 누런 이끼도 섞인다.
 * ?flowers=N: 줄기 끝 N개를 꽃으로 바꿔 둔다. ?view와 같이 쓰면 첫 꽃을 화면 가운데에 두고 본다 (꽃 모델 확인용).
 * ?quality=low,medium,high (기본 셋 다): 품질마다 전체(낮)·전체(밤)·확대(낮)를 잰다. 도트 배율은 그 품질의 기본값.
 * 보통·높음은 실사풍(매끄러운 지형, 움직이는 해, 하늘 환경광, 유리 결로, 실사풍 물)으로 잰다. 지형 메시는 화면과 같이
 * 지형 Worker가 만들고, 다 만들어진 뒤에 재기 시작한다. 결로는 짙게(?fog=0.8 기본) 고정해 가장 무거운 때를 잰다.
 * ?lod: 이끼 LOD 비교 장면을 더한다 (보통 품질). ?view&quality=high&dl=0처럼 구경 모드에서 품질·햇빛을 고를 수 있다.
 * ?view&cut=pond: 상자 가운데 단면(x = 0 또는 z = 0)에 가장 많이 걸린 웅덩이를 찾아 그 축으로 자르고 웅덩이로 확대한다 (물 단면 확인용).
 * 품질마다 눈높이 시점(낮·밤)도 잰다. 보통은 틸트시프트, 높음은 깊이 기반 피사계 심도가 켜진다. ?view&eye는 눈높이로 들어가 본다.
 * ?still=spider: 거미를 모든 스냅샷에서 첫 스냅샷 자리에 세워 둔다 (화면 쪽에만). 유리벽·줄기 가까이 선 거미 둘레에
 * 거미줄이 쳐지고 거미가 그 위에 앉는다. ?view와 같이 쓰면 첫 거미줄이 쳐질 때 그리로 확대한다 (거미줄에 앉기 확인용).
 */
import * as THREE from 'three';
import { createControls } from '../render/controls';
import { createCritters } from '../render/critters';
import { aimPoint } from '../render/pick';
import { createCondensation } from '../render/glass';
import { createTerrain } from '../render/terrain';
import type { PixelScale } from '../render/controls';
import { PROFILES, type Quality, type QualityProfile, type WaterLook } from '../render/quality';
import { CENTER, createStage, nightness } from '../render/scene';
import { createVoxels } from '../render/voxels';
import { createWebs } from '../render/webs';
import { BUG, FLOWER, TIME } from '../sim/params';
import { newWorld } from '../sim/setup';
import { step } from '../sim/step';
import { applyTool } from '../sim/tools';
import { Cell, type Critter, DecoKind, Kind, N, Variant, X, XZ, Y, Z, type World, daylight, idx, isCover, isGround } from '../sim/world';
import { CRITTER_STRIDE, SNAPSHOT_INTERVAL, type Snapshot } from '../worker/protocol';
import { noteRain, packCells, packCritters, packDeco } from '../worker/snapshot';

const params = new URLSearchParams(location.search);
const DAYS = Number(params.get('days') ?? 20);
const SEED = Number(params.get('seed') ?? 1);
const FLOWERS = Number(params.get('flowers') ?? 0);
const MOSS = Number(params.get('moss') ?? 0);
/** ?deco: 상자 가운데에 장식 개체와 변이를 한 줄로 늘어놓는다 (모델 눈 확인용) */
const DECO = params.has('deco');
/** 실사풍 결로 세기 (0~1). 습도와 상관없이 고정한다 */
const FOG = Number(params.get('fog') ?? 0.8);
const STILL_SPIDERS = params.get('still') === 'spider';
const QUALITIES = (params.get('quality') ?? 'low,medium,high').split(',').filter((q): q is Quality => q in PROFILES);
/** 원인을 가르는 실험용: 품질 프로필의 항목을 덮어쓴다 (?px=2, ?shadows=0, ?glow=0, ?water=1) */
const OVERRIDE: Partial<QualityProfile> = {
  ...(params.has('px') && { pixelScale: Number(params.get('px')) as PixelScale }),
  ...(params.has('shadows') && { shadows: params.get('shadows') === '1' }),
  ...(params.has('glow') && { nightGlow: params.get('glow') === '1' }),
  ...(params.has('water') && { water: Number(params.get('water')) as WaterLook }),
};
/** 반복 재생할 스냅샷 수와 스냅샷 사이 틱 수 (3× 속도: 5틱/초 × 3 × 140ms ≈ 2틱) */
const FRAMES = 30;
const TICKS_PER_FRAME = 2;
/** 탭이 가려져도 rAF에 기대지 않도록 시간을 직접 진행한다: 프레임마다 1/60초 */
const FRAME_MS = 1000 / 60;
const WARMUP_FRAMES = 60;
const MEASURE_FRAMES = 300;
/** main.ts와 같은 재구성 간격 */
const REBUILD_INTERVAL = 100;

const out = document.getElementById('out')!;
const log = (s: string) => (out.textContent = s);
/** 모든 스냅샷의 거미를 첫 스냅샷의 거미(자리·방향 그대로)로 바꾼다. 다른 생물은 그대로 움직인다 */
function holdSpiders(frames: Snapshot[]): void {
  const split = (c: Int32Array) => {
    const keep: number[] = [];
    const spiders: number[] = [];
    for (let o = 0; o < c.length; o += CRITTER_STRIDE) (c[o + 4] === Kind.SPIDER ? spiders : keep).push(...c.subarray(o, o + CRITTER_STRIDE));
    return { keep, spiders };
  };
  const held = split(frames[0].critters).spiders;
  for (const f of frames) f.critters = Int32Array.from([...split(f.critters).keep, ...held]);
}

const nextFrame = () => new Promise<number>((r) => requestAnimationFrame(r));
/** 이벤트 루프에 한 번 양보한다 (가려진 탭에서도 멈추지 않는다) */
const channel = new MessageChannel();
const yieldTask = () =>
  new Promise<void>((r) => {
    channel.port1.onmessage = () => r();
    channel.port2.postMessage(0);
  });

/** 줄기 끝(위가 줄기가 아니고 아래가 줄기인 칸) n개를 꽃으로 바꾼다. 바꾼 칸 [x, y, z] 목록 */
function forceFlowers(w: World, n: number): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = [];
  for (let i = XZ; i < N - XZ && out.length < n; i++) {
    if (w.type[i] !== Cell.STEM || w.type[i + XZ] === Cell.STEM || w.type[i - XZ] !== Cell.STEM) continue;
    w.type[i] = Cell.FLOWER;
    w.energy[i] = FLOWER.bloomDaysMin + FLOWER.bloomDaysSpread;
    out.push([i % X, Math.floor(i / XZ), Math.floor(i / X) % Z]);
  }
  return out;
}

/** 맨흙 지표 위 빈 칸을 n개까지 이끼로 덮는다 (열 순서를 섞어 상자 전체에 퍼지게). 덮은 수 */
function forceMoss(w: World, n: number): number {
  const cols: number[] = [];
  for (let z = 1; z < Z - 1; z++) for (let x = 1; x < X - 1; x++) cols.push(z * X + x);
  for (let k = cols.length - 1; k > 0; k--) {
    const j = w.rng.int(k + 1);
    [cols[k], cols[j]] = [cols[j], cols[k]];
  }
  let done = 0;
  for (const c of cols) {
    if (done >= n) break;
    const x = c % X;
    const z = (c / X) | 0;
    const i = idx(x, w.surface[c], z);
    if (w.type[i] !== Cell.SOIL || w.type[i + XZ] !== Cell.AIR) continue;
    w.type[i + XZ] = Cell.MOSS;
    w.energy[i + XZ] = 0.15 + 0.85 * w.rng.next();
    done++;
  }
  return done;
}

/**
 * 장식 개체 종류마다 하나씩 가운데 줄에 놓을 스냅샷 조각 [id, 종류, x, y, z, …]과 그 줄의 가운데.
 * 시뮬레이션의 장식 규칙은 조건이 안 맞으면 바로 치우므로 세계에 넣지 않고 스냅샷에만 덧붙인다.
 * 변이 생물·변이 칸은 세계에 직접 만든다
 */
function showcase(w: World): { deco: Int32Array; at: [number, number, number] } {
  const z = Z >> 1;
  const top = (x: number, zz = z) => w.surface[zz * X + x] + 1;
  const list: number[] = [];
  let id = 1e6;
  const put = (kind: number, x: number, y: number, zz = z) => list.push(id++, kind, x, y, zz);
  put(DecoKind.FIREFLY, 22, top(22) + 2);
  put(DecoKind.AURORA, 24, top(24) + 2);
  put(DecoKind.BUTTERFLY, 27, top(27) + 1);
  put(DecoKind.GLASSWING, 30, top(30) + 1);
  put(DecoKind.GIANT_MUSHROOM, 34, top(34));
  put(DecoKind.FROG, 38, top(38));
  put(DecoKind.RAINBOW, X >> 1, 0, Z >> 1);
  // 화석: 가운데에서 가장 가까운 위가 트인 돌
  let best = -1;
  for (let zz = 1; zz < Z - 1; zz++)
    for (let x = 1; x < X - 1; x++) {
      const i = idx(x, w.surface[zz * X + x], zz);
      if (w.type[i] !== Cell.ROCK) continue;
      const d = Math.abs(x - 32) + Math.abs(zz - z);
      if (best < 0 || d < Math.abs((best % X) - 32) + Math.abs((Math.floor(best / X) % Z) - z)) best = i;
    }
  if (best >= 0) put(DecoKind.FOSSIL, best % X, Math.floor(best / XZ), Math.floor(best / X) % Z);
  // 변이 생물: 줄 앞(z+2)으로 옮겨 놓는다
  const move = (c: Critter | undefined, variant: number, x: number) => {
    if (!c) return;
    c.variant = variant;
    [c.x, c.y, c.z] = [x, top(x, z + 2), z + 2];
  };
  move(w.critters.bugs[0], Variant.WHITE, 24);
  move(w.critters.snails[0], Variant.GOLD, 28);
  move(w.critters.snails[1], Variant.RAINBOW, 31);
  move(w.critters.spiders[0], Variant.SILVER, 35);
  // 변이 칸: 줄 뒤(z−2) 지표 위
  for (const [x, t] of [
    [26, Cell.FLOWER_BLUE],
    [33, Cell.FUNG_GLOW],
  ] as const) {
    const i = idx(x, top(x, z - 2), z - 2);
    if (w.type[i] === Cell.AIR) {
      w.type[i] = t;
      w.energy[i] = 1;
    }
  }
  return { deco: Int32Array.from(list), at: [30, top(30), z] };
}

/**
 * 상자 가운데 단면(장면 x = 0이면 칸 x 31|32 사이, z도 같다)에 걸친 고인 물 칸을 세어, 더 많이 걸린 축과
 * 그 물의 가운데(단면 위, 수면 높이)를 돌려준다. 걸린 물이 없으면 null
 */
function pondOnCut(snap: Snapshot): { axis: 'x' | 'z'; at: THREE.Vector3; count: number } | null {
  const T = snap.cells;
  const V = snap.values;
  let best: { axis: 'x' | 'z'; at: THREE.Vector3; count: number } | null = null;
  const mid = Math.round(CENTER);
  for (const axis of ['x', 'z'] as const) {
    // 단면을 따라 칸마다 걸린 물 칸 수와 수면, 이어진 구간 중 가장 큰 것
    let run = { count: 0, sum: 0, top: 0 };
    let pick = run;
    for (let k = 1; k < X - 1; k++) {
      let n = 0;
      for (let y = 1; y < Y; y++)
        for (const a of [mid, mid + 1]) {
          const i = axis === 'x' ? idx(a, y, k) : idx(k, y, a);
          if (T[i] !== Cell.WATER || V[i] === 255) continue;
          n++;
          run.top = Math.max(run.top, y);
        }
      if (n) {
        run.count += n;
        run.sum += k * n;
        if (run.count > pick.count) pick = run;
      } else run = { count: 0, sum: 0, top: 0 };
    }
    const { count, sum, top } = pick;
    if (!count || (best && best.count >= count)) continue;
    const along = sum / count - CENTER;
    best = { axis, count, at: axis === 'x' ? new THREE.Vector3(0, top + 0.5, along) : new THREE.Vector3(along, top + 0.5, 0) };
  }
  return best;
}

/** top-level await를 쓰지 않는다: 모듈 평가가 끝나지 않으면 페이지가 계속 '불러오는 중'으로 남는다 */
async function main(): Promise<void> {
  // ---------- 세계 준비 ----------
  log(`세계를 ${DAYS}일 돌리는 중…`);
  await nextFrame();
  const w = newWorld(SEED);
  // 하루씩 끊어 돌려 그 사이에 페이지가 응답하게 한다
  for (let d = 0; d < DAYS; d++) {
    for (let t = 0; t < TIME.dayTicks; t++) step(w);
    log(`세계를 돌리는 중… ${d + 1}/${DAYS}일`);
    await yieldTask();
  }
  const mossAdded = MOSS ? forceMoss(w, MOSS) : 0;
  const flowers = forceFlowers(w, FLOWERS);
  const shown = DECO ? showcase(w) : null;
  /** 쥐며느리를 상한까지 채운다. 도구와 같은 규칙으로 놓으므로 설 수 있는 자리에만 들어간다 */
  function topUp(): void {
    for (let k = 0; k < 20000 && w.critters.bugs.length < BUG.cap; k++) {
      const x = 1 + w.rng.int(X - 2);
      const z = 1 + w.rng.int(Z - 2);
      applyTool(w, 'bug', x, w.surface[z * X + x] + 1, z);
    }
  }
  const frames: Snapshot[] = [];
  for (let f = 0; f < FRAMES; f++) {
    const rain: number[] = [];
    for (let t = 0; t < TICKS_PER_FRAME; t++) {
      step(w);
      noteRain(w, rain);
    }
    topUp();
    const { cells, values } = packCells(w);
    const deco = packDeco(w);
    frames.push({
      type: 'snapshot',
      tick: w.tick,
      cells,
      values,
      critters: packCritters(w),
      deco: shown ? Int32Array.from([...deco, ...shown.deco]) : deco,
      tps: 0,
      humidity: w.humidity,
      rain: Uint16Array.from(rain),
    });
  }
  if (STILL_SPIDERS) holdSpiders(frames);
  const cr = w.critters;
  const population = { bugs: cr.bugs.length, spiders: cr.spiders.length, snails: cr.snails.length, worms: cr.worms.length };
  /** 측정 스냅샷의 이끼·클로버 칸 수 */
  const cover = { moss: 0, clover: 0, mossAdded };
  for (const t of frames[0].cells) {
    if (t === Cell.MOSS) cover.moss++;
    else if (t === Cell.CLOVER) cover.clover++;
  }

  // ---------- 화면 ----------
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const stage = createStage(canvas);
  const terrain = createTerrain(stage.scene);
  const voxels = createVoxels(stage.scene, stage.clipPlanes, terrain.lift, terrain.ground);
  const critters = createCritters(stage.scene, stage.clipPlanes, voxels.waterLevel, terrain.lift);
  const webs = createWebs(stage.scene, stage.clipPlanes, terrain.lift);
  critters.setWebs(webs.find);
  const glass = createCondensation(stage.scene, stage.clipPlanes);
  glass.forceFog(FOG);
  const view = createControls(stage.renderer, canvas, stage.clipPlanes, [...stage.materials, ...voxels.materials]);
  // 눈높이 발밑: 화면(main.ts)과 같은 규칙. 측정 중 지형은 거의 그대로라 첫 스냅샷으로 잰다
  view.setGround((x, z) => {
    const gx = Math.round(x + CENTER);
    const gz = Math.round(z + CENTER);
    if (gx < 1 || gz < 1 || gx > X - 2 || gz > Z - 2) return NaN;
    let g = realNow ? terrain.ground(gx, gz) : NaN;
    for (let y = Y - 1; y > 0; y--) {
      const t = frames[0].cells[idx(gx, y, gz)];
      if (!isGround(t) && !isCover(t)) continue;
      if (Number.isNaN(g) || isCover(t)) g = Math.max(Number.isNaN(g) ? -Infinity : g, y + 0.5);
      break;
    }
    const wl = voxels.waterLevel(gx, gz);
    return Number.isNaN(wl) ? g : Math.max(Number.isNaN(g) ? -Infinity : g, wl);
  });
  /** 지금 그리는 품질 설정과 실사풍 여부 (피사계 심도를 고른다) */
  let lookNow: QualityProfile = PROFILES.medium;
  let realNow = false;
  /** 매 프레임: 눈높이면 피사계 심도를 화면과 같이 넘긴다 */
  function applyDof(): void {
    const focus = view.focus();
    stage.setDof(focus && lookNow.dof && realNow ? { ...focus, mode: lookNow.dof } : null);
  }
  /** 햇빛 dl에 맞는 시각: 스냅샷 날의 한낮(1) 또는 한밤(0). 그 사이는 오전에서 찾는다 */
  const day0 = frames[0].tick - (frames[0].tick % TIME.dayTicks);
  const tickFor = (dl: number) => {
    if (dl >= 1) return day0 + TIME.dayTicks / 4;
    if (dl <= 0) return day0 + (TIME.dayTicks * 3) / 4;
    let t = day0;
    while (daylight(t) < dl && t < day0 + TIME.dayTicks / 4) t++;
    return t;
  };
  /** 품질과 햇빛을 화면과 같은 방법으로 맞춘다. 실사풍은 지형 메시가 준비된 뒤에만 켠다 */
  function setLook(q: Quality, dl: number): void {
    const p = { ...PROFILES[q], ...OVERRIDE };
    terrain.setEnabled(p.realistic);
    const real = p.realistic && terrain.ready();
    lookNow = p;
    realNow = real;
    stage.setRealistic(real);
    voxels.setRealistic(real);
    critters.setRealistic(real);
    glass.setVisible(real);
    stage.setQuality(p);
    voxels.setQuality(p);
    critters.setQuality(p);
    view.setPixelScale(p.pixelScale);
    stage.setDaylight(dl);
    stage.setTime(tickFor(dl));
    glass.setDaylight(dl);
    terrain.setNight(nightness(dl));
    voxels.setDaylight(dl, nightness(dl));
    critters.setNight(nightness(dl));
  }
  /** 실사풍 품질이 있으면 지형 메시를 먼저 만들어 둔다 (Worker, 화면과 같은 경로) */
  if (QUALITIES.some((q) => PROFILES[q].realistic) || params.has('view')) {
    log('지형 메시 만드는 중…');
    terrain.setEnabled(true);
    terrain.sync(frames[0], null);
    for (let k = 0; k < 600 && !terrain.ready(); k++) await nextFrame();
  }
  setLook(QUALITIES[0] ?? 'medium', 1);
  // 개발자 도구에서 품질·햇빛을 바꿔 보며 비교할 수 있게 열어 둔다 (예: bench.setLook('high', 0))
  Object.assign(window, { bench: { stage, voxels, critters, terrain, glass, view, setLook, PROFILES } });
  const gl = stage.renderer.getContext() as WebGL2RenderingContext;
  /** GPU 실행 시간은 타이머 쿼리로 잰다 (readPixels로 기다리면 화면 갱신 주기에 묶여 16.7ms로 나온다) */
  const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2') as { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;

  function instanceCount(): { instances: number; meshes: number } {
    let instances = 0;
    let meshes = 0;
    stage.scene.traverseVisible((o) => {
      if (o instanceof THREE.InstancedMesh && o.count > 0) {
        instances += o.count;
        meshes++;
      }
    });
    return { instances, meshes };
  }

  interface Scenario {
    name: string;
    quality: Quality;
    /** 햇빛 (1 한낮, 0 한밤: 품질 높음이면 블룸이 켜진다) */
    dl: number;
    zoom: number;
    cut?: boolean;
    moss?: boolean | null;
    /** 눈높이 시점 */
    eye?: boolean;
  }
  const scenarios: Scenario[] = [];
  for (const q of QUALITIES)
    scenarios.push(
      { name: `${q} 전체(줌 1) 낮`, quality: q, dl: 1, zoom: 1 },
      { name: `${q} 전체(줌 1) 밤`, quality: q, dl: 0, zoom: 1 },
      { name: `${q} 확대(줌 4) 낮`, quality: q, dl: 1, zoom: 4 },
      { name: `${q} 눈높이 낮`, quality: q, dl: 1, zoom: 1, eye: true },
      { name: `${q} 눈높이 밤`, quality: q, dl: 0, zoom: 1, eye: true },
    );
  if (params.has('lod'))
    scenarios.push(
      { name: '확대(줌 4) 이끼 LOD 끔(판)', quality: 'medium', dl: 1, zoom: 4, moss: false },
      { name: '확대(줌 4) 이끼 LOD 켬(덩어리)', quality: 'medium', dl: 1, zoom: 4, moss: true },
      { name: '전체(줌 1) 이끼 덩어리 강제', quality: 'medium', dl: 1, zoom: 1, moss: true },
      { name: '전체(줌 1) 단면', quality: 'medium', dl: 1, zoom: 1, cut: true },
    );

  const stats = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    const avg = s.reduce((a, b) => a + b, 0) / Math.max(1, s.length);
    return { avg: +avg.toFixed(3), p95: +(s[Math.floor(s.length * 0.95)] ?? 0).toFixed(3), n: s.length };
  };

  async function run(sc: Scenario) {
    setLook(sc.quality, sc.dl);
    const cam = view.camera as THREE.OrthographicCamera;
    cam.zoom = sc.zoom;
    cam.updateProjectionMatrix();
    view.setCut(sc.cut === true);
    voxels.forceMossDetail(sc.moss ?? null);
    if (sc.eye) await settleEye(true);
    const rebuild: number[] = [];
    const update: number[] = [];
    const render: number[] = [];
    const gpu: number[] = [];
    const frameWork: number[] = [];
    const pending: WebGLQuery[] = [];
    const poll = () => {
      while (timer && pending.length) {
        const q = pending[0];
        if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
        const ns = gl.getQueryParameter(q, gl.QUERY_RESULT) as number;
        if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) gpu.push(ns / 1e6);
        gl.deleteQuery(q);
        pending.shift();
      }
    };
    let calls = 0;
    let triangles = 0;
    let inst = { instances: 0, meshes: 0 };
    let f = 0;
    let lastSnap = -Infinity;
    let lastBuild = -Infinity;
    let dirty = true;
    for (let frame = 0; frame < WARMUP_FRAMES + MEASURE_FRAMES; frame++) {
      await yieldTask();
      poll();
      const now = frame * FRAME_MS;
      const measuring = frame >= WARMUP_FRAMES;
      let built = 0;
      if (view.update()) dirty = true;
      applyDof();
      voxels.setDetail(view.cellPixels());
      if (now - lastSnap >= SNAPSHOT_INTERVAL) {
        const snap = frames[f++ % FRAMES];
        terrain.sync(snap, view.cutPlane());
        glass.setSnapshot(snap);
        webs.setSnapshot(snap);
        critters.setSnapshot(snap, now);
        lastSnap = now;
        dirty = true;
      }
      if (dirty && now - lastBuild > REBUILD_INTERVAL) {
        const t0 = performance.now();
        terrain.sync(frames[(f + FRAMES - 1) % FRAMES], view.cutPlane());
        voxels.rebuild(frames[(f + FRAMES - 1) % FRAMES], view.cutPlane());
        built = performance.now() - t0;
        if (measuring) rebuild.push(built);
        dirty = false;
        lastBuild = now;
      }
      const t1 = performance.now();
      voxels.update(now);
      critters.setView(view.camera, canvas.height);
      critters.update(now);
      glass.update(now);
      webs.update(now, glass.fog(), view.cellPixels());
      const t2 = performance.now();
      const q = measuring && timer ? gl.createQuery() : null;
      if (q && timer) gl.beginQuery(timer.TIME_ELAPSED_EXT, q);
      stage.render(view.camera);
      if (q && timer) {
        gl.endQuery(timer.TIME_ELAPSED_EXT);
        pending.push(q);
      }
      const t3 = performance.now();
      if (measuring) {
        update.push(t2 - t1);
        render.push(t3 - t2);
        frameWork.push(built + t3 - t1);
        calls = stage.renderer.info.render.calls;
        triangles = stage.renderer.info.render.triangles;
        inst = instanceCount();
      }
    }
    for (let k = 0; k < 200 && pending.length; k++) {
      await nextFrame();
      poll();
    }
    voxels.forceMossDetail(null);
    return {
      scenario: sc.name,
      realistic: PROFILES[sc.quality].realistic && terrain.ready(),
      canvas: `${canvas.width}×${canvas.height}`,
      drawCalls: calls,
      triangles,
      ...inst,
      rebuildMs: stats(rebuild),
      critterUpdateMs: stats(update),
      renderCpuMs: stats(render),
      gpuMs: stats(gpu),
      /** 한 프레임에 메인 스레드가 렌더에 쓴 시간: 재구성(있으면) + 생물 갱신 + 그리기 제출 */
      frameCpuMs: stats(frameWork),
    };
  }

  /** ?view: 측정하지 않고 같은 세계를 돌려 보며 눈으로 확인한다 (zoom, cut 파라미터) */
  if (params.has('view')) {
    // ?quality의 첫 품질, ?dl=0이면 한밤
    setLook(QUALITIES[0] ?? 'medium', Number(params.get('dl') ?? 1));
    const cam = view.camera as THREE.OrthographicCamera;
    cam.zoom = Number(params.get('zoom') ?? 1);
    cam.updateProjectionMatrix();
    view.setCut(params.has('cut'));
    const pond = params.get('cut') === 'pond' ? pondOnCut(frames[0]) : null;
    log(pond ? `구경 모드 · 웅덩이 단면 (${pond.axis} = 0, 물 칸 ${pond.count})` : flowers.length ? `구경 모드 · 꽃 ${flowers.length}송이` : '구경 모드');
    if (params.get('cut') === 'pond' && !pond) log('구경 모드 · 가운데 단면에 걸린 웅덩이가 없다 (?seed를 바꿔 본다)');
    if (pond) {
      // 그 축이 단면이 되도록 카메라를 그 축 쪽(25° 비껴)으로 돌리고, 웅덩이 단면 가운데로 다가간다
      view.setAzimuth(pond.axis === 'x' ? Math.PI / 2 - 0.45 : 0.45);
      view.follow(pond.at, !params.has('zoom'));
    } else if (shown) {
      const [fx, fy, fz] = shown.at;
      // zoom을 주면 따라가기 확대를 하지 않고 그 배율로 본다
      view.follow(new THREE.Vector3(fx - CENTER, fy, fz - CENTER), !params.has('zoom'));
    } else if (flowers.length) {
      const [fx, fy, fz] = flowers[Number(params.get('pick') ?? 0) % flowers.length];
      view.follow(new THREE.Vector3(fx - CENTER, fy, fz - CENTER), true);
    }
    let f = 0;
    let lastSnap = -Infinity;
    let current = frames[0];
    /** ?still=spider: 아직 거미줄로 확대하지 않았다 */
    let awaitWeb = STILL_SPIDERS;
    // 확대 지점 찾기 (main과 같다): 확대할 때 커서 아래 지점이 제자리에 있는지 눈으로 본다
    view.setAim((x, y) => aimPoint(current.cells, view.camera, canvas, x, y, view.cutPlane(), realNow ? terrain.ground : null));
    // 개발자 도구·자동 확인용: aim(x, y) 확대 지점, toScreen(p) 지금 화면 자리, cellPixels() 칸 크기, webs() 거미줄 가운데, snap() 지금 스냅샷
    Object.assign(window, {
      __bench: {
        aim: (x: number, y: number) => aimPoint(current.cells, view.camera, canvas, x, y, view.cutPlane(), realNow ? terrain.ground : null),
        toScreen: (p: { x: number; y: number; z: number }) => {
          const r = canvas.getBoundingClientRect();
          const v = new THREE.Vector3(p.x, p.y, p.z).project(view.camera);
          return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
        },
        cellPixels: () => view.cellPixels(),
        webs: () => webs.centers(),
        snap: () => current,
      },
    });
    if (params.has('eye')) view.setEyeLevel(true);
    const loop = (now: number) => {
      view.update();
      applyDof();
      voxels.setDetail(view.cellPixels());
      if (now - lastSnap >= SNAPSHOT_INTERVAL) {
        const snap = frames[f++ % FRAMES];
        current = snap;
        terrain.sync(snap, view.cutPlane());
        glass.setSnapshot(snap);
        // 스냅샷은 되풀이되지만 거미줄은 여러 날 남으므로, 바퀴마다 틱을 이어 붙여 넘긴다 (틱이 거꾸로 가면 거미줄을 다 걷는다)
        webs.setSnapshot({ ...snap, tick: snap.tick + Math.floor((f - 1) / FRAMES) * FRAMES * TICKS_PER_FRAME });
        critters.setSnapshot(snap, now);
        voxels.rebuild(snap, view.cutPlane());
        lastSnap = now;
      }
      voxels.update(now);
      critters.setView(view.camera, canvas.height);
      critters.update(now);
      glass.update(now);
      webs.update(now, glass.fog(), view.cellPixels());
      if (awaitWeb) {
        const c = webs.centers()[0];
        if (c) {
          awaitWeb = false;
          view.follow(c, !params.has('zoom'));
          log(`구경 모드 · 거미를 세워 둠 · 거미줄 (${c.x.toFixed(1)}, ${c.y.toFixed(1)}, ${c.z.toFixed(1)})로 확대`);
        }
      }
      stage.render(view.camera);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    return;
  }

  /** 눈높이로 들어가거나 나와서, 오가는 움직임이 끝날 때까지 그린다 (시간으로 움직인다) */
  async function settleEye(on: boolean): Promise<void> {
    view.setEyeLevel(on);
    for (let k = 0; k < 600; k++) {
      view.update();
      applyDof();
      stage.render(view.camera);
      await nextFrame();
      const focus = view.focus();
      if (on ? focus?.amount === 1 : focus === null) break;
    }
  }

  const results = [];
  for (const sc of scenarios) {
    log(`측정 중: ${sc.name}`);
    results.push(await run(sc));
    if (sc.eye) await settleEye(false);
  }
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const report = {
    seed: SEED,
    days: DAYS,
    population,
    cover,
    css: `${canvas.clientWidth}×${canvas.clientHeight} × devicePixelRatio ${devicePixelRatio}`,
    override: OVERRIDE,
    fog: FOG,
    terrain: terrain.stats(),
    gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'unknown',
    results,
  };
  log(JSON.stringify(report, null, 2));
  console.log('[bench]', JSON.stringify(report));
}
void main();
