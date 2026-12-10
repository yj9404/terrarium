/**
 * 생물 공통 (SPEC 6절): 걸을 수 있는 칸, 떨어지기, 4방향 이동, 냄새 맡기, 사체, 물에서 나오기.
 */
import { CRITTER } from '../params';
import { Cell, type Critter, TOP, X, XZ, Z, type World, idx } from '../world';

// import한 값을 지역 상수로 복사해 둔다 (Vitest의 getter 변환이 hot path를 느리게 만든다)
const { AIR, MOSS, DEAD, SEED, LEAF, WATER, CLOVER, FERN } = Cell;
const xz = XZ;

/** 방향 0..3: +x, −x, +z, −z. d ^ 1이 반대 방향이다 */
export const DX = [1, -1, 0, 0] as const;
export const DZ = [0, 0, 1, -1] as const;
export const reverse = (d: number): number => d ^ 1;

/**
 * 걸을 수 있는 칸: 빈 칸, 이끼, 낙엽, 씨앗, 잎, 클로버, 고사리(잎 다발 아래로 지나간다).
 * 다육(통통한 포기)과 꽃(줄기 끝)은 막힌 칸이다
 */
export const walkable = (t: number): boolean =>
  t === AIR || t === MOSS || t === DEAD || t === SEED || t === LEAF || t === CLOVER || t === FERN;

export const cellOf = (c: Critter): number => idx(c.x, c.y, c.z);

/** 발밑이 빈 칸이나 씨앗이면 떨어진다 */
export function shouldFall(w: World, c: Critter): boolean {
  const b = w.type[cellOf(c) - xz];
  return b === AIR || b === SEED;
}

/** 서 있는 칸이 막혔으면(물이 차거나 줄기가 자람) 위로 비켜선다 */
export function unstick(w: World, c: Critter): void {
  while (c.y < TOP && !walkable(w.type[cellOf(c)])) c.y++;
}

/** 발을 디딜 수 있는 아래 칸: 빈 칸·씨앗(떨어진다)과 물(물 위에 놓인다)이 아닌 것 */
const support = (t: number): boolean => t !== AIR && t !== SEED && t !== WATER;

/** i 칸으로 걸어 들어가면 결국 물 위에 놓이는지: 바로 아래가 물이거나, 떨어져 닿는 곳이 물 */
function leadsToWater(type: Uint8Array, i: number): boolean {
  let j = i - xz;
  while (j >= xz && (type[j] === AIR || type[j] === SEED)) j -= xz;
  return type[j] === WATER;
}

/**
 * 진행 방향으로 한 칸. 막히면 한 칸 위로 올라갈 수 있으면 오른다.
 * climb이면(거미) 앞이 막혔을 때 벽을 타고 위로 올라간다.
 * 물 위로는 걸어 들어가지 않는다 (바로 아래가 물이거나, 낭떠러지 아래가 물인 칸): 물가에서 돌아선다.
 */
export function tryMove(w: World, c: Critter, dir: number, climb: boolean): boolean {
  const { type } = w;
  const nx = c.x + DX[dir];
  const nz = c.z + DZ[dir];
  if (nx < 1 || nx > X - 2 || nz < 1 || nz > Z - 2) return false;
  const here = cellOf(c);
  const ahead = idx(nx, c.y, nz);
  if (walkable(type[ahead]) && !leadsToWater(type, ahead)) {
    c.x = nx;
    c.z = nz;
    return true;
  }
  const headroom = c.y < TOP && walkable(type[here + xz]);
  // 오르는 것은 앞 칸이 디딜 만할 때만: 물가에서 물 위 빈 칸으로 '올라서' 떨어지는 일을 막는다
  if (headroom && walkable(type[ahead + xz]) && support(type[ahead])) {
    c.x = nx;
    c.z = nz;
    c.y++;
    return true;
  }
  if (climb && headroom) {
    c.y++;
    return true;
  }
  return false;
}

/** 발밑이 물이다 (물 위에 놓임) */
export const onWater = (w: World, c: Critter): boolean => w.type[cellOf(c) - xz] === WATER;

/** 헤엄쳐 옮겨 갈 칸 (swim과 같은 규칙): 앞 칸이 걸을 수 있으면 그 칸, 막혔으면 한 칸 위. 못 가면 −1 */
function swimTo(type: Uint8Array, i: number, x: number, z: number, dir: number): number {
  const nx = x + DX[dir];
  const nz = z + DZ[dir];
  if (nx < 1 || nx > X - 2 || nz < 1 || nz > Z - 2) return -1;
  const ahead = i + DX[dir] + DZ[dir] * X;
  if (walkable(type[ahead])) return ahead;
  if (((i / xz) | 0) < TOP && walkable(type[i + xz]) && walkable(type[ahead + xz])) return ahead + xz;
  return -1;
}

