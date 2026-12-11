/**
 * 생물 공통 (SPEC 6절): 걸을 수 있는 칸, 떨어지기, 4방향 이동, 벽 타기, 냄새 맡기, 사체, 물에서 나오기.
 */
import { CRITTER, TRAP } from '../params';
import { Cell, type Critter, H4, TOP, X, XZ, Z, type World, idx, isGround } from '../world';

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

/**
 * 벽 타기: none 못 탄다, ground 흙·돌·점토 벽만 (쥐며느리·달팽이), any 걸을 수 없는 칸이면 무엇이든 (거미)
 */
export type Climb = 'none' | 'ground' | 'any';

/** 옆(4방향)에 흙·돌·점토 벽이 붙어 있다: 벽을 타는 쥐며느리·달팽이는 이 동안 떨어지지 않는다 */
/** 흙·돌·점토 벽에 붙어 있는가 (옆 칸 중 하나가 그렇다). 갇힌 쥐며느리·달팽이는 이 동안 떨어지지 않는다 */
export function onGroundWall(w: World, c: Critter): boolean {
  const i = cellOf(c);
  for (const o of H4) if (isGround(w.type[i + o])) return true;
  return false;
}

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
 * climb이 none이 아니면 앞이 탈 수 있는 벽으로 막혔을 때 벽을 타고 위로 한 칸 오른다. 위가 막혔으면 실패 (돌아선다).
 * 물 위로는 걸어 들어가지 않는다 (바로 아래가 물이거나, 낭떠러지 아래가 물인 칸): 물가에서 돌아선다.
 */
export function tryMove(w: World, c: Critter, dir: number, climb: Climb): boolean {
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
  if (headroom && (climb === 'any' || (climb === 'ground' && isGround(type[ahead])))) {
    c.y++;
    return true;
  }
  return false;
}

/** 발밑이 물이다 (물 위에 놓임) */
export const onWater = (w: World, c: Critter): boolean => w.type[cellOf(c) - xz] === WATER;

/** 반경 shoreRange 안에서 가장 가까운 물가(같은 높이나 한 칸 위에 디딜 곳이 있는 칸) 쪽 방향 두 개: 먼 축, 가까운 축. 없으면 null */
function shoreDirs(w: World, c: Critter): [number, number] | null {
  const { type } = w;
  const r = CRITTER.shoreRange;
  let bestD = Infinity;
  let bx = 0;
  let bz = 0;
  for (let dz = -r; dz <= r; dz++)
    for (let dx = -r; dx <= r; dx++) {
      const d = Math.abs(dx) + Math.abs(dz);
      if (d === 0 || d >= bestD) continue;
      const x = c.x + dx;
      const z = c.z + dz;
      if (x < 1 || x > X - 2 || z < 1 || z > Z - 2) continue;
      for (let y = c.y; y <= c.y + 1 && y <= TOP; y++) {
        const i = idx(x, y, z);
        if (walkable(type[i]) && support(type[i - xz])) {
          bestD = d;
          bx = dx;
          bz = dz;
          break;
        }
      }
    }
  if (bestD === Infinity) return null;
  const xDir = bx > 0 ? 0 : bx < 0 ? 1 : -1;
  const zDir = bz > 0 ? 2 : bz < 0 ? 3 : -1;
  return Math.abs(bx) >= Math.abs(bz) ? [xDir, zDir] : [zDir, xDir];
}

/**
 * 물 위에서 한 칸 헤엄친다: 앞 칸이 걸을 수 있으면 아래가 물이어도 들어가고, 막혔으면 한 칸 위로 오른다.
 * 그보다 높은 흙·돌 벽이면 climb이 ground인 생물은 벽에 붙어 오르기 시작한다 (웅덩이에 갇히지 않게)
 */
function swim(w: World, c: Critter, dir: number, climb: Climb): boolean {
  if (dir < 0) return false;
  const { type } = w;
  const nx = c.x + DX[dir];
  const nz = c.z + DZ[dir];
  if (nx < 1 || nx > X - 2 || nz < 1 || nz > Z - 2) return false;
  const ahead = idx(nx, c.y, nz);
  if (walkable(type[ahead])) {
    c.x = nx;
    c.z = nz;
    return true;
  }
  const headroom = c.y < TOP && walkable(type[cellOf(c) + xz]);
  if (headroom && walkable(type[ahead + xz])) {
    c.x = nx;
    c.z = nz;
    c.y++;
    return true;
  }
  if (headroom && climb === 'ground' && isGround(type[ahead])) {
    c.y++;
    return true;
  }
  return false;
}

/**
 * 물 위에 놓인 생물: 그 틱에는 먹거나 사냥하지 않고 가장 가까운 물가로 헤엄친다.
 * drownTicks 넘게 못 나오면 에너지가 0이 되어 이번 틱 끝에 죽는다 (사체는 낙엽).
 * 물 위였으면 true
 */
export function escapeWater(w: World, c: Critter, climb: Climb = 'none'): boolean {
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
  const dirs = shoreDirs(w, c);
  if (dirs) {
    if (swim(w, c, dirs[0], climb)) c.dir = dirs[0];
    else if (swim(w, c, dirs[1], climb)) c.dir = dirs[1];
  } else if (!swim(w, c, c.dir, climb)) c.dir = w.rng.int(4);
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
    hx: x,
    hz: z,
    still: 0,
    tries: 0,
    trapY: -1,
    eaten: false,
    variant: 0,
  };
}

/** 갇혀서 벽을 타도 되는가 (TRAP) */
export const trapped = (c: Critter): boolean => c.trapY >= 0;

function resetTrap(c: Critter): void {
  c.hx = c.x;
  c.hz = c.z;
  c.still = 0;
  c.tries = 0;
}

/**
 * 틱 끝에 갇힘 상태를 갱신한다 (쥐며느리·달팽이). tried: 이번 틱에 움직이려 했는가 (걷기·헤엄).
 * 갇혀 있으면 갇힌 높이보다 TRAP.rise칸 위에 올라섰을 때 풀린다(탈출로 센다). 오르지 않고 옆으로 reach칸 넘게 벗어나도 풀린다
 * (갇힌 게 아니었다). 아니면 기준 자리 둘레에 머문 시간과 시도로 갇힘을 판정한다
 */
export function trackTrap(w: World, c: Critter, tried: boolean): void {
  const away = Math.abs(c.x - c.hx) + Math.abs(c.z - c.hz) > TRAP.reach;
  if (trapped(c)) {
    const standing = !shouldFall(w, c);
    if (standing && c.y >= c.trapY + TRAP.rise) w.counters.trapEscapes++;
    else if (!(standing && away)) return;
    c.trapY = -1;
    resetTrap(c);
    return;
  }
  if (away) {
    resetTrap(c);
    return;
  }
  if (Math.abs(c.x - c.hx) + Math.abs(c.z - c.hz) > TRAP.reach) {
    resetTrap(c);
    return;
  }
  c.still++;
  if (tried) c.tries++;
  if (c.still >= (onWater(w, c) ? TRAP.wetTicks : TRAP.ticks) && c.tries >= TRAP.tries) c.trapY = c.y;
}
