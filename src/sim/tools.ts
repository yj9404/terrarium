/**
 * 개입 도구 (SPEC 9절)와 칸 정보. 화면이 레이캐스트로 찾은 칸 (x, y, z)를 받아 그 둘레에 놓는다.
 * 사용자의 손이라 시드 난수(w.rng)를 써도 된다: 같은 입력이면 같은 결과다.
 */
import { newCritter, walkable } from './critters/common';
import { dayOf, note } from './journal';
import { BUG, SNAIL, SPIDER, TIME, TOOLS, WORM } from './params';
import { Cell, type Critter, type Species, TOP, type Tool, X, XZ, Z, type World, idx, isInside } from './world';

const LIFE = { bugs: BUG, spiders: SPIDER, snails: SNAIL, worms: WORM } as const;
const clampXZ = (v: number) => Math.min(X - 2, Math.max(1, v));

/** (x, z) 열에서 y부터 위로 올라가며 처음 만나는, 아래가 받쳐 주는 걸을 수 있는 칸 */
function standingSpot(w: World, x: number, y: number, z: number): number {
  for (let yy = Math.max(1, y); yy <= TOP; yy++) {
    const i = idx(x, yy, z);
    const below = w.type[i - XZ];
    if (walkable(w.type[i]) && below !== Cell.AIR && below !== Cell.WATER && below !== Cell.SEED) return yy;
  }
  return -1;
}

function addCritter(w: World, species: Exclude<Species, 'worms'>, x: number, y: number, z: number): boolean {
  const yy = standingSpot(w, x, y, z);
  if (yy < 0) return false;
  const p = LIFE[species];
  w.critters[species].push(newCritter(w, x, yy, z, p.startEnergy, p));
  return true;
}

function addWorm(w: World, x: number, z: number): boolean {
  const y = w.surface[z * X + x] - TOOLS.wormDepth;
  if (y < 1 || w.type[idx(x, y, z)] !== Cell.SOIL) return false;
  w.critters.worms.push(newCritter(w, x, y, z, WORM.startEnergy, WORM));
  return true;
}

/** 도구를 쓴다. 놓을 자리가 없으면 아무것도 바꾸지 않고 false */
export function applyTool(w: World, tool: Tool, x: number, y: number, z: number): boolean {
  if (!isInside(x, y, z)) return false;
  const { type, energy, rng } = w;
  let done = false;
  switch (tool) {
    case 'water': {
      const r = TOOLS.waterSpread;
      for (let k = 0; k < TOOLS.waterDrops; k++) {
        const a = clampXZ(x + rng.int(2 * r + 1) - r);
        const b = clampXZ(z + rng.int(2 * r + 1) - r);
        const i = idx(a, Math.min(TOP, y + TOOLS.waterHeight + rng.int(2)), b);
        if (type[i] === Cell.AIR) {
          type[i] = Cell.WATER;
          done = true;
        }
      }
      break;
    }
    case 'seed':
      for (let k = 0; k < TOOLS.seeds; k++) {
        const a = clampXZ(x + k - 1);
        const i = idx(a, Math.min(TOP, y + 1), z);
        if (type[i] === Cell.AIR) {
          type[i] = Cell.SEED;
          energy[i] = 0;
          done = true;
        }
      }
      break;
    case 'moss': {
      const r = TOOLS.mossRadius;
      for (let dz = -r; dz <= r; dz++)
        for (let dx = -r; dx <= r; dx++) {
          const a = clampXZ(x + dx);
          const b = clampXZ(z + dz);
          const s = idx(a, w.surface[b * X + a], b);
          if (type[s] === Cell.SOIL && w.surface[b * X + a] < TOP && type[s + XZ] === Cell.AIR) {
            type[s + XZ] = Cell.MOSS;
            energy[s + XZ] = TOOLS.mossEnergy;
            done = true;
          }
        }
      break;
    }
    case 'bug':
      done = addCritter(w, 'bugs', x, y, z);
      break;
    case 'snail':
      done = addCritter(w, 'snails', x, y, z);
      break;
    case 'spider':
      done = addCritter(w, 'spiders', x, y, z);
      break;
    case 'worm':
      done = addWorm(w, x, z);
      break;
  }
  if (done) note(w, { day: dayOf(w.tick), kind: 'tool', tool });
  return done;
}

export function setLid(w: World, open: boolean): void {
  if (w.lidOpen === open) return;
  w.lidOpen = open;
  note(w, { day: dayOf(w.tick), kind: 'lid', open, tick: w.tick });
}

/** 칸 정보 (관찰 도구). 비율 값은 0~1 */
export interface CellInfo {
  type: number;
  moisture: number;
  nutrient: number;
  energy: number;
  light: number;
  /** 그 칸(또는 바로 위 칸)에 있는 생물 */
  critter: { species: Species; fullness: number; days: number } | null;
}

const SPECIES: Species[] = ['bugs', 'spiders', 'snails', 'worms'];

export function inspect(w: World, x: number, y: number, z: number): CellInfo | null {
  if (x < 0 || x >= X || z < 0 || z >= Z || y < 0 || y > TOP) return null;
  const i = idx(x, y, z);
  let found: { c: Critter; species: Species } | null = null;
  for (const species of SPECIES)
    for (const c of w.critters[species])
      if (c.x === x && c.z === z && (c.y === y || c.y === y + 1) && (!found || c.y === y)) found = { c, species };
  return {
    type: w.type[i],
    moisture: w.moist[i],
    nutrient: w.nutr[i],
    energy: w.energy[i],
    light: w.light[i],
    critter: found
      ? {
          species: found.species,
          fullness: found.c.e / LIFE[found.species].maxEnergy,
          days: Math.floor(found.c.age / TIME.dayTicks),
        }
      : null,
  };
}
