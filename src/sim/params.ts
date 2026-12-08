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
  /**
   * 웅덩이: 중심, 반지름, 가운데 물 깊이.
   * 수면은 둘레에서 가장 낮은 지표 높이이고, 바닥은 그 높이에서 depth만큼 판다.
   * 예전에는 비탈 지형에서 바로 5칸을 파고 수면을 8로 고정해, 둘레 최저(5)로 첫날 넘쳤다.
   * depth 3이면 물은 약 270칸으로 예전(287칸)과 비슷하다
   */
  pond: { x: 44, z: 20, radius: 9.5, depth: 3 },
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
  /** 생물 처음 수 (2D 수를 넓이 비율로 늘린 값). 거미는 spidersMin~spidersMin+spidersExtra */
  bugs: 30,
  spidersMin: 2,
  spidersExtra: 1,
  snails: 6,
  worms: 12,
  /** 생물을 놓을 때 벽에서 띄우는 칸 수 */
  critterMargin: 4,
  /** 지렁이는 지표에서 이 범위 깊이에 놓는다 */
  wormDepthMin: 2,
  wormDepthMax: 7,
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
  /**
   * 줄기: SPEC 0.0015에서는 60일 동안 풀이 시드 2·4에서 약 2배로 는다(맨흙에 새 풀이 서서).
   * 0.0018은 증가를 1.5배로 줄이지만 시드 1에서 쥐며느리·거미가 사라지고, 0.002는 풀이 거의 사라진다.
   * 잎 유지비(0.0045·0.0055)와 줄기 높이 제한(5+5)도 증가를 막지 못해 SPEC 값을 둔다.
   * 풀 수는 싹틀 자리 간격(SEEDS.spacing)으로 막는다
   */
  upkeepStem: 0.0015,
  /** 잎: SPEC 시작값 0.0025, 3D 프로토타입 0.0035. 생물이 낙엽을 치우면 풀이 늘어 3D 값을 쓴다 */
  upkeepLeaf: 0.0035,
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
  /**
   * 씨앗은 잎 아래에서 수평 ±seedRange 칸 안 무작위 열로 떨어진다(바람).
   * 0(바로 아래)이면 거의 다 부모 줄기 둘레(SEEDS.spacing)에 떨어져 싹트지 못해 풀이 60일에 130~330으로 줄고
   * 이끼·쥐며느리·거미가 크게 출렁여 2/5 시드에서 사라졌다. 2 이상이면 둘레 밖으로 번져 풀이 계속 늘었다
   * (2: 60일에 약 2배, 6: 5000칸 넘게 상자를 채움)
   */
  seedRange: 1,
  /** 붙은 줄기의 E가 stemShareBelow보다 낮으면 share만큼 넘긴다 */
  share: 0.2,
  stemShareBelow: 0.8,
} as const;

