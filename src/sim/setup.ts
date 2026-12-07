/** 새 테라리움: 지형·식물(world.ts) + 생물(critters). 둘을 나눈 건 순환 import를 피하려는 것 */
import { populate } from './critters';
import { openJournal } from './journal';
import { type World, createWorld } from './world';

export function newWorld(seed: number): World {
  const w = createWorld(seed);
  populate(w);
  openJournal(w);
  return w;
}
