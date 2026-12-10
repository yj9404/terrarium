import { describe, expect, it } from 'vitest';
import { fogLevel, startWarmth, warmGlass } from '../src/render/dew';
import { TIME } from '../src/sim/params';
import { newWorld } from '../src/sim/setup';
import { step } from '../src/sim/step';

/** 하루 위치 p(0~1)에서 김 세기. 이틀째부터 사흘째까지 시뮬레이션 습도로 잰다 */
function fogByPhase(seed: number): Map<number, number> {
  const w = newWorld(seed);
  for (let t = 0; t < TIME.dayTicks; t++) step(w);
  let warm = startWarmth(w.tick);
  let at = w.tick;
  const out = new Map<number, number>();
  for (let t = 0; t < TIME.dayTicks * 2; t++) {
    step(w);
    warm = warmGlass(warm, at, w.tick);
    at = w.tick;
    if (t >= TIME.dayTicks && w.tick % 30 === 0) out.set(Math.round(((w.tick % TIME.dayTicks) / TIME.dayTicks) * 100) / 100, fogLevel(w.humidity, warm));
  }
  return out;
}

describe('유리 결로', () => {
  it('해 뜰 무렵 서리고 한낮엔 걷히며 저녁엔 맑다', () => {
    const fog = fogByPhase(1);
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