/** 씨앗 (SPEC 4절) */
export const SEEDS = {
  /**
   * 젖은 흙(M > minMoisture) 위에서 틱마다 이 확률로 줄기가 된다.
   * SPEC 시작값 0.004면 수명 안에 99%가 싹터 줄기가 계속 늘었다.
   * 생물이 낙엽을 치워 씨앗이 흙에 더 많이 닿으므로 0.0001(수명 안에 약 10%)로 낮췄다.
   * 쥐며느리가 이끼를 줄이자 맨흙이 늘어 풀이 계속 늘었다(뒤 10일 +28~35%). 0.00003(약 3%)으로 낮췄다
   */
  germinateChance: 0.00003,
  minMoisture: 0.2,
  /**
   * 수평 반경 spacing 칸(위아래 spacingV 칸) 안에 다른 줄기가 있으면 싹트지 않는다.
   * 맨흙이 늘 때마다 새 풀이 서서 풀이 끝없이 늘던 것을 막는다(60일 뒤 20일 +9~44% → 아래 balance 참고)
   */
  spacing: 4,
  spacingV: 2,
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

/**
 * 생물 공통 (SPEC 6절). 이동: 진행 방향으로 한 칸, 막히면 한 칸 위로, 아니면 방향을 바꾼다.
 * 상한은 2D 값에 처음 수와 같은 넓이 비율(×2.5)을 곱했다.
 */
export const CRITTER = {
  /** 틱마다 무작위로 방향을 바꿀 확률 */
  turnChance: 0.03,
} as const;

/**
 * 쥐며느리. 수가 상한이 아니라 이끼(먹이)와 거미(포식)로 오르내리도록 맞춘 값이다.
 * - SPEC의 흙 보충(e += 0.0005)은 없앴다: 먹이와 상관없이 버티게 해 늘 상한에 붙어 있었다
 * - 대사 0.001 → 0.0015, 이끼 한 칸 0.35 → 0.15: 하루 이끼 약 6칸이 필요해 이끼가 실제로 준다
 * - 이끼는 e < 1.2(예전 1)일 때 10%(예전 8%) 확률로 먹는다
 * - 피난처 두 가지가 없으면 이끼가 3~6일 만에 사라지고 다시 돌아오지 않았다:
 *   냄새로는 낙엽만 찾고(이끼는 지나가다 만날 때만), 어린 이끼(e ≤ 0.85)는 먹지 않는다
 */
export const BUG = {
  moveChance: 0.3,
  metabolism: 0.0015,
  startEnergy: 1,
  maxEnergy: 2,
  /** 먹이: 낙엽 우선, 배가 덜 찼으면(e < hungry) 이끼·잎 */
  litterGain: 0.3,
  litterNutrient: 0.12,
  hungry: 1.2,
  mossChance: 0.1,
  mossGain: 0.15,
  /** 이 에너지 이하의 어린 이끼는 먹지 않는다 */
  mossMinEnergy: 0.85,
  leafChance: 0.03,
  leafGain: 0.2,
  /** 배고프면(e < sniffBelow) ±sniffRange 안의 낙엽 쪽으로 튼다 */
  sniffBelow: 1.6,
  sniffRange: 8,
  /** 마른 흙 위에서는 에너지를 더 잃는다 */
  dryMoisture: 0.12,
  dryPenalty: 0.0015,
  breedEnergy: 1.3,
  breedAge: 600,
  childEnergy: 0.5,
  breedCost: 0.7,
  /** 안전장치일 뿐, 평소에는 닿지 않는다 (M4 350의 2배) */
  cap: 700,
  lifeMin: 5000,
  lifeSpread: 3000,
} as const;

export const SPIDER = {
  moveChance: 0.5,
  /** SPEC 0.0009면 배부른 거미가 4일을 굶고도 버텨 쥐며느리가 줄어도 거미 수가 그대로였다 */
  metabolism: 0.0015,
  startEnergy: 1.1,
  maxEnergy: 2.2,
  /** e < huntBelow일 때만 huntRange(맨해튼) 안 가장 가까운 쥐며느리를 쫓는다 */
  huntBelow: 1.2,
  huntRange: 15,
  catchChance: 0.15,
  catchGain: 0.55,
  /** 길이 막히면 이만큼 사냥을 쉬고 돌아간다 (끼임 방지) */
  blockedRest: 60,
  breedEnergy: 1.5,
  breedAge: 2500,
  /** 쥐며느리가 거미 수 × 이 값보다 많을 때만 번식 */
  /** SPEC 10이면 쥐며느리 300마리에 거미 30마리까지 늘어 상한에 붙었다 */
  breedPreyRatio: 20,
  childEnergy: 0.7,
  breedCost: 0.75,
  /** 안전장치 (M4 15의 2배). 평소에는 breedPreyRatio가 쥐며느리 수에 맞춰 묶는다 */
  cap: 30,
  lifeMin: 14000,
  lifeSpread: 6000,
} as const;

export const SNAIL = {
  /** 밤(daylight < nightBelow)이거나 습할 때(습도 > humidMin) 더 자주 움직인다 */
  moveChance: 0.03,
  moveChanceActive: 0.14,
  nightBelow: 0.15,
  humidMin: 300,
  metabolism: 0.0005,
  startEnergy: 1,
  maxEnergy: 2,
  /**
   * e < eatBelow일 때 eatChance 확률로 버섯·낙엽·잎, e < mossBelow면 다 자란 이끼(e > mossMinEnergy)도.
   * SPEC 이끼 조건 e < 0.8이면 이끼가 남아도 굶어 30일 안에 3/5 시드에서 전멸해 1.3으로 완화했다.
   * 어린 이끼를 남기는 건 쥐며느리와 같은 피난처 규칙이다
   */
  eatBelow: 1.3,
  eatChance: 0.05,
  fungusGain: 0.4,
  foodGain: 0.25,
  mossBelow: 1.3,
  mossMinEnergy: 0.85,
  sniffBelow: 1.3,
  sniffRange: 8,
  dryMoisture: 0.15,
  dryPenalty: 0.001,
  /** SPEC 1.5면 거의 번식하지 못하고 처음 개체가 수명(20~30일)으로 함께 죽었다 */
  breedEnergy: 1.3,
  breedAge: 2000,
  /**
   * 수평 반경 crowdRadius 칸 안에 다른 달팽이가 crowdMax 마리 이상이면 번식하지 않는다.
   * 달팽이는 넓게 흩어져 있어 crowdMax 1로도 둘레가 빈 개체가 늘 있고, 그런 개체는 조건이 맞는 틱에 바로
   * 새끼를 쳐 상한 50에 붙었다. 그래서 조건이 맞아도 틱마다 breedChance 확률로만 번식한다
   */
  crowdRadius: 6,
  crowdMax: 1,
  breedChance: 0.0005,
  childEnergy: 0.6,
  breedCost: 0.7,
  cap: 50,
  lifeMin: 12000,
  lifeSpread: 6000,
} as const;

export const WORM = {
  moveChance: 0.15,
  /** 배고프면(e < hungry) upChance 확률로 지표 쪽으로 */
  hungry: 1,
  upChance: 0.3,
  metabolism: 0.0006,
  metabolismDry: 0.0016,
  dryMoisture: 0.15,
  startEnergy: 0.9,
  maxEnergy: 2,
  /** 바로 위 낙엽을 먹는다 */
  eatBelow: 1.4,
  eatChance: 0.1,
  litterGain: 0.3,
  litterNutrient: 0.25,
  soilMinNutrient: 0.1,
  /**
   * 흙에서는 e < soilGainBelow일 때만 얻는다. 1.2(번식 조건 1.4 아래)면 낙엽을 먹어야만 번식해
   * 처음 개체가 함께 늙어 60일 안에 2/5 시드에서 사라졌다
   */
  soilGainBelow: 1.5,
  /**
   * SPEC 시작값 0.0004는 대사(0.0006)보다 작아, 낙엽을 자주 만나는 2D와 달리
   * 3D에서는 10~18일 만에 모두 굶어 죽었다. 양분 있는 흙에서는 버틸 수 있게 올렸다
   */
  soilGain: 0.0007,
  soilNutrientUse: 0.0003,
  breedEnergy: 1.4,
  breedAge: 1500,
  /**
   * 달팽이와 같은 자리다툼 규칙. 흙 에너지만으로 번식 조건에 닿게 하면(soilGainBelow > breedEnergy)
   * 번식 비용·흙 이득을 바꿔도 낙엽 덕에 곧 상한 40에 붙어서 번식 확률을 같이 둔다
   */
  crowdRadius: 6,
  crowdMax: 1,
  breedChance: 0.0003,
  childEnergy: 0.6,
  breedCost: 0.7,
  cap: 40,
  lifeMin: 15000,
  lifeSpread: 8000,
  /** 죽으면 그 칸 흙 양분 += */
  deathNutrient: 0.2,
} as const;

/** 집계 기록과 관찰 일지 (SPEC 2절 8단계, 11절) */
export const JOURNAL = {
  /** 개체 수를 남기는 간격 */
  sampleTicks: 30,
  /** 남겨 두는 기록 수: 하루 20개 × 15일 (화면 추이는 최근 12일) */
  maxSamples: 300,
  /** 남겨 두는 일지 사건 수 */
  maxEvents: 200,
} as const;

/** 개입 도구 (SPEC 9절). 누른 칸 둘레에 놓는다 */
export const TOOLS = {
  /** 물방울: 누른 곳 위 공중에 이만큼 물 칸을 흩뿌린다 */
  waterDrops: 8,
  waterSpread: 2,
  waterHeight: 3,
  /** 씨앗 수 */
  seeds: 3,
  /** 이끼: 누른 곳 둘레 이 반경 안의 맨흙 지표에 */
  mossRadius: 1,
  mossEnergy: 0.6,
  /** 지렁이는 지표에서 이 깊이에 넣는다 */
  wormDepth: 2,
} as const;

/** 저장과 따라잡기 (SPEC 10절) */
export const SAVE = {
  /** 자리 비운 1분마다 따라잡는 틱 수 (하루) */
  ticksPerAwayMinute: 600,
  /** 따라잡는 최대 날 수. 빨리 감기로 보여 주므로 기다릴 만한 길이로 둔다 (i5 노트북 브라우저: 빨리 감기 약 60초, 건너뛰기 약 47초) */
  maxCatchUpDays: 7,
} as const;
