import { describe, expect, it } from 'vitest';
import { fogLevel, startWarmth, warmGlass } from '../src/render/dew';
import { TIME } from '../src/sim/params';

/**
 * 시드 1의 3일차(틱 1230~1800) 공기 습도, 30틱마다. step으로 그대로 돌려 잰 값이다.
 * 이 테스트가 보는 것은 유리 김 계산(습도·유리 온도 → 김 세기)이다. 습도를 재려고 시뮬레이션을 사흘 돌리면
 * 이 기기에서 20초가 넘어(습도의 대부분을 식물 증산이 정해 규칙 일부만 돌릴 수도 없다) 습도만 미리 재어 두었다.
 * 습도 규칙(증발·증산·응결)을 바꾸면 다시 재어 넣는다:
 *   const w = newWorld(1); run(w, 2 * TIME.dayTicks); 그 뒤 하루 동안 w.tick % 30 === 0일 때의 w.humidity
 */
const FIRST_TICK = 1230;
const SAMPLE_EVERY = 30;
const HUMIDITY = [
  277.2, 416.5, 444.6, 444.3, 444.3, 444.6, 444.2, 444.4, 367.9, 262.2, 159.9, 159.6, 159.8, 159.9, 159.6, 159.7, 159.9, 159.5, 159.6, 193.2,
];
/** 유리 온도는 1일차 끝(새 세계 틱 28에서 하루 뒤)부터 햇빛을 따라 옮긴다 (습도를 잰 실행과 같다) */
const WARM_FROM = 628;

/** 하루 위치 p(0~1, 소수 둘째 자리)에서 김 세기 */
function fogByPhase(): Map<number, number> {
  let at = WARM_FROM;
  let warm = startWarmth(at);
  // 하루 넘게 건너뛰면 warmGlass가 새로 잡으므로 표본 간격으로 나눠 옮긴다
  for (; at + SAMPLE_EVERY < FIRST_TICK; at += SAMPLE_EVERY) warm = warmGlass(warm, at, at + SAMPLE_EVERY);
  const out = new Map<number, number>();
  HUMIDITY.forEach((h, k) => {
    const tick = FIRST_TICK + k * SAMPLE_EVERY;
    warm = warmGlass(warm, at, tick);
    at = tick;
    out.set(Math.round(((tick % TIME.dayTicks) / TIME.dayTicks) * 100) / 100, fogLevel(h, warm));
  });
  return out;
}

describe('유리 결로', () => {
  it('해 뜰 무렵 서리고 한낮엔 걷히며 저녁엔 맑다', () => {
    const fog = fogByPhase();
    const dawn = Math.max(fog.get(0.05)!, fog.get(0.1)!);
    expect(dawn).toBeGreaterThan(0.6);
    expect(fog.get(0.35)!).toBeLessThan(dawn * 0.5);
    expect(fog.get(0.5)!).toBeLessThan(0.05);
    // 밤에는 유리가 식으며 다시 짙어진다
    expect(fog.get(0.9)!).toBeGreaterThan(fog.get(0.65)!);
  });

  it('유리 온도는 거꾸로 가거나 하루 넘게 건너뛰면 새로 잡는다', () => {
    const t = TIME.dayTicks * 3 + 100;
    expect(warmGlass(0.5, t + 10, t)).toBeCloseTo(startWarmth(t));
    expect(warmGlass(0.5, 0, t)).toBeCloseTo(startWarmth(t));
    expect(fogLevel(0, 1)).toBe(0);
    expect(fogLevel(1e6, 0)).toBe(1);
  });
});
