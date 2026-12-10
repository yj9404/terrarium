/**
 * 유리 결로 세기 (화면 전용, Three.js 없음). 시뮬레이션은 공기 습도만 갖고 있고 유리 온도는 없다.
 * 유리는 햇빛을 늦게 따라 데워지고 식는다고 보고(warm, 햇빛 단위), 습도가 그 유리의 "이슬점"을 넘는 만큼 김이 서린다.
 * - 밤: 습도는 한도(낮은 값)에 붙어 있지만 유리가 차갑게 식어 김이 천천히 짙어진다
 * - 해 뜰 무렵: 햇빛에 습도가 빠르게 오르는데 유리는 아직 차가워 가장 짙게 서린다
 * - 한낮: 유리가 데워져 걷힌다. 저녁: 습도가 먼저 떨어져 맑다
 */
import { CONDENSE, TIME } from '../sim/params';
import { daylight } from '../sim/world';

/** 유리 온도가 햇빛을 따라가는 시간 상수 (틱) */
export const GLASS_LAG = 110;
/** 습도를 0~1로 펴는 기준: 한낮 습도 한도 */
const HUMID_MAX = CONDENSE.capBase + CONDENSE.capDay;
/** 김 = (습도 − cool × 유리 온도) × gain */
const DEW = { cool: 0.97, gain: 1.5 };
/** 적분 한 걸음 (틱). 이보다 길게 건너뛰면 나눠 계산한다 */
const STEP = 5;

/** 공기 습도 → 0~1 (한낮 한도가 1) */
export const humidityLevel = (humidity: number) => Math.max(0, humidity / HUMID_MAX);

/** 처음 볼 때의 유리 온도: 그 전 몇 시간 상수 동안 햇빛을 따라온 값 */
export function startWarmth(tick: number): number {
  return warmGlass(daylight(tick - GLASS_LAG * 5), tick - GLASS_LAG * 5, tick);
}

/** 유리 온도를 fromTick에서 toTick까지 햇빛 쪽으로 옮긴다. 거꾸로 가거나 하루 넘게 건너뛰면 새로 잡는다 */
export function warmGlass(warm: number, fromTick: number, toTick: number): number {
  if (toTick < fromTick || toTick - fromTick > TIME.dayTicks) return startWarmth(toTick);
  let t = fromTick;
  while (t < toTick) {
    const dt = Math.min(STEP, toTick - t);
    warm += (daylight(t + dt / 2) - warm) * (1 - Math.exp(-dt / GLASS_LAG));
    t += dt;
  }
  return warm;
}

/** 김 세기 0~1 */
export function fogLevel(humidity: number, warm: number): number {
  const f = (humidityLevel(humidity) - DEW.cool * warm) * DEW.gain;
  return f < 0 ? 0 : f > 1 ? 1 : f;
}