/**
 * 물가로 가는 첫 방향. 헤엄칠 수 있는 칸을 너비 우선으로 훑어(가로·세로 shoreRange 안) 디딜 곳이 있는 가장 가까운 칸을 찾는다.
 * 가장 가까운 물가로 곧장 가려다 벽에 막혀 그 자리에서 맴도는 일을 막는다.
 * 떨어져 내려서는 턱(아래가 빈 칸이고 그 밑이 물이 아닌 칸)은 물가로 치지 않는다: 그렇게 하면 물이 옆으로 밀려드는
 * 웅덩이 가장자리로 자꾸 내려서 물 위로 다시 떠밀리는 일이 두 배로 늘고, 달팽이가 먹지 못해 굶어 줄었다
 * (시드 11~15 60일차 달팽이 평균 30 → 7. 턱을 빼면 34)
 * 길이 없으면 −1
 */
function shoreDir(w: World, c: Critter): number {
  const { type } = w;
  const r = CRITTER.shoreRange;
  const start = cellOf(c);
  const first = new Map<number, number>([[start, -1]]);
  const queue = [start];
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q];
    const from = first.get(i)!;
    const x = i % X;
    const z = ((i / X) | 0) % Z;
    for (let d = 0; d < 4; d++) {
      if (Math.abs(x + DX[d] - c.x) > r || Math.abs(z + DZ[d] - c.z) > r) continue;
      const j = swimTo(type, i, x, z, d);
      if (j < 0 || first.has(j)) continue;
      const dir = from < 0 ? d : from;
      const under = type[j - xz];
      if (support(under)) return dir;
      // 아래가 빈 칸(떨어짐)인 칸은 물가로도, 지나는 길로도 치지 않는다
      if (under !== WATER) continue;
      first.set(j, dir);
      queue.push(j);
    }
  }
  return -1;
}

/** 물 위에서 한 칸 헤엄친다: 앞 칸이 걸을 수 있으면 아래가 물이어도 들어가고, 막혔으면 한 칸 위로 오른다 */
function swim(w: World, c: Critter, dir: number): boolean {
  const j = swimTo(w.type, cellOf(c), c.x, c.z, dir);
  if (j < 0) return false;
  c.x += DX[dir];
  c.z += DZ[dir];
  if (j - cellOf(c) === xz) c.y++;
  return true;
}

/**
 * 물 위에 놓인 생물: 그 틱에는 먹거나 사냥하지 않고 헤엄쳐 갈 수 있는 가장 가까운 물가로 간다.
 * drownTicks 넘게 못 나오면 에너지가 0이 되어 이번 틱 끝에 죽는다 (사체는 낙엽).
 * 물 위였으면 true
 */
export function escapeWater(w: World, c: Critter): boolean {
  if (!onWater(w, c)) {
    c.wet = 0;
    return false;
  }
  if (++c.wet > CRITTER.drownTicks) {
    if (c.e > 0) w.counters.drowned++;
    c.e = 0;
    return true;
  }
  if (!w.rng.chance(CRITTER.swimChance)) return true;
  const dir = shoreDir(w, c);
  if (dir >= 0) {
    swim(w, c, dir);
    c.dir = dir;
  } else if (!swim(w, c, c.dir)) c.dir = w.rng.int(4);
  return true;
}

/** 진행하다가 3% 확률로 무작위 방향 */
export function maybeTurn(w: World, dir: number): number {
  return w.rng.chance(CRITTER.turnChance) ? w.rng.int(4) : dir;
}

/** ±range 안 같은 줄·아래 줄에서 낙엽·이끼가 있는 방향 (가까운 것부터). 없으면 −1 */
export function sniff(w: World, c: Critter, range: number, food: (t: number) => boolean): number {
  const { type } = w;
  const start = w.rng.int(4);
  for (let k = 1; k <= range; k++)
    for (let n = 0; n < 4; n++) {
      const d = (start + n) & 3;
      const x = c.x + DX[d] * k;
      const z = c.z + DZ[d] * k;
      if (x < 1 || x > X - 2 || z < 1 || z > Z - 2) continue;
      const i = idx(x, c.y, z);
      if (food(type[i]) || food(type[i - xz])) return d;
    }
  return -1;
}

/** 죽은 자리에 낙엽(사체)을 남긴다 */
export function corpse(w: World, c: Critter): void {
  const i = cellOf(c);
  if (w.type[i] === AIR || w.type[i] === MOSS || w.type[i] === CLOVER) {
    w.type[i] = DEAD;
    w.energy[i] = 0;
  }
}

/** 지표 흙 칸 (없으면 −1) */
export function surfaceSoil(w: World, c: Critter): number {
  const s = idx(c.x, w.surface[c.z * X + c.x], c.z);
  return w.type[s] === Cell.SOIL ? s : -1;
}

export function newCritter(
  w: World,
  x: number,
  y: number,
  z: number,
  e: number,
  life: { lifeMin: number; lifeSpread: number },
  dir = w.rng.int(4),
): Critter {
  return {
    id: w.critters.nextId++,
    x,
    y,
    z,
    e,
    age: 0,
    maxAge: life.lifeMin + w.rng.next() * life.lifeSpread,
    dir,
    rest: 0,
    wet: 0,
    cool: 0,
    eaten: false,
    variant: 0,
  };
}
