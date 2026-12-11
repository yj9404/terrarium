/**
 * 테스트용: 모든 종이 처음부터 있는 상자. 새 상자는 황무지로 시작해(SPEC-v2 5절) 고사리·클로버·달팽이·거미가 없으므로,
 * 그 종들이 있어야 하는 규칙(장식 조건, 휴면 알, 일지, 도감) 테스트는 이것으로 시작한다.
 * 흙 속 포자·씨앗·알은 비워 둬 규칙 밖의 일이 끼지 않게 한다.
 */
import { newCritter, walkable } from '../src/sim/critters/common';
import { SNAIL, SPIDER } from '../src/sim/params';
import { sample } from '../src/sim/journal';
import { newWorld } from '../src/sim/setup';
import { Cell, TOP, X, XZ, Z, type World, idx, isPondColumn } from '../src/sim/world';

/** 웅덩이 밖 지표 중 이끼가 덮는 비율 (6단계 전 처음 배치와 같다) */
const MOSS_COVER = 0.3;

export function fullWorld(seed: number): World {
  const w = newWorld(seed);
  w.bank = [];
  const { type, energy, rng } = w;
  const tops: number[] = [];
  for (let z = 1; z <= Z - 2; z++)
    for (let x = 1; x <= X - 2; x++) {
      const sy = w.surface[z * X + x];
      if (isPondColumn(x, z) || sy + 1 > TOP) continue;
      const k = idx(x, sy + 1, z);
      if (type[k] === Cell.AIR && type[k - XZ] === Cell.SOIL) tops.push(k);
    }
  // 지표 위 빈 칸마다 차례로: 고사리·클로버 몇 칸, 나머지는 일부를 이끼로
  let ferns = 0;
  let clover = 0;
  for (const k of tops) {
    const r = rng.next();
    if (ferns < 12 && r < 0.01) {
      type[k] = Cell.FERN;
      ferns++;
    } else if (clover < 60 && r < 0.03) {
      type[k] = Cell.CLOVER;
      clover++;
    } else if (r < MOSS_COVER) type[k] = Cell.MOSS;
    else continue;
    energy[k] = 1;
  }
  const put = (list: World['critters']['spiders'], n: number, p: typeof SPIDER | typeof SNAIL, e: number) => {
    for (let a = 0, placed = 0; placed < n && a < 500; a++) {
      const k = tops[rng.int(tops.length)];
      if (!walkable(type[k])) continue;
      list.push(newCritter(w, k % X, Math.floor(k / XZ), Math.floor(k / X) % Z, e, p));
      placed++;
    }
  };
  put(w.critters.spiders, 3, SPIDER, SPIDER.initialEnergy);
  put(w.critters.snails, 6, SNAIL, SNAIL.startEnergy);
  // 첫 기록을 지금 개체 수로 다시 남긴다 (사라짐 판정이 이것과 견준다)
  w.journal.samples[0] = sample(w);
  return w;
}
