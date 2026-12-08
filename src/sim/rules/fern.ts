/** 고사리 (SPEC-v2 1절): 그늘지고 젖은 지표에 산다. 땡볕에서는 잎이 타서 에너지가 깎인다 */
import { FERN } from '../params';
import { Cell, XZ, type World } from '../world';
import { place, randomSurface } from './flora';

const { AIR, SOIL } = Cell;

/** 빛 반응: L 0.2~0.5에서 1, 그보다 어두우면 비례해서, 0.5~0.7에서 0까지 줄고, 그 위는 0 (잎 탐은 fernBurn) */
export function fernResponse(l: number): number {
  if (l < FERN.lowLight) return l / FERN.lowLight;
  if (l <= FERN.highLight) return 1;
  if (l < FERN.zeroLight) return (FERN.zeroLight - l) / (FERN.zeroLight - FERN.highLight);
  return 0;
}

/** 땡볕에 잎이 타서 깎이는 에너지 */
export function fernBurn(l: number): number {
  return l > FERN.burnFrom ? ((l - FERN.burnFrom) / (1 - FERN.burnFrom)) * FERN.burn : 0;
}

/** 포자: 둘레의 그늘진 젖은 맨흙 지표에. 밤에는 그늘을 가릴 수 없어 날리지 않는다 */
export function growFern(w: World, i: number, x: number, z: number, dl: number): void {
  if (dl < FERN.sporeMinDaylight) return;
  const s = randomSurface(w, x, z, FERN.sporeRange);
  if (s < 0) return;
  const k = s + XZ;
  if (w.type[k] !== AIR || w.type[s] !== SOIL || w.moist[s] <= FERN.minMoisture) return;
  if (w.light[k] >= FERN.sporeMaxLight * dl) return;
  place(w, k, Cell.FERN, FERN.sporeEnergy);
  w.energy[i] -= FERN.sporeCost;
}
