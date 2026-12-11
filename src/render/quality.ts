/**
 * 화면 품질 (보기 설정). 낮음·보통·높음은 무엇을 켜는지가 고정이다.
 * 낮음은 복셀 화면, 보통·높음은 실사풍 화면(매끄러운 지형, 움직이는 해, 하늘 환경광, ACES 톤 매핑)이다. 그림자는 높음에서만.
 * 자동은 보통으로 처음 10초 fps를 재서 셋 중 하나를 고르고, 그 뒤로도 5초마다 평균 fps를 봐서 45 아래면 한 단계 내린다.
 * 내린 뒤 다시 올리지는 않는다 (오르내림이 반복되지 않게). 사용자가 품질을 직접 고르면 자동 조정은 멈춘다.
 * 품질은 그리는 쪽만 바꾼다. 시뮬레이션과 저장에는 영향이 없다.
 */
import type { PixelScale } from './controls';
import type { DofMode } from './dof';

export type Quality = 'low' | 'medium' | 'high';
export type QualityChoice = Quality | 'auto';

/** 수면: 0 평평하게, 1 잔물결, 2 잔물결 + 반사·굴절 느낌 */
export type WaterLook = 0 | 1 | 2;

export interface QualityProfile {
  /** 실사풍 화면: 지형을 매끄러운 메시로, 빛을 해·달·하늘 환경광으로 그린다. 끄면 복셀 화면 */
  realistic: boolean;
  /** 품질을 고를 때 도트 배율 기본값. 사용자가 따로 고르면 그 값을 쓴다 (실사풍은 도트를 키우지 않는다) */
  pixelScale: PixelScale;
  /** 햇빛 그림자 맵: 지형·식물·생물이 그림자를 드리운다. 켜면 생물 발밑의 동그란 그림자는 끈다 */
  shadows: boolean;
  /** 밤에 빛나는 것(반딧불이·빛나는 버섯)을 더 밝히고 약한 블룸을 더한다. 낮에는 블룸을 건너뛴다 */
  nightGlow: boolean;
  water: WaterLook;
  /** 눈높이 시점의 피사계 심도: 깊이 기반 흐림, 위아래만 흐리는 틸트시프트, 없음 */
  dof: DofMode | null;
}

export const PROFILES: Record<Quality, QualityProfile> = {
  low: { realistic: false, pixelScale: 3, shadows: false, nightGlow: false, water: 0, dof: null },
  medium: { realistic: true, pixelScale: 1, shadows: false, nightGlow: false, water: 1, dof: 'tilt' },
  high: { realistic: true, pixelScale: 0, shadows: true, nightGlow: true, water: 2, dof: 'depth' },
};

/** 자동: 보통으로 이만큼(ms) 그려 보고 fps로 고른다 */
export const AUTO_MEASURE_MS = 10_000;
/** 고른 뒤에는 이만큼(ms)씩 평균을 내 지켜본다 */
export const AUTO_WATCH_MS = 5_000;
/** 보통에서 이 fps 이상이면 높음, 미만이면 낮음 */
const AUTO_HIGH_FPS = 55;
const AUTO_LOW_FPS = 30;
/** 지켜보는 동안 평균이 이 fps 아래면 한 단계 내린다 */
const AUTO_KEEP_FPS = 45;
/** 이보다 긴 프레임 간격(ms)은 탭이 가려졌거나 멈춘 것으로 보고 재지 않는다 */
const AUTO_MAX_FRAME_MS = 250;

/** 보통으로 잰 fps에서 고른 품질 */
export const pickByFps = (fps: number): Quality => (fps >= AUTO_HIGH_FPS ? 'high' : fps < AUTO_LOW_FPS ? 'low' : 'medium');
/** 지켜보던 평균 fps가 버틸 만한지 */
export const fpsOk = (fps: number): boolean => fps >= AUTO_KEEP_FPS;
/** 한 단계 아래 (낮음이면 그대로) */
export const stepDown = (q: Quality): Quality => (q === 'high' ? 'medium' : 'low');

/** 프레임 간격을 모아 fps를 잰다. 가려진 탭처럼 긴 간격은 뺀다 */
export class FpsMeter {
  private frames = 0;
  private ms = 0;
  private last = -1;

  frame(now: number): void {
    if (this.last >= 0) {
      const dt = now - this.last;
      if (dt <= AUTO_MAX_FRAME_MS) {
        this.frames++;
        this.ms += dt;
      }
    }
    this.last = now;
  }

  /** 잰 시간(ms). 긴 간격은 들어가지 않는다 */
  get elapsed(): number {
    return this.ms;
  }

  get fps(): number {
    return this.ms > 0 ? (this.frames * 1000) / this.ms : 0;
  }
}
