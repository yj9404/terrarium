/**
 * 밸런스 상수 모음. 규칙 파일에는 숫자를 직접 쓰지 않고 여기 이름을 붙여 둔다.
 * 출처: docs/SPEC.md (프로토타입에서 검증한 시작값).
 */

/** 시간과 햇빛 (SPEC 1절) */
export const TIME = {
  /** 하루 틱 수 */
  dayTicks: 600,
  /** 1× 속도의 초당 틱 수 */
  ticksPerSecond: 15,
  /** daylight = clamp((sin(2π·t/DAY) + offset) × gain, 0, 1) */
  daylightOffset: 0.3,
  daylightGain: 1.2,
  /** 처음 열었을 때 화면이 어둡지 않도록 해가 이만큼 떠오른 아침에서 시작한다 */
  startDaylight: 0.7,
} as const;

/** 빛 (SPEC 2절 2단계): L = daylight × exp(-falloff × 누적그늘) */
export const LIGHT = {
  falloff: 0.45,
  shadeLeaf: 1,
  shadeStem: 0.35,
  shadeMoss: 0.2,
} as const;

/** 물 칸 (SPEC 3절) */
export const WATER = {
  /** 물 한 칸이 담은 수분량 */
  cellAmount: 0.5,
  /** 아래 흙 수분이 이 값 이하일 때만 물 칸을 빨아들인다 */
  absorbMaxMoisture: 0.5,
  /** 수면 증발 확률 = base × (offset + daylight) */
  evapBase: 0.0012,
  evapOffset: 0.2,
} as const;

/** 흙 (SPEC 3절) */
export const SOIL = {
  /** 이웃 하나와 교환할 때 아래쪽을 고를 확률 */
  downChance: 0.5,
  /** 수분 교환 f = (M_i − M_j) × rate */
  moistureRate: 0.25,
  /** 아래로 줄 때 더하는 중력 항: gravity × M_i × (1 − M_j) */
  gravity: 0.012,
  nutrientRate: 0.05,
  /** 지표 증발 = M × rate × (offset + daylight). 위가 이끼면 덮여서 덜 마른다 */
  evapRate: 0.0005,
  evapRateUnderMoss: 0.00015,
  evapOffset: 0.15,
} as const;

/** 응결과 뚜껑 (SPEC 3절) */
export const CONDENSE = {
  /** 습도 한도 = base + day × daylight (64×64 기준) */
  capBase: 160,
  capDay: 280,
  /** 한도를 넘었을 때 한 틱에 맺히는 물방울 최대 수 */
  maxDropsPerTick: 6,
  /** 뚜껑을 열면 틱마다 습도에 곱한다 (총량 보존이 깨지는 유일한 경로) */
  lidOpenDecay: 0.996,
} as const;

/** 초기 지형 모양 (SPEC 1절 "초기 지형") */
export const TERRAIN = {
  baseHeight: 8,
  /** 사인 합성 진폭과 주기: amp·sin(x/period) 형태 */
  waveX: { amp: 2, period: 6 },
  waveZ: { amp: 1.5, period: 5 },
  waveXZ: { amp: 1.2, period: 9 },
  /** z가 hillStartZ를 넘으면 hillRampZ칸에 걸쳐 hillHeight만큼 올라가는 언덕 */
  hillHeight: 2,
  hillStartZ: 40,
  hillRampZ: 10,
  /** 웅덩이: 중심, 반지름, 가운데 최대 깊이, 수면 높이 */
  pond: { x: 44, z: 20, radius: 9.5, depth: 5, waterLevel: 8 },
  /** 이끼·줄기를 두지 않는 웅덩이 둘레 반지름 */
  pondMossClear: 10.5,
  pondStemClear: 11,
  /** 돌 덩어리: 중심, 세로 눌림 비율, 반지름² */
  rocks: [
    { x: 16, y: 10, z: 44, ySquash: 1.3, r2: 26 },
    { x: 50, y: 11, z: 50, ySquash: 1.4, r2: 12 },
  ],
} as const;

/** 초기 배치 (SPEC 1절 "초기 지형") */
export const INITIAL = {
  soilMoisture: 0.54,
  soilNutrientMin: 0.25,
  soilNutrientMax: 0.4,
  /** 웅덩이 밖 지표 중 이끼가 덮는 비율 */
  mossCover: 0.3,
  mossEnergy: 0.6,
  stemCount: 14,
  stemEnergy: 0.7,
  litterCount: 120,
  /** 줄기·낙엽을 놓을 때 벽에서 띄우는 칸 수 */
  stemMargin: 4,
  litterMargin: 3,
  /** 시작 공기 습도 */
  humidity: 20,
} as const;
