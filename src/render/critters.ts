/**
 * 생물: 미니 복셀 모델 (SPEC 8절, 모양은 docs/prototypes/creature-models.html).
 * 스냅샷은 140ms마다 오므로 그 사이를 보간해 칸에서 칸으로 미끄러지듯 움직이게 하고,
 * 이동 방향으로 몸을 돌리며 걷는 동안 다리(쥐며느리·거미)와 눈자루(달팽이)를 움직인다.
 * 몸통과 따로 움직이는 부분은 각각 하나의 InstancedMesh다.
 * 단면은 재질의 clipping 대신 개체마다 처리한다: 잘린 쪽 생물은 숨기고,
 * 흙 속 지렁이는 단면 뒤 몇 칸까지 단면 앞으로 끌어내 개미 관찰통처럼 보이게 한다.
 * 모델은 CRITTER_SCALE로 줄여 그리고, 걷는 생물 발밑에는 반투명한 둥근 그림자를 깐다.
 * 따라가기(SPEC-v2 3절)를 위해 개체 id로 지금 위치와 이름표 정보를 찾고, 화면에서 누른 곳의 개체를 고를 수 있다.
 *
 * 실사풍(품질 보통·높음)은 critters-real.ts의 모델로 그린다. 움직임(길 따라가기·두리번거리기·벽 타기)은 같고, 더해서
 * - 비탈을 따라 몸을 앞뒤로 기울이고, 다리는 정점 셰이더가 걸음 위상으로 움직인다 (발끝이 땅을 딛는 물결 걸음)
 * - 쥐며느리는 거미가 THREAT.bug칸 안에 오면 몸을 공처럼 말고, 멀어지면 THREAT.hold초 뒤 다시 편다
 * - 달팽이는 거미나 바로 옆 생물이 있으면 눈자루를 움츠리고, 지나간 자리에 점액 자국을 남긴다
 * - 거미는 매달리면 머리를 위로 세워 줄을 타고, 멈춘 자리 가까이 거미줄이 있으면 그 가운데에 머리를 아래로 하고 앉는다
 * - 지렁이는 고리 마디가 경로를 따라 휘며 연동 운동을 한다. 단면 앞에서는 늘 보이고, 맨 윗 흙 칸에 오면
 *   밤이거나 결로 비가 내린 뒤 그 흙이 젖어 있을 때만 지표로 몸을 내민다 (화면 전용, 시뮬레이션과 상관없다)
 * - 화면에서 칸이 DETAIL_PX보다 작게 보이는 개체는 다리·세부 없는 단순한 몸으로 그린다
 */
import * as THREE from 'three';
import { walkable } from '../sim/critters/common';
import { TIME } from '../sim/params';
import { Cell, Kind, TOP, Variant, X, XZ, daylight, idx } from '../sim/world';
import { CRITTER_STRIDE, type Snapshot } from '../worker/protocol';
import { Instances } from './instances';
import type { QualityProfile } from './quality';
import {
  BUG_LEGS_A,
  BUG_LEGS_B,
  S,
  SNAIL_EYES,
  SNAIL_EYES_PIVOT,
  SPIDER_LEG_X,
  SPIDER_LEG_Y,
  WORM_HEAD,
  WORM_SEGMENT,
  bugBody,
  goldSnail,
  rainbowSnail,
  silverSpider,
  snailBody,
  spiderBody,
  spiderLeg,
  voxGeometry,
  whiteBug,
  wormSegmentColor,
} from './models';
import { WORM_GAP, WORM_RINGS } from './critter-models';
import { type Pose, RIG_STRIDE, SLIME_GAP, createRealCritters } from './critters-real';
import { createDeco } from './deco';
import { CENTER } from './scene';
import { hash } from './textures';
import type { LiftFn } from './terrain';
import { isBuriedLitter, MOSS_PLATE } from './voxels';
import type { WebSpot } from './webs';

/**
 * 모델 크기 배율. 쥐며느리 몸길이(더듬이 빼고 작은 칸 6개 = 1.5칸)가 칸의 약 90%가 되게 해
 * 기본 줌에서도 점이 아니라 형태로 보이게 한다. 다른 생물도 같은 배율이라 서로의 크기 비는 그대로다
 */
const CRITTER_SCALE = 0.6;
const K = CRITTER_SCALE;
/** 줄인 뒤 작은 칸 한 변 */
const SK = S * K;
/** 발밑 그림자 반지름 (칸): 줄인 몸 바닥을 조금 넘게 */
const SHADOW_R = { [Kind.BUG]: 0.5, [Kind.SNAIL]: 0.56, [Kind.SPIDER]: 0.68 } as Record<number, number>;
/** 실사풍 모델은 복셀 모델보다 몸이 가늘어 그림자도 작게 */
const SHADOW_R_REAL = { [Kind.BUG]: 0.3, [Kind.SNAIL]: 0.34, [Kind.SPIDER]: 0.42 } as Record<number, number>;
const SHADOW_OPACITY = 0.35;
/** 그림자를 바닥보다 이만큼 띄운다 (깊이 겹침 방지는 polygonOffset이 주로 맡는다) */
const SHADOW_LIFT = 0.01;

/** 지금 그리는 길 끝에서 이보다 멀리 옮겨 간 개체(갓 태어났거나 크게 떨어짐)는 따라가지 않고 바로 옮긴다 */
const TELEPORT = 2.5;
/** 남은 길이 이보다 길면(빨리 감기 등) 넘는 만큼 건너뛴다 (칸) */
const MAX_LAG = 3.5;
/**
 * 종별 움직임. 스냅샷마다 온 칸을 길(waypoint)로 쌓고, 그 칸들을 지나는 Catmull-Rom 곡선을 따라 움직인다.
 * - lag: 남은 길을 이 시간(초) 안에 따라잡으려는 빠르기. 클수록 느긋하게 미끄러진다 (달팽이)
 * - accel: 가감속 (칸/초²). 출발할 때 이만큼씩 빨라지고, 길 끝에서는 이 감속으로 멈출 수 있게 미리 늦춘다
 * - minSpeed: 움직이는 동안의 가장 느린 빠르기 (칸/초). 끝에서 한없이 느려지지 않게
 * - stride: 걸음 한 주기(다리 한 번 앞뒤, 눈자루 한 번 흔들기)에 가는 거리 (칸)
 * - look: 멈춰서 두리번거릴 때 몸을 돌리는 최대 각 (라디안)
 */
const GAIT: Record<number, { lag: number; accel: number; minSpeed: number; stride: number; look: number }> = {
  [Kind.BUG]: { lag: 0.22, accel: 16, minSpeed: 1.2, stride: 0.3, look: 0.6 },
  [Kind.SPIDER]: { lag: 0.16, accel: 26, minSpeed: 1.6, stride: 0.42, look: 0.4 },
  [Kind.SNAIL]: { lag: 0.7, accel: 3, minSpeed: 0.3, stride: 0.55, look: 0.3 },
  [Kind.WORM]: { lag: 0.5, accel: 4, minSpeed: 0.4, stride: 0.5, look: 0 },
};
/** 칸을 오르내리며 옆으로도 옮길 때(턱 오르기·내리기) 모서리를 뚫지 않게 곡선 위로 더 띄우는 높이 (높이 차 1칸 기준) */
const HOP = 0.55;
/** 턱 넘기로 보는 구간: 옆으로 한 칸 안팎(HOP_SIDE), 높이 차 반 칸~한 칸 반(HOP_RISE). 물 위·벽 타기 구간은 넘기지 않는다 */
const HOP_SIDE = [0.7, 1.5] as const;
const HOP_RISE = [0.5, 1.5] as const;
/**
 * 흙·돌 벽 타기 (쥐며느리·달팽이): 몸을 벽 쪽으로 CLIMB_REACH만큼 옮겨 배를 벽에 대고, 머리를 위로 세운다.
 * CLIMB_RATE: 초당 자세가 바뀌는 빠르기 (붙을 때·떨어질 때 부드럽게)
 */
