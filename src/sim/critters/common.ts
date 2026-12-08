/**
 * 생물 공통 (SPEC 6절): 걸을 수 있는 칸, 떨어지기, 4방향 이동, 냄새 맡기, 사체.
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

/**
 * 진행 방향으로 한 칸. 막히면 한 칸 위로 올라갈 수 있으면 오른다.
 * climb이면(거미) 앞이 막혔을 때 벽을 타고 위로 올라간다.
 * 물 위(발밑이 물인 칸)로는 걸어 들어가지 않는다: 물가에서 돌아선다.
 */
export function tryMove(w: World, c: Critter, dir: number, climb: boolean): boolean {
  const { type } = w;
  const nx = c.x + DX[dir];
  const nz = c.z + DZ[dir];
  if (nx < 1 || nx > X - 2 || nz < 1 || nz > Z - 2) return false;
  const here = cellOf(c);
  const ahead = idx(nx, c.y, nz);
  if (walkable(type[ahead]) && type[ahead - xz] !== WATER) {
    c.x = nx;
    c.z = nz;
    return true;
  }
  const headroom = c.y < TOP && walkable(type[here + xz]);
  if (headroom && walkable(type[ahead + xz]) && type[ahead] !== WATER) {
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
    eaten: false,
  };
}
