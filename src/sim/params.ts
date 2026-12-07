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
  /**
   * 한도를 넘었을 때 한 틱에 맺히는 물방울 최대 수.
   * SPEC 시작값 6은 식물 증산이 많아지면(틱당 습도 +3 이상) 못 따라가 습도가 끝없이 오른다
   */
  maxDropsPerTick: 24,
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

/** 식물 공통 (SPEC 4절). 인덱스 순서는 MOSS, STEM, LEAF */
export const PLANT = {
  /** 광합성 gain = L × eff × rate × min(1, w/dryW) × (nuBase + nu) */
  photoRate: 0.03,
  effMoss: 0.6,
  effStem: 0.3,
  effLeaf: 1,
  /** 이 수분 아래에서는 광합성이 비례해서 줄어든다 */
  dryMoisture: 0.2,
  nutrientBase: 0.6,
  /** 증산: 뿌리 흙 수분 −gain × 이 값 (습도로), 양분 −gain × nutrientUse */
  transpiration: 0.05,
  nutrientUse: 0.003,
  /** 유지비 × (nightShare + (1 − nightShare) × daylight). 밤엔 덜 쓴다 */
  upkeepMoss: 0.002,
  upkeepStem: 0.0015,
  upkeepLeaf: 0.0025,
  upkeepNightShare: 0.4,
  /** E가 이 값을 넘으면 틱마다 growChance 확률로 자라려 한다 */
  growEnergy: 0.75,
  growChance: 0.03,
} as const;

/** 이끼 번식 (SPEC 4절) */
export const MOSS_SPREAD = {
  childEnergy: 0.45,
  parentCost: 0.45,
  /** 이끼 위에 이끼가 자랄 확률 (최대 2겹) */
  stackChance: 0.15,
  /** 옆으로 못 번지면 이 확률로 ±sporeRange 안의 젖은 지표에 포자를 날린다 */
  sporeChance: 0.05,
  sporeRange: 10,
  sporeMinMoisture: 0.25,
  sporeEnergy: 0.4,
  sporeCost: 0.4,
} as const;

/** 줄기와 잎 (SPEC 4절) */
export const STEM_GROW = {
  /** 성장 시도 중 위로 자라는 비율. 나머지는 옆에 잎 */
  upShare: 0.4,
  upEnergy: 0.35,
  upCost: 0.45,
  /**
   * 높이 제한 = heightBase + (위치 해시 % heightSpread). 위치마다 7~13칸.
   * SPEC 시작값 9~17칸은 3D에서 잎이 많아져 풀이 계속 늘었다
   */
  heightBase: 7,
  heightSpread: 7,
  /** 상자 천장에서 이만큼은 띄운다 */
  ceilingGap: 3,
  /** 잎은 지면에서 이 높이보다 위에서만 난다 */
  leafMinHeight: 1,
  /** 잎이 줄기보다 한 칸 위에 붙을 확률 */
  leafUpChance: 0.5,
  leafEnergy: 0.4,
  leafCost: 0.35,
} as const;

export const LEAF_GROW = {
  /** 잎이 붙을 수 있는 줄기 거리: 수평 반경, 수직 반경 */
  stemReachH: 2,
  stemReachV: 1,
  /** 줄기 반대쪽으로 한 칸 더 뻗을 확률 */
  extendChance: 0.3,
  extendEnergy: 0.35,
  extendCost: 0.35,
  seedChance: 0.04,
  seedCost: 0.5,
  /** 붙은 줄기의 E가 stemShareBelow보다 낮으면 share만큼 넘긴다 */
  share: 0.2,
  stemShareBelow: 0.8,
} as const;

/** 씨앗 (SPEC 4절) */
export const SEEDS = {
  /**
   * 젖은 흙(M > minMoisture) 위에서 틱마다 이 확률로 줄기가 된다.
   * SPEC 시작값 0.004면 수명 안에 99%가 싹터 줄기가 계속 늘었다. 0.001이면 약 67%
   */
  germinateChance: 0.001,
  minMoisture: 0.2,
  sproutEnergy: 0.5,
  /** 이만큼 지나면 사라진다 */
  lifetime: 1100,
} as const;

/** 낙엽 분해 (SPEC 5절) */
export const LITTER = {
  /** 흙 위면 타이머 += onSoilBase + onSoilWet × M, 아니면 += offSoil */
  onSoilBase: 0.3,
  onSoilWet: 2,
  offSoil: 0.12,
  /** 타이머가 이 값을 넘으면 사라지고 흙 양분 += nutrient */
  decayAt: 480,
  nutrient: 0.35,
} as const;

/** 버섯 (SPEC 5절) */
export const FUNGUS = {
  spawnEnergy: 0.5,
  /**
   * ① 젖은 흙(M > litterMinMoisture) 위 낙엽의 윗칸에 습도가 높을 때(> litterMinHumidity).
   * SPEC 시작값 0.004는 낙엽 수백 칸에서 하루 수십 개가 돋았다 (목표: 하루 한두 곳)
   */
  litterSpawnChance: 0.0002,
  litterMinMoisture: 0.4,
  litterMinHumidity: 128,
  /** ② 밤(daylight < nightBelow)에 양분 많고 젖은 지표. 2D(0.0001)보다 지표가 약 30배 넓어 줄였다 */
  soilSpawnChance: 0.00001,
  nightBelow: 0.1,
  soilMinNutrient: 0.35,
  soilMinMoisture: 0.45,
  /** 유지비: 흙이 마르면(M < dryMoisture) 더 쓴다 */
  upkeep: 0.0012,
  upkeepDry: 0.004,
  dryMoisture: 0.3,
  /** 흙 양분(> absorbMinNutrient)에서 흡수 */
  absorb: 0.0009,
  absorbMinNutrient: 0.2,
  /** 인접 낙엽 분해 */
  decomposeChance: 0.03,
  decomposeEnergy: 0.3,
  decomposeNutrient: 0.3,
  /** 포자: E > sporeEnergy일 때 sporeChance 확률로 ±sporeRange 안의 낙엽 더미 위에 */
  sporeEnergy: 0.7,
  sporeChance: 0.01,
  sporeRange: 8,
  sporeMinMoisture: 0.35,
  sporeCost: 0.3,
  /** 사라질 때 흙에 돌려주는 양분 */
  deathNutrient: 0.1,
} as const;
