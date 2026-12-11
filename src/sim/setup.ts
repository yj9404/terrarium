/** 새 테라리움: 지형·식물(world.ts) + 생물(critters) + 흙 속 포자·씨앗·알(bank.ts). 나눈 건 순환 import를 피하려는 것 */
import { populate } from './critters';
import { openJournal } from './journal';
import { BANK_IDS, type World, createWorld } from './world';

export function newWorld(seed: number): World {
  const w = createWorld(seed);
  populate(w);
  w.bank = [...BANK_IDS];
  openJournal(w);
  return w;
}