const CLIMB_REACH = 0.44;
const CLIMB_RISE = 0.12;
const CLIMB_RATE = 7;
/** 두리번거리기: 멈춘 지 이만큼(초) 지나면, 초당 이 확률로 시작해 LOOK_TIME + 0~LOOK_SPREAD 초 동안 */
const LOOK_AFTER = 0.8;
const LOOK_RATE = 0.35;
const LOOK_TIME = 1.3;
const LOOK_SPREAD = 0.8;
/** 다리·몸 움직임 진폭 (줄이기 전 모델 단위): 쥐며느리 다리 앞뒤, 몸 들썩임, 거미 다리 각, 달팽이 눈자루 각 */
const BUG_LEG_SWING = 0.15;
const BUG_BOB = 0.035;
const SPIDER_LEG_SWING = 0.6;
const SNAIL_EYE_SWING = 0.45;
const SNAIL_EYE_IDLE = 0.1;
/** 거미줄: 매달린 거미 배 위(모델 단위 높이·뒤쪽 거리)에서 위쪽 고정점까지. 매달린 동안 살짝 흔들린다 (칸) */
const SILK_TOP = 4 * S;
const SILK_BACK = 1.5 * S;
const SILK_SWAY = 0.04;
/** 유리벽에 매달렸을 때 줄을 거는 높이 (거미 칸 위로, 칸) */
const SILK_GLASS = 2.5;
/** 단면 뒤 이 깊이(칸)까지의 지렁이를 단면에 보인다 */
const WORM_SECTION_DEPTH = 3;
/** 지렁이: 마디 수, 마디 간격(칸), 기억해 두는 지난 칸 수 */
const WORM_SEGMENTS = 12;
const WORM_SPACING = 0.13 * K;
const WORM_TRAIL = 6;
/** 몸을 돌리는 빠르기: 1ms마다 남은 각도의 이 비율 */
const TURN_RATE = 0.012;
/** 낙엽 한 장 위에 설 때 높이 */
const LEAF_TOP = 0.08;
/** 실사풍 세부: 화면에서 칸 한 변이 이 픽셀 이상이면 다리·더듬이·눈자루까지 그린다 */
const DETAIL_PX = 14;
/** 비탈 따라 몸 기울이기: 최대 각(라디안)과 초당 따라가는 빠르기 */
const PITCH_MAX = 0.6;
const PITCH_RATE = 8;
/**
 * 위협: 쥐며느리는 거미가 bug칸 안이면 말고, 달팽이는 거미가 snail칸 안이거나 바로 옆(3×3×3)에 다른 생물이 있으면 움츠린다.
 * 위협이 사라진 뒤 hold초 지나야 다시 편다. 말기·펴기 빠르기 (초당)
 */
const THREAT = { bug: 2, snail: 2, hold: 1.5, close: 5, open: 1.1 };
/** 거미가 앉는 거미줄을 찾는 반경(칸)과 앉고 떠나는 빠르기 (초당) */
const WEB_SIT = { radius: 1.6, rate: 2.5 };
/** 매달린 자세(머리 위)로 바뀌는 빠르기 (초당) */
const HANG_RATE = 6;
/** 지표 지렁이: 머리부터 드러나는 마디 수, 몸이 흙으로 들어가는 기울기(칸/마디), 좌우로 휘는 폭, 드러나고 숨는 빠르기 (초당) */
const WORM_SURFACE = { shown: 10, dive: 0.035, wiggle: 0.035, rate: 1.2 };
/**
 * 지렁이가 지표로 올라오는 때: 햇빛이 night 아래(밤)이거나, 결로 비가 내린 지 rainDays일 안이고 그 흙 칸 수분이 wet 이상.
 * 지표 흙 수분은 보통 0.43~0.48이고 비가 내린 직후 0.5를 넘는다 (시드 1, 5일 동안 잰 값)
 */
const WORM_RISE = { night: 0.15, rainDays: 0.25, wet: 0.5 };

/**
 * 맨 윗 흙 칸의 지렁이가 지금 지표로 올라오는지 (화면 전용). moist는 스냅샷 값(흙 수분 × 255),
 * lastRainTick은 마지막으로 결로 비가 내린 틱 (없으면 −∞)
 */
export function wormRises(tick: number, lastRainTick: number, moist: number): boolean {
  if (daylight(tick) < WORM_RISE.night) return true;
  return tick - lastRainTick <= WORM_RISE.rainDays * TIME.dayTicks && moist >= WORM_RISE.wet * 255;
}
/** 진행 방향(0 +x, 1 −x, 2 +z, 3 −z) → 모델(+z가 머리)의 y축 회전 */
const DIR_YAW = [Math.PI / 2, -Math.PI / 2, 0, Math.PI];
/** 거미 다리: 오른쪽(+x), 왼쪽 */
const SIDES = [1, -1] as const;

/** 길의 한 점: 시뮬레이션이 보낸 한 칸 */
interface Waypoint {
  /** 장면 좌표 (몸 바닥) */
  x: number;
  y: number;
  z: number;
  /** 격자 칸 */
  gx: number;
  gy: number;
  gz: number;
  /** 물 위에 놓였다: 높이는 화면의 수면(천천히 따라가는)을 따른다 */
  wet: boolean;
  /** 거미가 매달렸으면 거미줄 위쪽 고정점 높이, 아니면 NaN */
  anchor: number;
  /** 쥐며느리·달팽이가 흙·돌 벽을 타는 중이면 벽 쪽 방향(모델 y축 회전), 아니면 NaN */
  wall: number;
}

interface Track {
  id: number;
  kind: number;
  /** 지금 지나는 구간 a → queue[0]. prev는 a 앞의 점(곡선 모양), queue[1]은 그다음 점 */
  prev: Waypoint | null;
  a: Waypoint;
  queue: Waypoint[];
  /** 구간 안 위치 (0~1) */
  u: number;
  /** 빠르기 (칸/초) */
  v: number;
  /** 지금 그리는 위치 (몸 바닥) */
  pos: THREE.Vector3;
  /** 지금 보이는 방향과 향하려는 방향 */
  yaw: number;
  goal: number;
  /** 걸음 위상: 실제로 간 거리에 비례해 돈다 */
  gait: number;
  /** 개체마다 다른 위상 */
  phase: number;
  /** 멈춰 있던 시간, 다음 두리번거리기를 시작할 멈춘 시간, 두리번거리기 경과(음수면 안 함)·길이·방향, 지금까지 두리번거린 횟수 (난수 대신 해시에 쓴다) */
  idle: number;
  nextLook: number;
  look: number;
  lookDur: number;
  lookSide: number;
  looks: number;
  /** 지렁이: 지나온 자리 [x, y, z, …], 최근 것부터 */
  trail: number[];
  /** 이름표: 배부름(0~100 %)과 산 날 */
  fullness: number;
  days: number;
  /** 겉모습 변이 (Variant) */
  variant: number;
  /** 벽 타는 자세 정도 (0 서 있음, 1 벽에 붙어 섬)와 붙은 벽 쪽 방향 */
  climb: number;
  wallYaw: number;
  /** 지금 칸 (위협 판정) */
  gx: number;
  gy: number;
  gz: number;
  /** 실사풍: 비탈 기울기(라디안, 오르막이 +)와 목표 */
  pitch: number;
  pitchGoal: number;
  /** 위협을 느끼는지(스냅샷마다), 마지막으로 느낀 시각(초), 말린·움츠린 정도 0~1 */
  threat: boolean;
  threatAt: number;
  curl: number;
  /** 거미: 매달린 자세 정도, 거미줄에 앉은 정도와 그 거미줄 */
  hang: number;
  web: number;
  webAt: WebSpot | null;
  /** 달팽이: 마지막 점액 자리 */
  slimeAt: THREE.Vector3;
  /** 지렁이: 맨 윗 흙 칸인지, 그 지표 높이, 드러난 정도 0~1 */
  surf: boolean;
  surfY: number;
  emerge: number;
}

/** 이름표에 쓰는 개체 정보. 장식 개체면 deco에 그 종류(DecoKind)가 있고 나머지는 쓰지 않는다 */
export interface CritterInfo {
  kind: number;
  fullness: number;
  days: number;
  variant: number;
  deco?: number;
}

/** 화면에서 누른 곳과 개체 사이가 이 거리(CSS px) 안이면 그 개체를 고른다 */
const PICK_RADIUS = 44;

