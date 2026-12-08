/** 다육 (SPEC-v2 1절): 마른 지표에 산다. 흙이 젖으면 썩고, 드물게 옆에 새끼 포기를 둔다 */
import { SUCC } from '../params';
import { Cell, X, XZ, Z, type World, idx } from '../world';
import { countNear, place } from './flora';

const { AIR, SOIL } = Cell;

/** 수평 ±childRange 안 무작위 열의 마른 맨흙 지표에, 둘레가 붐비지 않으면 새끼 포기 */
export function growSucc(w: World, i: number, x: number, z: number): void {
  const { rng, type } = w;
  const r = SUCC.childRange;
  const x2 = x + rng.int(2 * r + 1) - r;
  const z2 = z + rng.int(2 * r + 1) - r;
  if (x2 < 1 || x2 > X - 2 || z2 < 1 || z2 > Z - 2 || (x2 === x && z2 === z)) return;
  const s = idx(x2, w.surface[z2 * X + x2], z2);
  const k = s + XZ;
  if (type[s] !== SOIL || type[k] !== AIR || w.moist[s] >= SUCC.rotMoisture) return;
  if (countNear(type, k, Cell.SUCC, SUCC.crowdRadius) >= SUCC.crowdMax) return;
  place(w, k, Cell.SUCC, SUCC.childEnergy);
  w.energy[i] -= SUCC.childCost;
}
