import { describe, expect, it } from 'vitest';
import { FpsMeter, PROFILES, fpsOk, pickByFps, stepDown } from '../src/render/quality';

describe('화면 품질', () => {
  it('자동은 보통으로 잰 fps로 고른다: 55 이상 높음, 30 미만 낮음, 그 사이 보통', () => {
    expect(pickByFps(60)).toBe('high');
    expect(pickByFps(55)).toBe('high');
    expect(pickByFps(54.9)).toBe('medium');
    expect(pickByFps(30)).toBe('medium');
    expect(pickByFps(29.9)).toBe('low');
  });

  it('지켜보는 동안 45 아래면 한 단계 내리고, 낮음에서는 더 내리지 않는다', () => {
    expect(fpsOk(45)).toBe(true);
    expect(fpsOk(44.9)).toBe(false);
    expect(stepDown('high')).toBe('medium');
    expect(stepDown('medium')).toBe('low');
    expect(stepDown('low')).toBe('low');
  });

  it('fps를 잴 때 가려진 탭 같은 긴 프레임 간격은 뺀다', () => {
    const m = new FpsMeter();
    let t = 0;
    for (let k = 0; k <= 60; k++) m.frame((t = k * (1000 / 60)));
    m.frame(t + 5000);
    for (let k = 1; k <= 30; k++) m.frame(t + 5000 + k * (1000 / 30));
    // 60fps 1초 + 30fps 1초, 5초 공백은 빠진다
    expect(m.elapsed).toBeCloseTo(2000, 0);
    expect(m.fps).toBeCloseTo(45, 0);
  });

  it('낮음은 복셀, 보통·높음은 실사풍. 높음만 그림자·밤 발광·반사를 켜고, 도트 배율은 낮음 3 > 보통 1 > 높음 끔(기기 해상도)', () => {
    expect(PROFILES.high).toMatchObject({ realistic: true, shadows: true, nightGlow: true, water: 2, pixelScale: 0 });
    expect(PROFILES.medium).toMatchObject({ realistic: true, shadows: false, nightGlow: false, water: 1, pixelScale: 1 });
    expect(PROFILES.low).toMatchObject({ realistic: false, shadows: false, nightGlow: false, water: 0, pixelScale: 3 });
  });
});