export interface CritterLayer {
  setSnapshot(snap: Snapshot, now: number): void;
  update(now: number): void;
  /** 개체 id의 지금 그리는 위치(장면 좌표, 몸 바닥)를 out에 넣는다. 그런 개체가 없으면 false */
  locate(id: number, out: THREE.Vector3): boolean;
  info(id: number): CritterInfo | null;
  /** 화면 좌표(client px)에서 가장 가까운, 지난 프레임에 보인 개체 id. 없으면 null */
  pick(camera: THREE.Camera, canvas: HTMLCanvasElement, clientX: number, clientY: number): number | null;
  /** 품질: 그림자 맵이 켜지면 발밑의 동그란 그림자를 끄고, 밤 발광을 켠다 */
  setQuality(q: QualityProfile): void;
  /** 밤인 정도 (0 낮, 1 한밤): 반딧불이 발광 */
  setNight(night: number): void;
  /** 실사풍 모델로 그릴지 (지형이 실사풍일 때만 켠다) */
  setRealistic(on: boolean): void;
  /** 매 프레임: 개체마다 화면 크기를 재서 세부(LOD)를 고를 카메라와 화면 높이(px) */
  setView(camera: THREE.Camera, heightPx: number): void;
  /** 거미가 앉을 거미줄을 찾는 함수 (webs.ts) */
  setWebs(find: (p: THREE.Vector3, max: number) => WebSpot | null): void;
}

/** 격자 열 (x, z)의 지금 그리는 수면 높이 (장면 y). 물이 없으면 NaN */
export type WaterLevel = (x: number, z: number) => number;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/**
 * v를 goal 쪽으로 k(0~1)만큼 옮긴다. 아주 가까워지면 goal로 맞춘다: 그대로 두면 0으로 줄어드는 값이
 * 비정규 수(1e-308 아래)가 되고, x86에서 비정규 수 연산은 수십 배 느려 700마리면 프레임마다 1ms 넘게 든다
 */
const approach = (v: number, goal: number, k: number) => (Math.abs(goal - v) < 1e-4 ? goal : v + (goal - v) * k);
const dist = (p: Waypoint, q: Waypoint) => Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z);

/**
 * 걷는 생물을 세울 높이. 시뮬레이션에서 생물은 이끼·낙엽·잎·씨앗 칸 안에도 설 수 있으므로
 * 화면에서는 그 칸에 그려진 것 위에 올린다: 낙엽 더미(상자)는 그 위로, 이끼 판·낙엽 한 장은 그 윗면에.
 * 실사풍에서는 그 열의 매끄러운 지표 높이 차(lift)만큼 옮긴다 (판·낙엽 모델도 같은 만큼 옮겨 그린다).
 */
function standY(cells: Uint8Array, x: number, y: number, z: number, lift: LiftFn): number {
  let yy = y;
  let i = idx(x, yy, z);
  while (yy < TOP && (cells[i] === Cell.SOIL || cells[i] === Cell.ROCK || cells[i] === Cell.CLAY || isBuriedLitter(cells, i))) {
    yy++;
    i += XZ;
  }
  const t = cells[i];
  return yy - 0.5 + (t === Cell.MOSS || t === Cell.CLOVER ? MOSS_PLATE : t === Cell.DEAD ? LEAF_TOP : 0) + lift(x, yy, z);
}

/** 옆 칸 (+x, −x, +z, −z) 인덱스 차 */
const SIDE_OFFSETS = [1, -1, X, -X];

const isGroundCell = (t: number) => t === Cell.SOIL || t === Cell.ROCK || t === Cell.CLAY;
/**
 * 흙·돌 벽을 타는 중인 쥐며느리·달팽이(발밑이 빈 칸이고 옆에 흙·돌·점토)의 벽 쪽 방향 (DIR_YAW). 진행 방향 쪽 벽을 먼저 본다.
 * 아니면 NaN
 */
function wallSide(cells: Uint8Array, x: number, y: number, z: number, dir: number): number {
  const i = idx(x, y, z);
  const below = cells[i - XZ];
  if (below !== Cell.AIR && below !== Cell.SEED) return NaN;
  if (isGroundCell(cells[i + SIDE_OFFSETS[dir]])) return DIR_YAW[dir];
  for (let k = 0; k < 4; k++) if (isGroundCell(cells[i + SIDE_OFFSETS[k]])) return DIR_YAW[k];
  return NaN;
}

/**
 * 매달린 거미(발밑이 빈 칸)의 거미줄 고정점 높이. 붙잡고 있는 옆의 벽·줄기(걸을 수 없는 칸)를 따라 올라가
 * 그 꼭대기에 줄을 건다 (여럿이면 가장 높은 것). 유리벽이면 SILK_GLASS만큼 위에. 거미 바로 위가 먼저 막히면 그 아랫면.
 * 매달리지 않았으면 NaN
 */
function silkAnchor(cells: Uint8Array, x: number, y: number, z: number): number {
  const i = idx(x, y, z);
  const below = cells[i - XZ];
  if (below !== Cell.AIR && below !== Cell.SEED) return NaN;
  let ceiling = y + 1;
  while (ceiling <= TOP && cells[i + (ceiling - y) * XZ] === Cell.AIR) ceiling++;
  let top = -1;
  for (const o of SIDE_OFFSETS) {
    const t = cells[i + o];
    if (walkable(t)) continue;
    // 유리벽은 어디든 붙일 수 있어 조금 위에 건다 (뚜껑까지 긴 줄이 늘어지지 않게)
    if (t === Cell.OUT) {
      top = Math.max(top, y + SILK_GLASS);
      continue;
    }
    let yy = y;
    while (yy < ceiling && !walkable(cells[i + o + (yy + 1 - y) * XZ])) yy++;
    top = Math.max(top, yy + 0.5);
  }
  return top < 0 ? NaN : Math.min(top, ceiling - 0.5);
}

/**
 * clipPlanes는 controls가 단면을 켜고 끌 때 채우고 비우는 배열 (비었으면 단면 없음).
 * lift는 실사풍에서 모델을 매끄러운 지표에 붙이는 높이 차 (terrain.ts, 복셀 화면에서는 0)
 */
