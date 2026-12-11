/** 틱 순서 (SPEC 2절). 순서를 바꾸면 결과가 달라지므로 SPEC과 똑같이 유지한다 */
import { updateBank } from './bank';
import { updateCritters } from './critters';
import { updateDeco } from './deco';
import { updateJournal } from './journal';
import { updateLight } from './rules/light';
import { updateParticles } from './rules/particles';
import { updatePlants } from './rules/plants';
import { updateSoil } from './rules/soil';
import { condense } from './rules/water';
import { type World, daylight, updateSurface } from './world';

export function step(w: World): void {
  w.tick++;
  const dl = daylight(w.tick);
  updateSurface(w); // 1. 지표 높이
  updateLight(w, dl); // 2. 빛
  updateParticles(w, dl); // 3. 물·낙엽·씨앗
  updateSoil(w, dl); // 4. 흙 수분 확산, 지표 증발
  condense(w, dl); // 5. 응결
  updatePlants(w, dl); // 6. 식물과 버섯
  updateCritters(w); // 7. 생물, 번식과 죽음
  updateBank(w); //    흙 속 포자·씨앗·알 (새 상자에서만)
  updateJournal(w); // 8. 30틱마다 집계, 하루마다 관찰 일지
  updateDeco(w); // 9. 도감 장식 개체와 겉모습 변이 (생태계에 영향 없음)
}

export function run(w: World, ticks: number): void {
  for (let k = 0; k < ticks; k++) step(w);
}
