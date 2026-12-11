/**
 * 세계 → 스냅샷 배열 (셀 타입, 표시값, 생물). Worker와 개발용 bench가 같이 쓴다.
 * 현황(status)과 초당 틱 수는 Worker의 상태라 여기서 다루지 않는다.
 */
import { BUG, SNAIL, SPIDER, TIME, WORM } from '../sim/params';
import { Cell, type Critter, Kind, N, TOP, X, XZ, Z, type World, isFlower, isFungus, isPlant } from '../sim/world';
import { CRITTER_STRIDE, DECO_STRIDE, RAIN_LOG_MAX } from './protocol';

/** 셀 타입 사본과 칸별 표시값 0~255 (흙은 수분, 식물·버섯은 에너지, 꽃은 남은 개화 일수(1일 이상은 255), 물은 이번 틱에 떨어지는 빗방울이면 255) */
export function packCells(w: World): { cells: Uint8Array; values: Uint8Array } {
  const cells = w.type.slice();
  const values = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const t = cells[i];
    if (t === Cell.WATER) {
      values[i] = w.fell[i] === w.tick ? 255 : 0;
      continue;
    }
    const v = t === Cell.SOIL ? w.moist[i] : isPlant(t) || isFungus(t) || isFlower(t) ? w.energy[i] : 0;
    values[i] = v <= 0 ? 0 : v >= 1 ? 255 : (v * 255) | 0;
  }
  return { cells, values };
}

/**
 * 생물: CRITTER_STRIDE개씩 [id, x, y, z, kind, dir, 배부름 %, 산 날, 변이]. 위치는 시뮬레이션 칸 그대로다.
 * 배부름은 에너지를 그 종의 최대 에너지로 나눈 값이다 (칸 정보 도구와 같은 기준).
 * 이끼·낙엽 칸 안에 선 생물을 그 위에 올려 그리는 일은 화면 쪽(render/critters.ts)이 칸 모양을 보고 정한다.
 */
export function packCritters(w: World): Int32Array {
  const cr = w.critters;
  const groups: Array<[Critter[], number, number]> = [
    [cr.bugs, Kind.BUG, BUG.maxEnergy],
    [cr.spiders, Kind.SPIDER, SPIDER.maxEnergy],
    [cr.snails, Kind.SNAIL, SNAIL.maxEnergy],
    [cr.worms, Kind.WORM, WORM.maxEnergy],
  ];
  const critters = new Int32Array(groups.reduce((n, [list]) => n + list.length, 0) * CRITTER_STRIDE);
  let o = 0;
  for (const [list, kind, maxEnergy] of groups)
    for (const c of list) {
      critters[o++] = c.id;
      critters[o++] = c.x;
      critters[o++] = c.y;
      critters[o++] = c.z;
      critters[o++] = kind;
      critters[o++] = c.dir;
      critters[o++] = Math.round(Math.max(0, Math.min(1, c.e / maxEnergy)) * 100);
      critters[o++] = Math.floor(c.age / TIME.dayTicks);
      critters[o++] = c.variant;
    }
  return critters;
}

/** 도감 장식 개체: DECO_STRIDE개씩 [id, 종류, x, y, z]. 움직임은 화면 쪽이 이 자리를 중심으로 그린다 */
export function packDeco(w: World): Int32Array {
  const items = w.deco.items;
  const out = new Int32Array(items.length * DECO_STRIDE);
  items.forEach((d, k) => out.set([d.id, d.kind, d.x, d.y, d.z], k * DECO_STRIDE));
  return out;
}

/**
 * 이번 틱에 맨 윗줄에 맺힌 결로 비 (시뮬레이션이 막 만든 물 칸: 떨어지는 표시가 이번 틱)를 열 번호로 log에 더한다.
 * 맨 윗줄 위에는 아무것도 없어 거기서 이번 틱에 떨어지기 시작한 물은 새로 맺힌 것뿐이다
 */
export function noteRain(w: World, log: number[]): void {
  if (log.length >= RAIN_LOG_MAX) return;
  const { type, fell, tick } = w;
  for (let z = 1; z < Z - 1; z++)
    for (let i = TOP * XZ + z * X + 1, end = i + X - 2; i < end; i++)
      if (type[i] === Cell.WATER && fell[i] === tick) {
        log.push(i - TOP * XZ);
        if (log.length >= RAIN_LOG_MAX) return;
      }
}