export function createCritters(
  scene: THREE.Scene,
  clipPlanes: readonly THREE.Plane[],
  waterLevel: WaterLevel = () => NaN,
  lift: LiftFn = () => 0,
): CritterLayer {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const layer = (list: Parameters<typeof voxGeometry>[0], colored = false) =>
    new Instances(scene, voxGeometry(list).scale(K, K, K), mat, colored);
  // 그림자: 반지름 1인 바닥 원을 개체마다 SHADOW_R배로 키워 놓는다. 생물보다 먼저(불투명 다음, 물보다 앞) 그린다
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    transparent: true,
    opacity: SHADOW_OPACITY,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -4,
  });
  const shadow = new Instances(scene, new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2), shadowMat, false);
  const snailEyesPivot = SNAIL_EYES_PIVOT.clone().multiplyScalar(K);
  const bug = layer(bugBody());
  const bugWhite = layer(whiteBug(bugBody()));
  const bugLegsA = layer(BUG_LEGS_A);
  const bugLegsB = layer(BUG_LEGS_B);
  const snail = layer(snailBody());
  const snailGold = layer(goldSnail(snailBody()));
  const snailRainbow = layer(rainbowSnail(snailBody()));
  const snailEyes = layer(SNAIL_EYES);
  const spider = layer(spiderBody());
  const legFwd = layer(spiderLeg(1));
  const legBack = layer(spiderLeg(-1));
  const spiderSilver = layer(silverSpider(spiderBody()));
  const legFwdSilver = layer(silverSpider(spiderLeg(1)));
  const legBackSilver = layer(silverSpider(spiderLeg(-1)));
  const wormHead = layer(WORM_HEAD);
  const wormBody = layer(WORM_SEGMENT, true);
  const all = [
    shadow,
    bug,
    bugWhite,
    bugLegsA,
    bugLegsB,
    snail,
    snailGold,
    snailRainbow,
    snailEyes,
    spider,
    legFwd,
    legBack,
    spiderSilver,
    legFwdSilver,
    legBackSilver,
    wormHead,
    wormBody,
  ];
  // 그림자 맵 (품질 높음): 몸은 드리우고 받는다. 그때는 동그란 그림자를 끈다 (setQuality)
  for (const l of all) if (l !== shadow) l.shadow(true, true);
  // 거미줄: 매달린 거미마다 선 하나. 1px 선이라 굵기는 없고 반투명하게 둔다
  const silkMat = new THREE.LineBasicMaterial({ color: 0xf4f1e6, transparent: true, opacity: 0.6, depthWrite: false });
  const silkGeo = new THREE.BufferGeometry();
  let silkPos = new Float32Array(0);
  const silk = new THREE.LineSegments(silkGeo, silkMat);
  silk.frustumCulled = false;
  scene.add(silk);
  let silkN = 0;
  const pushSilk = (x: number, y0: number, z: number, y1: number) => {
    if ((silkN + 1) * 6 > silkPos.length) {
      const old = silkPos;
      silkPos = new Float32Array(Math.max(96, old.length * 2));
      silkPos.set(old);
      silkGeo.dispose();
      silkGeo.setAttribute('position', new THREE.BufferAttribute(silkPos, 3).setUsage(THREE.DynamicDrawUsage));
    }
    silkPos.set([x, y0, z, x, y1, z], silkN * 6);
    silkN++;
  };
  const deco = createDeco(scene, clipPlanes, lift);
  const real = createRealCritters(scene);
  real.shadow(true);
  real.setVisible(false);
  const voxLayers = all.filter((l) => l !== shadow);
  let realistic = false;
  let viewCam: THREE.Camera | null = null;
  let viewH = 1;
  /** 이번 프레임의 화면 크기 계수: 원근이면 거리 1에서 칸 한 변의 px, 직교면 어디서나 칸 한 변의 px */
  let pxPerspective = 0;
  let pxOrtho = 0;
  let findWeb: (p: THREE.Vector3, max: number) => WebSpot | null = () => null;
  /** 개체 자리에서 칸 한 변이 화면에 몇 px로 보이는지 */
  function cellPx(p: THREE.Vector3): number {
    if (pxPerspective && viewCam) return pxPerspective / Math.max(0.1, viewCam.position.distanceTo(p));
    return pxOrtho;
  }
  const wormColors = Array.from({ length: WORM_SEGMENTS }, (_, k) => new THREE.Color(wormSegmentColor(k)));

  let tracks = new Map<number, Track>();
  /** 마지막으로 결로 비가 내린 틱 (지렁이가 지표로 올라오는 때) */
  let lastRainTick = -Infinity;
  let order: Track[] = [];
  /** 지난 프레임에 그린 개체와 그 위치 (단면에 가려진 개체는 없다). 고르기에 쓴다 */
  const shown = new Map<number, THREE.Vector3>();
  const pool: THREE.Vector3[] = [];
  let poolUsed = 0;
  const markShown = (id: number, p: THREE.Vector3) => {
    const v = pool[poolUsed] ?? (pool[poolUsed] = new THREE.Vector3());
    poolUsed++;
    shown.set(id, v.copy(p));
  };
  const projected = new THREE.Vector3();
  let lastUpdate = 0;
  const m1 = new THREE.Matrix4();
  const m2 = new THREE.Matrix4();
  const pos = new THREE.Vector3();

  /** 길 한 점의 높이: 물 위면 화면의 수면을 따른다 (수면이 천천히 오르내리므로 물가에서 잠깐 떠오르는 일이 작게 보인다) */
  function pointY(p: Waypoint): number {
    if (!p.wet) return p.y;
    const h = waterLevel(p.gx, p.gz);
    return Number.isFinite(h) && Math.abs(h - p.y) < 1.2 ? h : p.y;
  }

  /** 남은 길이 (칸): 지금 구간의 남은 부분 + 그 뒤 구간들 */
  function remaining(t: Track): number {
    if (!t.queue.length) return 0;
    let r = (1 - t.u) * dist(t.a, t.queue[0]);
    for (let k = 1; k < t.queue.length; k++) r += dist(t.queue[k - 1], t.queue[k]);
    return r;
  }

  /** 길을 따라 d칸 나아간다. 구간을 다 지나면 다음 구간으로 (지렁이는 지난 자리를 기억한다) */
  function advance(t: Track, d: number): void {
    while (d > 0 && t.queue.length) {
      const b = t.queue[0];
      const len = Math.max(1e-6, dist(t.a, b));
      const left = (1 - t.u) * len;
      if (d < left) {
        t.u += d / len;
        return;
      }
      d -= left;
      t.prev = t.a;
      t.a = b;
      t.queue.shift();
      t.u = 0;
      if (t.kind === Kind.WORM) {
        t.trail.unshift(b.x, b.y, b.z);
        t.trail.length = Math.min(t.trail.length, WORM_TRAIL * 3);
      }
    }
    if (!t.queue.length) t.u = 0;
  }

  /**
   * 지금 구간 위의 자리와 수평 진행 방향. prev·a·b·c를 지나는 Catmull-Rom 곡선이라 모퉁이가 둥글다.
   * 턱을 오르내리며 옆으로도 가는 구간은 곡선 위로 조금 띄워 모서리를 뚫지 않게 한다.
   */
  const tangent = { x: 0, y: 0, z: 0 };
  function placeOnPath(t: Track, out: THREE.Vector3): void {
    const p1 = t.a;
    const p2 = t.queue[0];
    if (!p2) {
      out.set(p1.x, pointY(p1), p1.z);
      tangent.x = tangent.y = tangent.z = 0;
      return;
    }
    const p0 = t.prev ?? p1;
    const p3 = t.queue[1] ?? p2;
    const u = t.u;
    const u2 = u * u;
    const u3 = u2 * u;
    const cr = (a: number, b: number, c: number, d: number) =>
      0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u2 + (3 * b - a - 3 * c + d) * u3);
    const dcr = (a: number, b: number, c: number, d: number) =>
      0.5 * (c - a + 2 * (2 * a - 5 * b + 4 * c - d) * u + 3 * (3 * b - a - 3 * c + d) * u2);
    const y0 = pointY(p0);
    const y1 = pointY(p1);
    const y2 = pointY(p2);
    const y3 = pointY(p3);
    out.set(cr(p0.x, p1.x, p2.x, p3.x), cr(y0, y1, y2, y3), cr(p0.z, p1.z, p2.z, p3.z));
    // 턱 넘기: 옆으로 한 칸 가며 한 칸쯤 오르내리는 구간만. 물 위에서 밀려 오르내리거나 벽을 타는 구간은 곡선 그대로
    const dy = Math.abs(y2 - y1);
    const side = Math.abs(p2.x - p1.x) + Math.abs(p2.z - p1.z);
    const ledge = side >= HOP_SIDE[0] && side <= HOP_SIDE[1] && dy >= HOP_RISE[0] && dy <= HOP_RISE[1];
    if (ledge && !p1.wet && !p2.wet && Number.isNaN(p1.wall) && Number.isNaN(p2.wall)) out.y += HOP * Math.min(1, dy) * 4 * u * (1 - u);
    tangent.x = dcr(p0.x, p1.x, p2.x, p3.x);
    tangent.y = dcr(y0, y1, y2, y3);
    tangent.z = dcr(p0.z, p1.z, p2.z, p3.z);
  }

  /** 개체마다·횟수마다 다른 0~1 값 (화면 전용이라 시뮬레이션 난수를 쓰지 않는다) */
  const rand = (t: Track, salt: number) => hash(t.id * 0.731, t.looks + salt * 0.37, 2.9);

  /** 한 프레임 움직임: 빠르기를 정하고 길을 따라 나아간 뒤, 걸음 위상·방향·두리번거리기를 고친다 */
  function move(t: Track, dt: number, turn: number): void {
    const g = GAIT[t.kind];
    let rem = remaining(t);
    if (rem > MAX_LAG) {
      advance(t, rem - MAX_LAG);
      rem = MAX_LAG;
    }
    // 남은 길을 lag 안에 따라잡을 빠르기, 길 끝에서 accel로 멈출 수 있는 빠르기 중 작은 쪽으로 가감속한다
    const accel = g.accel * Math.max(1, rem);
    const want = rem > 1e-3 ? Math.min(Math.max(g.minSpeed, rem / g.lag), Math.sqrt(2 * accel * rem)) : 0;
    t.v = want > t.v ? Math.min(want, t.v + accel * dt) : Math.max(want, t.v - 2 * accel * dt);
    const step = Math.min(rem, t.v * dt);
    if (rem <= 1e-3) {
      advance(t, rem);
      t.v = 0;
    } else advance(t, step);
    t.gait += (step / g.stride) * Math.PI * 2;
    placeOnPath(t, t.pos);
    if (Math.abs(tangent.x) + Math.abs(tangent.z) > 1e-3) {
      t.goal = Math.atan2(tangent.x, tangent.z);
      // 비탈: 옆으로 가는 만큼 오르내린 기울기. 칸을 수직으로 오르내리는 구간(벽·줄)은 기울이지 않는다
      const h = Math.hypot(tangent.x, tangent.z);
      t.pitchGoal = h > 0.3 ? Math.max(-PITCH_MAX, Math.min(PITCH_MAX, Math.atan2(tangent.y, h))) : 0;
    } else if (!t.queue.length) t.pitchGoal = 0;
    t.pitch = approach(t.pitch, t.pitchGoal, Math.min(1, dt * PITCH_RATE));
    if (t.yaw !== t.goal) t.yaw = Math.abs(t.goal - t.yaw) < 1e-3 ? t.goal : t.yaw + wrap(t.goal - t.yaw) * turn;
    // 두리번거리기: 멈춘 지 LOOK_AFTER초 넘으면 띄엄띄엄(평균 1/LOOK_RATE초 간격) 한쪽, 반대쪽으로 몸을 돌렸다 돌아온다
    if (t.v > 0.05 || !g.look) {
      if (t.idle > 0) {
        t.idle = 0;
        t.look = -1;
        t.nextLook = LOOK_AFTER + (rand(t, 1) * 2) / LOOK_RATE;
      }
      return;
    }
    t.idle += dt;
    if (t.look >= 0) {
      t.look += dt;
      if (t.look >= t.lookDur) {
        t.look = -1;
        t.nextLook = t.idle + LOOK_AFTER + (rand(t, 1) * 2) / LOOK_RATE;
      }
    } else if (t.idle >= t.nextLook) {
      t.look = 0;
      t.lookDur = LOOK_TIME + rand(t, 2) * LOOK_SPREAD;
      t.lookSide = rand(t, 3) < 0.5 ? -1 : 1;
      t.looks++;
    }
  }

  /** 두리번거리며 더 돌린 각 */
  function lookYaw(t: Track): number {
    if (t.look < 0) return 0;
    const f = t.look / t.lookDur;
    return GAIT[t.kind].look * t.lookSide * Math.sin(f * Math.PI * 2) * Math.sin(f * Math.PI);
  }

  /** 몸 기준 (회전축 위치 pivot, 그 축 둘레 회전 rot) 부분의 행렬: 몸 위치 · 몸 회전 · 축 이동 · 부분 회전 */
  function part(yaw: number, pivot: THREE.Vector3, rot: THREE.Matrix4): THREE.Matrix4 {
    m1.makeRotationY(yaw).setPosition(pos);
    rot.setPosition(pivot);
    return m1.multiply(rot);
  }
  const legPivot = new THREE.Vector3();

  /** 벽 타는 자세의 몸 행렬: 벽 쪽으로 옮기고, 벽을 보는 방향으로 돌린 뒤 머리를 위로 세운다 (배가 벽에 닿는다) */
  const climbBase = new THREE.Matrix4();
  const climbPart = new THREE.Matrix4();
  function climbMatrix(t: Track, yaw: number): THREE.Matrix4 {
    const k = t.climb;
    climbBase.makeRotationY(yaw).multiply(m2.makeRotationX((-Math.PI / 2) * k));
    climbBase.setPosition(pos.x + Math.sin(t.wallYaw) * CLIMB_REACH * k, pos.y + CLIMB_RISE * k, pos.z + Math.cos(t.wallYaw) * CLIMB_REACH * k);
    return climbBase;
  }
  /** 몸 행렬 위에 몸 기준 (x, y, z)만큼 옮긴 행렬 */
  const offsetOn = (base: THREE.Matrix4, x: number, y: number, z: number) => climbPart.copy(base).multiply(m2.makeTranslation(x, y, z));

  /** 벽을 타는 쥐며느리·달팽이: 서 있을 때와 같은 모델·걸음을 세운 몸 행렬 위에 그린다 */
  function drawClimbing(t: Track, yaw: number, walk: number, time: number): void {
    const base = climbMatrix(t, yaw);
    if (t.kind === Kind.BUG) {
      const bob = Math.abs(Math.sin(t.gait)) * BUG_BOB * K * walk;
      const w = Math.sin(t.gait) * BUG_LEG_SWING * K * walk;
      (t.variant === Variant.WHITE ? bugWhite : bug).pushMatrix(offsetOn(base, 0, bob, 0));
      bugLegsA.pushMatrix(offsetOn(base, 0, bob, w));
      bugLegsB.pushMatrix(offsetOn(base, 0, bob, -w));
      return;
    }
    (t.variant === Variant.GOLD ? snailGold : t.variant === Variant.RAINBOW ? snailRainbow : snail).pushMatrix(base);
    const swing = Math.sin(t.gait) * SNAIL_EYE_SWING * walk + Math.sin(time * 1.7 + t.phase) * SNAIL_EYE_IDLE * (1 - walk);
    const rot = m1.makeRotationX(swing).setPosition(snailEyesPivot);
    snailEyes.pushMatrix(climbPart.copy(base).multiply(rot));
  }

  /** 지렁이 마디 위치 (단면 위로 옮긴 것) */
  const segs = Array.from({ length: Math.max(WORM_SEGMENTS, WORM_RINGS) }, () => new THREE.Vector3());
  const path: THREE.Vector3[] = Array.from({ length: WORM_TRAIL + 1 }, () => new THREE.Vector3());
  const along = new THREE.Vector3();

  /**
   * 단면 앞의 지렁이. 머리와 지나온 자리를 먼저 단면 위로 옮긴 뒤 그 경로를 따라 마디를 놓는다.
   * 그냥 마디마다 단면으로 밀면 단면에 수직으로 움직이는 지렁이는 한 점으로 겹친다.
   * 경로가 모자라면 단면을 따라 곧게 잇는다. 마디 rings개를 gap 간격으로 segs에 놓는다. 단면에서 너무 멀면 false
   */
  function layoutWorm(t: Track, cut: THREE.Plane, rings: number, gap: number): boolean {
    const dHead = cut.distanceToPoint(pos);
    if (dHead < 0 || dHead >= WORM_SECTION_DEPTH) return false;
    const n = cut.normal;
    // 단면(d = 0) 바로 앞으로
    const flat = (v: THREE.Vector3) => v.addScaledVector(n, -cut.distanceToPoint(v) - SK / 2 - 0.02);
    let count = 0;
    flat(path[count++].copy(pos));
    for (let p = 0; p < t.trail.length && count < path.length; p += 3) {
      flat(path[count].set(t.trail[p], t.trail[p + 1], t.trail[p + 2]));
      if (path[count].distanceToSquared(path[count - 1]) > 1e-6) count++;
    }
    // 남은 몸은 단면 위 수평 방향으로: 몸 방향을 단면에 비춘 쪽, 수직이면 개체마다 정한 쪽
    along.set(Math.sin(t.yaw), 0, Math.cos(t.yaw));
    along.addScaledVector(n, -n.dot(along));
    if (along.lengthSq() < 0.09) along.set(-n.z, 0, n.x).multiplyScalar(t.phase > Math.PI ? 1 : -1);
    along.normalize();
    let p = 0;
    for (let k = 0; k < rings; k++) {
      // 앞 마디에서 gap만큼 경로를 따라 뒤로
      let need = k === 0 ? 0 : gap;
      const out = segs[k];
      if (k === 0) out.copy(path[0]);
      else out.copy(segs[k - 1]);
      while (need > 0) {
        if (p + 1 < count) {
          const seg = path[p + 1];
          const rest = out.distanceTo(seg);
          if (rest <= need) {
            out.copy(seg);
            need -= rest;
            p++;
            continue;
          }
          out.lerp(seg, need / rest);
          need = 0;
        } else {
          out.addScaledVector(along, -need);
          need = 0;
        }
      }
    }
    return true;
  }

  /** 복셀 지렁이: 마디마다 몸 방향으로 돌린 작은 칸, 꿈틀거리며 세로로 늘었다 줄었다 */
  function drawWormVox(time: number): void {
    for (let k = 0; k < WORM_SEGMENTS; k++) {
      // 진행 방향: 앞 마디 쪽 (머리는 다음 마디에서 머리 쪽). 위아래로만 움직이면 단면을 따른 방향
      const a = k === 0 ? segs[0] : segs[k - 1];
      const b = k === 0 ? segs[1] : segs[k];
      const dx = a.x - b.x;
      const dz = a.z - b.z;
      const yaw = Math.abs(dx) + Math.abs(dz) > 1e-4 ? Math.atan2(dx, dz) : Math.atan2(along.x, along.z);
      m1.makeRotationY(yaw);
      // 꿈틀거림: 마디마다 위상이 밀린 세로 늘임
      const sy = 1 + 0.15 * Math.sin(time * 6 - k * 0.8);
      m1.elements[4] *= sy;
      m1.elements[5] *= sy;
      m1.elements[6] *= sy;
      m1.setPosition(segs[k]);
      if (k === 0) wormHead.pushMatrix(m1);
      else {
        wormBody.pushMatrix(m1);
        const c = wormColors[k];
        wormBody.color(c.r, c.g, c.b);
      }
    }
  }

  const ax = new THREE.Vector3();
  const ay = new THREE.Vector3();
  const az = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0);
  /**
   * 실사풍 지렁이: segs의 마디마다 앞 마디 쪽을 보는 고리. 연동 운동은 마디마다 위상이 밀린 굵기 물결이라
   * 굵어진 마디는 짧아진다. 머리·꼬리는 가늘고 환대는 굵다
   */
  function drawWormReal(time: number, near: boolean): void {
    const n = WORM_RINGS;
    for (let k = 0; k < n; k++) {
      az.subVectors(k === 0 ? segs[0] : segs[k - 1], k === 0 ? segs[1] : segs[k]);
      if (az.lengthSq() < 1e-8) az.copy(along);
      az.normalize();
      ax.crossVectors(Math.abs(az.y) > 0.95 ? along : UP, az).normalize();
      ay.crossVectors(az, ax);
      const wave = Math.sin(time * 5 - k * 0.6);
      const taper = k === 0 ? 0.72 : k === 1 ? 0.9 : k >= n - 5 ? 1 - (k - (n - 6)) * 0.1 : 1;
      const band = k >= 4 && k <= 6 ? 1.14 : 1;
      const r = taper * band * (1 + 0.14 * wave);
      const l = 1 - 0.1 * wave;
      m1.makeBasis(ax.multiplyScalar(r), ay.multiplyScalar(r), az.multiplyScalar(l)).setPosition(segs[k]);
      real.worm(m1, k, near);
    }
  }

  /** 지표로 몸을 내민 지렁이: 머리부터 몇 마디가 땅 위에서 좌우로 휘고, 그 뒤는 비스듬히 흙으로 들어간다 */
  function layoutSurfaceWorm(t: Track, time: number): void {
    const s = Math.sin(t.yaw);
    const c = Math.cos(t.yaw);
    along.set(s, 0, c);
    const shown = t.emerge * WORM_SURFACE.shown;
    const base = t.surfY + 0.035 - (1 - t.emerge) * 0.12;
    for (let k = 0; k < WORM_RINGS; k++) {
      const d = k * WORM_GAP;
      const side = WORM_SURFACE.wiggle * Math.sin(time * 2.4 + t.phase - k * 0.45) * Math.min(1, k / 3);
      segs[k].set(pos.x - s * d + c * side, base + (k < 2 ? 0.012 : 0) - Math.max(0, k - shown) * WORM_SURFACE.dive, pos.z - c * d - s * side);
    }
  }

  const realM = new THREE.Matrix4();
  const qa = new THREE.Quaternion();
  const qb = new THREE.Quaternion();
  const scl = new THREE.Vector3(1, 1, 1);
  const at = new THREE.Vector3();
  const wx = new THREE.Vector3();
  const wy = new THREE.Vector3();
  const wz = new THREE.Vector3();
  const euler = new THREE.Euler();
  /**
   * 실사풍 몸 자세: 비탈 기울기, 벽 타기(머리 위로 세우고 벽 쪽으로 옮김), 매달리기(머리 위)를 섞는다.
   * 거미줄에 앉은 정도만큼 그 거미줄 가운데에서 면에 붙어 머리를 아래로 한 자세로 옮긴다
   */
  const pose: Pose = { m: null, x: 0, y: 0, z: 0, sy: 0, cy: 1, sa: 0, ca: 1 };
  function realPose(t: Track, yaw: number): Pose {
    const up = Math.max(t.climb, t.hang);
    const a = -(Math.PI / 2) * up - t.pitch * (1 - up);
    const reach = CLIMB_REACH * t.climb;
    pose.x = reach ? pos.x + Math.sin(t.wallYaw) * reach : pos.x;
    pose.y = pos.y + CLIMB_RISE * t.climb;
    pose.z = reach ? pos.z + Math.cos(t.wallYaw) * reach : pos.z;
    if (t.web === 0 || !t.webAt) {
      // 흔한 경우(거미줄 밖)는 Ry(yaw)·Rx(a)를 인스턴스 버퍼에 바로 쓴다 (700마리라 행렬 객체를 거치지 않는다)
      pose.m = null;
      pose.sy = Math.sin(yaw);
      pose.cy = Math.cos(yaw);
      pose.sa = Math.sin(a);
      pose.ca = Math.cos(a);
      return pose;
    }
    at.set(pose.x, pose.y, pose.z);
    euler.set(a, yaw, 0, 'YXZ');
    qa.setFromEuler(euler);
    const w = t.webAt;
    // 머리(+z)는 아래, 등(+y)은 면의 법선, 옆(+x)은 그 둘에 수직
    wz.copy(w.v).negate();
    wy.crossVectors(w.u, w.v).normalize();
    wx.crossVectors(wy, wz);
    qb.setFromRotationMatrix(m2.makeBasis(wx, wy, wz));
    qa.slerp(qb, t.web);
    at.lerp(w.c, t.web);
    pose.m = realM.compose(at, qa, scl);
    return pose;
  }

  /** 칸 → 그 칸의 생물 수 (지렁이 빼고). 위협 판정에 쓴다 */
  const occupied = new Map<number, number>();
  /**
   * 스냅샷의 칸 자리로 위협을 정한다. 쥐며느리: 거미가 THREAT.bug칸 안. 달팽이: 거미가 THREAT.snail칸 안이거나
   * 바로 옆(3×3×3, 자기 칸은 다른 개체가 있을 때만)에 다른 생물이 있다
   */
  function markThreats(): void {
    occupied.clear();
    const spiders: Track[] = [];
    for (const t of order) {
      if (t.kind === Kind.WORM) continue;
      if (t.kind === Kind.SPIDER) spiders.push(t);
      const k = idx(t.gx, t.gy, t.gz);
      occupied.set(k, (occupied.get(k) ?? 0) + 1);
    }
    const near = (t: Track, r: number) => spiders.some((o) => o !== t && (o.gx - t.gx) ** 2 + (o.gy - t.gy) ** 2 + (o.gz - t.gz) ** 2 <= r * r);
    for (const t of order) {
      if (t.kind === Kind.BUG) t.threat = near(t, THREAT.bug);
      else if (t.kind === Kind.SNAIL) {
        let crowd = near(t, THREAT.snail);
        for (let dy = -1; dy <= 1 && !crowd; dy++)
          for (let dz = -1; dz <= 1 && !crowd; dz++)
            for (let dx = -1; dx <= 1 && !crowd; dx++) {
              const n = occupied.get(idx(t.gx + dx, t.gy + dy, t.gz + dz)) ?? 0;
              crowd = dx === 0 && dy === 0 && dz === 0 ? n > 1 : n > 0;
            }
        t.threat = crowd;
      }
    }
  }

  /** 실사풍 자세 상태(말기·움츠리기, 매달리기, 거미줄에 앉기)를 한 프레임 진행한다 */
  function poseStep(t: Track, dt: number, time: number, hanging: boolean): void {
    if (t.threat) t.threatAt = time;
    const want = time - t.threatAt < THREAT.hold ? 1 : 0;
    t.curl = approach(t.curl, want, Math.min(1, dt * (want > t.curl ? THREAT.close : THREAT.open)));
    if (t.kind !== Kind.SPIDER) return;
    t.hang = approach(t.hang, hanging ? 1 : 0, Math.min(1, dt * HANG_RATE));
    // 거미줄: 땅에서 멈췄을 때 가까운 거미줄이 있으면 그 가운데로 가서 앉는다. 그 둘레(WEB_SIT.radius) 안에서
    // 칸을 옮기는 동안은 그대로 앉아 있고, 멀리 가거나 매달리면 내려온다
    const keep = t.webAt && t.webAt.c.distanceToSquared(t.pos) < WEB_SIT.radius * WEB_SIT.radius ? t.webAt : null;
    const spot = hanging ? null : (keep ?? (t.v < 0.05 ? findWeb(t.pos, WEB_SIT.radius) : null));
    if (spot) t.webAt = spot;
    t.web = approach(t.web, spot ? 1 : 0, Math.min(1, dt * WEB_SIT.rate));
    if (t.web === 0) t.webAt = null;
  }

  const silkFrom = new THREE.Vector3();
  /** 실사풍 한 개체. 거미줄(매달린 거미)도 여기서 */
  function drawReal(t: Track, yaw: number, walk: number, time: number, hanging: boolean, anchor: number): void {
    const near = cellPx(pos) >= DETAIL_PX;
    const m = realPose(t, yaw);
    if (t.kind === Kind.BUG) {
      const g = GAIT[t.kind];
      real.bug(m, t.variant === Variant.WHITE, near, (t.gait * g.stride) / RIG_STRIDE.bug, walk * (1 - t.curl), t.curl, t.phase);
    } else if (t.kind === Kind.SNAIL) {
      const idle = SNAIL_EYE_IDLE * (t.look >= 0 ? 2.5 : 1);
      const swing = Math.sin(t.gait) * SNAIL_EYE_SWING * 0.5 * walk + Math.sin(time * 1.7 + t.phase) * idle * (1 - walk);
      real.snail(m, t.variant === Variant.GOLD ? 1 : t.variant === Variant.RAINBOW ? 2 : 0, near, swing, t.curl);
      // 점액: 땅을 기어간 자리에만 (벽에 붙은 동안은 남기지 않는다)
      if (t.climb < 0.3 && t.slimeAt.distanceToSquared(pos) >= SLIME_GAP * SLIME_GAP) {
        real.slime(pos.x, pos.y, pos.z, yaw, time);
        t.slimeAt.copy(pos);
      }
    } else {
      const g = GAIT[t.kind];
      real.spider(m, t.variant === Variant.SILVER, near, (t.gait * g.stride) / RIG_STRIDE.spider, walk, t.phase);
      if (hanging) {
        // 줄은 머리 앞 끝에서 위로 (머리를 위로 세우고 줄을 탄다)
        // 머리 앞 끝 (0, 0.16, 0.3)을 몸 자세로 옮긴 자리
        if (m.m) silkFrom.set(0, 0.16, 0.3).applyMatrix4(m.m);
        else silkFrom.set(m.x + m.sy * (0.16 * m.sa + 0.3 * m.ca), m.y + 0.16 * m.ca - 0.3 * m.sa, m.z + m.cy * (0.16 * m.sa + 0.3 * m.ca));
        if (anchor > silkFrom.y) pushSilk(silkFrom.x, silkFrom.y, silkFrom.z, anchor);
      }
    }
  }

  return {
    setQuality(q) {
      shadow.visible = !q.shadows;
      deco.setQuality(q);
    },
    setNight(night) {
      deco.setNight(night);
    },
    setRealistic(on) {
      realistic = on;
      real.setVisible(on);
      for (const l of voxLayers) l.visible = !on;
      deco.setRealistic(on);
    },
    setView(camera, heightPx) {
      viewCam = camera;
      viewH = heightPx;
      pxPerspective = camera instanceof THREE.PerspectiveCamera ? viewH / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) : 0;
      pxOrtho = camera instanceof THREE.OrthographicCamera ? (viewH * camera.zoom) / (camera.top - camera.bottom) : 0;
    },
    setWebs(find) {
      findWeb = find;
    },
    setSnapshot(snap) {
      const next = new Map<number, Track>();
      order = [];
      const C = snap.critters;
      const T = snap.cells;
      // 지렁이가 지표로 올라올 때인지: 밤, 또는 결로 비가 내린 지 얼마 안 됐다 (시간이 거꾸로 가면 비 기억을 지운다)
      if (snap.tick < lastRainTick) lastRainTick = -Infinity;
      if (snap.rain.length) lastRainTick = snap.tick;
      for (let o = 0; o < C.length; o += CRITTER_STRIDE) {
        const id = C[o];
        const kind = C[o + 4];
        const gx = C[o + 1];
        const gy = C[o + 2];
        const gz = C[o + 3];
        const worm = kind === Kind.WORM;
        // 지렁이는 흙 속 칸 가운데쯤, 걷는 생물은 그 칸에 그려진 것 위에
        const p: Waypoint = {
          x: gx - CENTER,
          y: worm ? gy - SK / 2 : standY(T, gx, gy, gz, lift),
          z: gz - CENTER,
          gx,
          gy,
          gz,
          wet: !worm && T[idx(gx, gy - 1, gz)] === Cell.WATER,
          anchor: kind === Kind.SPIDER ? silkAnchor(T, gx, gy, gz) : NaN,
          wall: kind === Kind.BUG || kind === Kind.SNAIL ? wallSide(T, gx, gy, gz, C[o + 5]) : NaN,
        };
        // 벽을 타는 동안은 칸 바닥 조금 위에 (서 있을 자리를 찾아 흙 위로 올리지 않는다)
        if (!Number.isNaN(p.wall)) p.y = gy - 0.5 + lift(gx, gy, gz);
        let t = tracks.get(id);
        const end = t ? (t.queue.at(-1) ?? t.a) : null;
        if (t && end && Math.abs(end.x - p.x) + Math.abs(end.y - p.y) + Math.abs(end.z - p.z) <= TELEPORT) {
          // 같은 칸이면 길을 늘리지 않고 상태만 고친다. 칸이 바뀌었거나 선 높이가 달라졌으면 길에 더한다
          const back = t.queue.length ? (t.queue.at(-2) ?? t.a) : null;
          if (end.gx === gx && end.gy === gy && end.gz === gz && Math.abs(end.y - p.y) < 0.01) {
            end.wet = p.wet;
            end.anchor = p.anchor;
            end.wall = p.wall;
          } else if (back && (t.queue.length >= 2 || t.u === 0) && back.gx === gx && back.gy === gy && back.gz === gz && end.gy !== gy) {
            // 아직 가지 않은 칸에 갔다가 오르내려 바로 돌아왔다 (물가에서 물에 밀려 떴다 내려앉기, 막혀 돌아서기):
            // 그 칸을 길에서 빼 제자리에서 턱을 넘었다 돌아오는 모습이 되풀이되지 않게 한다
            t.queue.pop();
          } else t.queue.push(p);
        } else if (t) {
          // 너무 멀리 옮겨 갔다: 따라가지 않고 그 자리로
          Object.assign(t, { prev: null, a: p, queue: [], u: 0, v: 0, trail: [] });
          t.pos.set(p.x, p.y, p.z);
        } else {
          const yaw = DIR_YAW[C[o + 5]];
          t = {
            id,
            kind,
            prev: null,
            a: p,
            queue: [],
            u: 0,
            v: 0,
            pos: new THREE.Vector3(p.x, p.y, p.z),
            yaw,
            goal: yaw,
            gait: 0,
            phase: ((id * 0.618) % 1) * Math.PI * 2,
            idle: 0,
            nextLook: LOOK_AFTER,
            look: -1,
            lookDur: 1,
            lookSide: 1,
            looks: 0,
            trail: [],
            fullness: 0,
            days: 0,
            variant: 0,
            climb: Number.isNaN(p.wall) ? 0 : 1,
            wallYaw: Number.isNaN(p.wall) ? yaw : p.wall,
            gx,
            gy,
            gz,
            pitch: 0,
            pitchGoal: 0,
            threat: false,
            threatAt: -Infinity,
            curl: 0,
            hang: Number.isFinite(p.anchor) ? 1 : 0,
            web: 0,
            webAt: null,
            slimeAt: new THREE.Vector3(p.x, p.y, p.z),
            surf: false,
            surfY: 0,
            emerge: 0,
          };
        }
        t.gx = gx;
        t.gy = gy;
        t.gz = gz;
        if (worm) {
          // 맨 윗 흙 칸: 바로 위가 흙·돌·점토·물이 아니다. 그 위 칸에 서는 높이가 지표
          const above = T[idx(gx, gy + 1, gz)];
          t.surf = !isGroundCell(above) && above !== Cell.WATER && wormRises(snap.tick, lastRainTick, snap.values[idx(gx, gy, gz)]);
          if (t.surf) t.surfY = gy + 0.5 + lift(gx, gy + 1, gz);
        }
        t.fullness = C[o + 6];
        t.days = C[o + 7];
        t.variant = C[o + 8];
        next.set(id, t);
        order.push(t);
      }
      tracks = next;
      markThreats();
      deco.set(snap.deco);
    },
    update(now) {
      const dt = Math.min(0.1, Math.max(0, now - lastUpdate) / 1000);
      const turn = Math.min(1, Math.max(0, now - lastUpdate) * TURN_RATE);
      lastUpdate = now;
      const time = now / 1000;
      const cut = clipPlanes[0];
      for (const l of all) l.begin();
      real.begin();
      silkN = 0;
      shown.clear();
      poolUsed = 0;
      for (const t of order) {
        move(t, dt, turn);
        pos.copy(t.pos);
        // 벽 타기 자세: 지금 가까운 길 끝이 벽 타는 칸이면 벽 쪽을 보고 몸을 세운다
        const near = t.u < 0.5 || !t.queue.length ? t.a : t.queue[0];
        const onWall = !Number.isNaN(near.wall);
        if (onWall) {
          t.wallYaw = near.wall;
          t.goal = near.wall;
        }
        t.climb = approach(t.climb, onWall ? 1 : 0, Math.min(1, dt * CLIMB_RATE));
        if (t.kind === Kind.WORM) {
          t.emerge = approach(t.emerge, t.surf && !cut ? 1 : 0, Math.min(1, dt * WORM_SURFACE.rate));
          // 흙 속이라 단면이 없으면 안 보인다. 실사풍은 맨 윗 흙 칸에 오면 지표로 내민다
          if (cut) {
            if (!layoutWorm(t, cut, realistic ? WORM_RINGS : WORM_SEGMENTS, realistic ? WORM_GAP : WORM_SPACING)) continue;
            if (realistic) drawWormReal(time, cellPx(pos) >= DETAIL_PX);
            else drawWormVox(time);
            markShown(t.id, segs[0]);
          } else if (realistic && t.emerge > 0.02) {
            layoutSurfaceWorm(t, time);
            drawWormReal(time, cellPx(pos) >= DETAIL_PX);
            markShown(t.id, segs[0]);
          }
          continue;
        }
        if (cut && cut.distanceToPoint(pos) < 0) continue;
        const yaw = t.yaw + lookYaw(t);
        const g = GAIT[t.kind];
        /** 걷는 정도 0~1: 멈추면 다리가 제자리로 돌아온다 */
        const walk = Math.min(1, t.v / (2 * g.minSpeed));
        const ph = t.phase;
        const sin = Math.sin(yaw);
        const cos = Math.cos(yaw);
        // 매달린 거미: 위쪽 고정점에서 거미줄을 내리고 살짝 흔들린다. 공중이라 그림자는 없다
        // 지금 구간을 매달린 칸에서 시작했을 때. 고정점은 구간 양 끝 중 높은 쪽 (오르내리는 동안 줄 길이만 바뀐다)
        const hanging = t.kind === Kind.SPIDER && Number.isFinite(t.a.anchor);
        const nextAnchor = t.queue[0]?.anchor ?? NaN;
        const anchor = Number.isFinite(nextAnchor) ? Math.max(t.a.anchor, nextAnchor) : t.a.anchor;
        if (hanging) {
          pos.x += Math.sin(time * 1.3 + ph) * SILK_SWAY;
          pos.z += Math.cos(time * 1.1 + ph) * SILK_SWAY;
        }
        if (realistic) {
          poseStep(t, dt, time, hanging);
          if (t.web > 0.5 && t.webAt) {
            markShown(t.id, t.webAt.c);
          } else markShown(t.id, pos);
          if (!hanging && t.climb < 0.5 && t.web < 0.5) shadow.push(pos.x, pos.y + SHADOW_LIFT, pos.z, 0, SHADOW_R_REAL[t.kind]);
          drawReal(t, yaw, walk, time, hanging, anchor);
          continue;
        }
        markShown(t.id, pos);
        if (!hanging && t.climb < 0.5) shadow.push(pos.x, pos.y + SHADOW_LIFT, pos.z, 0, SHADOW_R[t.kind]);
        if (t.climb > 0.01 && (t.kind === Kind.BUG || t.kind === Kind.SNAIL)) {
          drawClimbing(t, yaw, walk, time);
          continue;
        }
        if (t.kind === Kind.BUG) {
          // 간 거리만큼 걸음이 돌아 몸이 살짝 들썩이고 다리 두 묶음이 번갈아 앞뒤로
          const bob = Math.abs(Math.sin(t.gait)) * BUG_BOB * K * walk;
          const w = Math.sin(t.gait) * BUG_LEG_SWING * K * walk;
          (t.variant === Variant.WHITE ? bugWhite : bug).pushSinCos(pos.x, pos.y + bob, pos.z, sin, cos);
          bugLegsA.pushSinCos(pos.x + sin * w, pos.y + bob, pos.z + cos * w, sin, cos);
          bugLegsB.pushSinCos(pos.x - sin * w, pos.y + bob, pos.z - cos * w, sin, cos);
        } else if (t.kind === Kind.SNAIL) {
          (t.variant === Variant.GOLD ? snailGold : t.variant === Variant.RAINBOW ? snailRainbow : snail).pushSinCos(pos.x, pos.y, pos.z, sin, cos);
          // 눈자루: 기어가는 동안 간 거리만큼 크게 흔들리고, 멈춰 있으면 천천히 살짝 (두리번거릴 때는 더)
          const idle = SNAIL_EYE_IDLE * (t.look >= 0 ? 2.5 : 1);
          const swing = Math.sin(t.gait) * SNAIL_EYE_SWING * walk + Math.sin(time * 1.7 + ph) * idle * (1 - walk);
          snailEyes.pushMatrix(part(yaw, snailEyesPivot, m2.makeRotationX(swing)));
        } else {
          const silver = t.variant === Variant.SILVER;
          (silver ? spiderSilver : spider).pushSinCos(pos.x, pos.y, pos.z, sin, cos);
          if (hanging) {
            const top = pos.y + SILK_TOP * K;
            if (anchor > top) pushSilk(pos.x - sin * SILK_BACK * K, top, pos.z - cos * SILK_BACK * K, anchor);
          }
          // 다리 8개: 오른쪽은 +x로 뻗은 다리, 왼쪽은 반대로 꺾인 다리를 반 바퀴 돌려 쓴다.
          // 이웃한 다리끼리 위상이 반대라 번갈아 움직인다. 위상은 간 거리만큼 돈다
          for (const side of SIDES)
            for (let k = 0; k < 4; k++) {
              const legPh = (k + (side > 0 ? 0 : 1)) % 2;
              const swing = Math.sin(t.gait + legPh * Math.PI) * SPIDER_LEG_SWING * walk;
              legPivot.set(side * SPIDER_LEG_X * K, SPIDER_LEG_Y * K, (2 - k + 0.5) * SK);
              const fwd = side > 0 === k < 2;
              const mesh = silver ? (fwd ? legFwdSilver : legBackSilver) : fwd ? legFwd : legBack;
              mesh.pushMatrix(part(yaw, legPivot, m2.makeRotationY((side > 0 ? 0 : Math.PI) + swing)));
            }
        }
      }
      for (const l of all) l.end();
      real.end(time);
      silkGeo.setDrawRange(0, silkN * 2);
      const silkAttr = silkGeo.getAttribute('position') as THREE.BufferAttribute | undefined;
      if (silkAttr && silkN) {
        silkAttr.clearUpdateRanges();
        silkAttr.addUpdateRange(0, silkN * 6);
        silkAttr.needsUpdate = true;
      }
      deco.draw(time, cut, markShown);
    },
    locate(id, out) {
      const t = tracks.get(id);
      if (!t) return deco.locate(id, lastUpdate / 1000, out);
      // 단면 앞으로 끌어낸 지렁이는 그린 자리를 따른다
      out.copy(shown.get(id) ?? t.pos);
      return true;
    },
    info(id) {
      const t = tracks.get(id);
      if (t) return { kind: t.kind, fullness: t.fullness, days: t.days, variant: t.variant };
      const d = deco.kind(id);
      return d === null ? null : { kind: -1, fullness: 0, days: 0, variant: 0, deco: d };
    },
    pick(camera, canvas, clientX, clientY) {
      const r = canvas.getBoundingClientRect();
      let best: number | null = null;
      let bestD = PICK_RADIUS * PICK_RADIUS;
      for (const [id, p] of shown) {
        projected.copy(p).project(camera);
        if (projected.z < -1 || projected.z > 1) continue;
        const sx = r.left + ((projected.x + 1) / 2) * r.width;
        const sy = r.top + ((1 - projected.y) / 2) * r.height;
        const d = (sx - clientX) ** 2 + (sy - clientY) ** 2;
        if (d < bestD) {
          bestD = d;
          best = id;
        }
      }
      return best;
    },
  };
}
