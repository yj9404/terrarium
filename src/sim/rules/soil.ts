/** 흙 (SPEC 3절): 이웃과 수분·양분 교환, 지표 증발 */
import { SOIL } from '../params';
import { Cell, H4, N, XZ, type World, addMoist } from '../world';
import { trySoilFungus } from './fungus';

// import한 값을 지역 상수로 복사해 둔다. Vitest의 모듈 변환은 import를 getter 접근으로 바꾸는데,
// 틱마다 수십만 번 도는 루프에서는 그것만으로 몇 배 느려진다 (브라우저 번들에는 영향 없음).
const { SOIL: SOIL_CELL, AIR, MOSS, CLOVER } = Cell;
const { downChance, moistureRate, gravity, nutrientRate } = SOIL;
const [h0, h1, h2, h3] = H4;
const n = N;
const xz = XZ;
const add = addMoist;
const soilFungus = trySoilFungus;

export function updateSoil(w: World, dl: number): void {
  const { type, moist, nutr, rng } = w;
  const evapAir = SOIL.evapRate * (SOIL.evapOffset + dl);
  const evapMoss = SOIL.evapRateUnderMoss * (SOIL.evapOffset + dl);

  for (let i = xz; i < n - xz; i++) {
    if (type[i] !== SOIL_CELL) continue;

    // 무작위 이웃 하나: 아래 50%, 수평 50%
    const down = rng.chance(downChance);
    const r = down ? 0 : rng.int(4);
    const j = down ? i - xz : i + (r === 0 ? h0 : r === 1 ? h1 : r === 2 ? h2 : h3);
    if (type[j] === SOIL_CELL) {
      const mi = moist[i];
      const mj = moist[j];
      let f = (mi - mj) * moistureRate;
      if (down) f += gravity * mi * (1 - mj);
      // 양쪽 모두 0~1 범위를 지키도록 자른다
      if (f > 0) f = Math.min(f, mi, 1 - mj);
      else f = Math.max(f, -mj, mi - 1);
      if (f !== 0) {
        const out = -add(w, i, -f);
        const got = add(w, j, out);
        w.humidity += out - got;
      }
      const g = (nutr[i] - nutr[j]) * nutrientRate;
      nutr[i] -= g;
      nutr[j] += g;
    }

    // 지표 증발: 위가 공기면 그대로, 이끼·클로버면 덜 마른다
    const above = type[i + xz];
    if (above === AIR) soilFungus(w, i, dl);
    const rate = above === AIR ? evapAir : above === MOSS || above === CLOVER ? evapMoss : 0;
    if (rate > 0) w.humidity -= add(w, i, -moist[i] * rate);
  }
}
