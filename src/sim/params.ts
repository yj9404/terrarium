/**
 * 밸런스 상수 모음. 규칙 파일에는 숫자를 직접 쓰지 않고 여기 이름을 붙여 둔다.
 * 출처: docs/SPEC.md (프로토타입에서 검증한 시작값).
 */

/** 시간과 햇빛 (SPEC 1절) */
export const TIME = {
  /** 하루 틱 수 */
  dayTicks: 600,
  /** 1× 속도의 초당 틱 수 (하루 600틱 ÷ 5 = 2분). 화면 쪽 빠르기만 정하고 규칙·밸런스에는 쓰이지 않는다 */
  ticksPerSecond: 5,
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
  /** 클로버는 이끼처럼 지표를 덮는 낮은 잎, 꽃은 줄기 끝의 꽃잎 */
  shadeClover: 0.2,
  shadeFlower: 0.5,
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

/**
 * 초기 배치 (SPEC 1절 "초기 지형", SPEC-v2 5절 "빈 상자에서 시작").
 * 새 상자는 흙·돌·웅덩이·점토와 낙엽 조금만 있는 황무지다. 이끼 몇 곳, 막 싹튼 풀 몇 포기, 다육 몇 포기와
 * 쥐며느리·지렁이 몇 마리로 시작하고, 고사리·클로버·달팽이·거미는 흙 속 포자·씨앗·알(BANK)에서 조건이 맞으면 나온다.
 * 6단계 전의 무성한 시작(이끼 30%, 줄기 14, 낙엽 120, 고사리 16, 다육 12, 클로버 12덩이, 쥐며느리 30·거미 2~3·달팽이 6·지렁이 12)은
 * 10~20일 안에 이 상태에 가까워지는 것이 목표다
 */
export const INITIAL = {
  soilMoisture: 0.54,
  soilNutrientMin: 0.25,
  soilNutrientMax: 0.4,
  /** 이끼 포자가 앉은 곳 수와 한 곳의 반지름 (원 안의 맨흙 지표를 덮는다) */
  mossSpots: 6,
  mossSpotRadius: 0,
  mossEnergy: 0.6,
  /** 새 상자는 이 날수 동안 이끼가 멀리(MOSS_SPREAD.sporeRange) 포자를 날리지 않는다 */
  mossSporeDays: 8,
  /** 처음부터 싹튼 풀(줄기 한 칸) 수. 새 상자는 없이 시작해 흙 속 풀 씨앗(BANK.grassDays)이 며칠에 걸쳐 싹튼다 */
  sprouts: 0,
  sproutEnergy: 0.7,
  litterCount: 40,
  /** 풀·낙엽·다육을 놓을 때 벽에서 띄우는 칸 수 */
  stemMargin: 4,
  litterMargin: 3,
  /** 다육: 높은(마른) 땅에 몇 포기 */
  succulents: 4,
  succMinHeight: 11,
  newPlantEnergy: 1,
  /** 생물 처음 수. 달팽이·거미는 흙 속 알에서 깨어난다 (BANK) */
  bugs: 8,
  worms: 6,
  /** 생물을 놓을 때 벽에서 띄우는 칸 수 */
  critterMargin: 4,
  /** 지렁이는 지표에서 이 범위 깊이에 놓는다 */
  wormDepthMin: 2,
  wormDepthMax: 7,
  /** 시작 공기 습도 */
  humidity: 20,
} as const;

/**
 * 흙 속 포자·씨앗·알 (SPEC-v2 5절, bank.ts): 새 상자에만 있다. 그 종이 하나도 없고 먹이·자리가 맞으면 나온다
 * (처음에도, 다시 모두 사라진 뒤에도). 조건은 JOURNAL.sampleTicks마다 본다. 이전 형식 저장에는 없어서 이어 돌리는 상자에는
 * 아무 일도 없다. 흙 속 알이 있는 종은 휴면 알(DORMANT)을 치지 않는다: 60일 × 시드 10에서 거미가 쥐며느리 바닥마다 굶어
 * 8개 시드가 한 번 이상 전멸했고, 3~5일 뒤 깨어나는 휴면 알로는 50~60일차 시드-날의 16%가 거미 0이었다
 */
export const BANK = {
  /** 이끼가 이 칸 수를 넘으면 달팽이 알이 깨어난다 */
  snailMoss: 400,
  snails: 4,
  /** 쥐며느리가 이 수를 넘으면 거미 알이 깨어난다. 30이면 이끼가 늦게 퍼지는 새 상자에서 쥐며느리가 늦게 늘어 20일차에 겨우 걸쳤다 */
  spiderBugs: 20,
  spiders: 4,
  /** 깨어나는 거미 수(spiders)와 에너지: 가득 찬 에너지로 깨어나 사냥감을 찾을 시간을 번다. 3마리면 4마리가 되기까지 열흘 걸린 시드가 있었다 */
  spiderEnergy: 2.2,
  /**
   * 고사리 포자: fernFromDay일차부터, 고사리가 fernFew포기보다 적을 때 해 뜰 녘마다 잎 그늘이 알맞은
   * (fernMinLight < L/햇빛 < fernSpotLight) 젖은(M > FERN.minMoisture) 흙 지표(맨흙이나 이끼)를 찾는다. fernMinSpots열 이상이면
   * 그중 무작위로 ferns곳까지 돋는다 (이끼 칸이면 이끼를 밀어낸다). 그늘이 넓어지는 만큼 며칠에 걸쳐 늘어난다.
   * - 시드 1에서 줄기 한 대의 옅은 그늘에 한 포기만 돋으면 닷새 만에 타 죽었다
   * - 그늘 30열을 기다렸다 16포기를 한꺼번에 두면 2일차에 60일 평균을 넘었다 (풀이 사흘 만에 다 자라 그늘을 만든다)
   * - 고사리는 스스로 느리게 퍼져, 시드 8에서 4포기만 돋자 20일 동안 4~5포기에 머물렀다. 정착 기준(10포기)만큼은 흙 속 포자가 채운다
   */
  fernFromDay: 8,
  fernMinLight: 0.15,
  fernSpotLight: 0.65,
  fernMinSpots: 3,
  ferns: 16,
  fernFew: 10,
  /**
   * 이끼가 이 칸 수를 넘으면 클로버 씨앗이 해 드는 맨흙 몇 곳에서 싹튼다. 쥐며느리가 많을 때 막아 두면
   * 시드 10에서 58일차 급증(581마리)에 다 먹힌 뒤 다시 싹트지 못했다
   */
  cloverMoss: 250,
  cloverPatches: 4,
  cloverRadius: 2,
  cloverAttempts: 200,
  /**
   * 흙 속 풀 씨앗: 새 상자의 grassDays일차까지 grassEvery일마다 해 뜰 녘에 한 포기가 젖은 흙 지표에서 싹튼다 (다른 줄기와
   * SEEDS.spacing 간격, 웅덩이에서 TERRAIN.pondStemClear 떨어져서). 처음 싹(INITIAL.sprouts)과 합쳐 풀 자리 수가 정해진다:
   * 처음에 12포기를 한꺼번에 두면 사흘 만에 다 자라 2~3일차에 60일 평균의 70%를 넘었다.
   * 21일차까지 10포기를 뿌리면 이끼가 늦게 덮는 동안 맨흙에서 씨앗이 더 싹터 풀이 25~45일차에 500~680칸(전 400칸 안팎)까지
   * 올랐다가 줄어, 시드 1·5의 풀 뒤 20일 변화가 −26%·−34%였다.
   * 다 자란 풀 한 포기가 80~100칸이고 60일 평균이 250~380칸이라 처음 싹(INITIAL.sprouts) 2포기만으로도 5일차에 70%에 닿았다
   */
  grassDays: 15,
  grassEvery: 2,
  grassAttempts: 300,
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

/**
 * 고사리 (SPEC-v2 1절): 그늘의 식물. 빛 반응은 L 0.2~0.5에서 1, 0.5~0.7에서 0으로 줄고,
 * L > burnFrom이면 (L − burnFrom)/(1 − burnFrom) × burn만큼 에너지가 깎인다(잎 탐).
 * 하루 평균 빛 반응(햇빛 곡선 적분): 땡볕 −0.23, 잎 한 장 그늘(L ×0.64) +0.31, 두 장(×0.41) +0.53.
 * 에너지 상한(1) 때문에 아침·저녁에 채운 에너지를 한낮(햇빛 > 0.7, 약 250틱)에 잃는 하루 주기가 된다.
 * 단일 개체 계산(양분 0.3, 아침 E 1): burn 0.002면 땡볕에서 한낮 최저 E 0.2로 겨우 버티고, 잎 그늘에서는 0.85 아래로
 * 내려가지 않는다. 0.003이면 땡볕에서 하루 남짓에 죽는다. 상자는 아침에 열리고 첫날엔 잎 그늘이 없어
 * 처음 둔 고사리가 버티려면 땡볕 한낮을 넘겨야 한다(유지비가 SPEC 잎 값 0.0025면 첫날 한낮에 모두 죽었다)
 */
export const FERN = {
  /** 광합성 gain = 빛 반응 × eff × PLANT.photoRate × (nutrientBase + nu) */
  eff: 0.6,
  lowLight: 0.2,
  highLight: 0.5,
  zeroLight: 0.7,
  burnFrom: 0.7,
  burn: 0.002,
  /** 뿌리 흙 수분이 이 값 이하면 광합성하지 못한다. SPEC 시작값 0.35는 지표 어디나(0.39~0.56) 넘어 0.45로 */
  minMoisture: 0.45,
  upkeep: 0.0015,
  /** 포자: E > PLANT.growEnergy일 때 PLANT.growChance 확률로 ±sporeRange 안의 그늘진(L/햇빛 < sporeMaxLight) 젖은 지표에 */
  sporeRange: 8,
  sporeMaxLight: 0.7,
  /** 햇빛이 이보다 약하면(밤) 그늘인지 알 수 없어 포자를 날리지 않는다 */
  sporeMinDaylight: 0.3,
  sporeEnergy: 0.4,
  sporeCost: 0.4,
} as const;

/**
 * 다육 (SPEC-v2 1절): 마른 땅의 식물. 유지비·물 사용량이 다른 식물의 1/4이고 아주 마른 흙에서도 광합성한다.
 * 흙이 젖어 있으면(M > rotMoisture) 틱마다 rot만큼 썩는다: 다 찬 포기(E 1)도 약 하루면 낙엽이 된다.
 * SPEC은 "M > 0.7이 하루 이상"이지만 닫힌 상자 지표는 0.39~0.56에 머물러 0.7은 비가 떨어진 칸에서만 잠깐 넘는다.
 * 낮은 땅(0.5 이상)을 젖은 곳으로 본다
 */
export const SUCC = {
  eff: 0.2,
  /** 이 수분까지 광합성이 비례해서 줄어든다 (다른 식물은 PLANT.dryMoisture 0.2) */
  dryMoisture: 0.05,
  upkeep: 0.0005,
  transpiration: 0.0125,
  rotMoisture: 0.5,
  rot: 0.002,
  /**
   * 새끼 포기: E > PLANT.growEnergy일 때 틱마다 이 확률로, 수평 ±childRange 안 마른 지표에.
   * 다육은 마른 땅에서 늘 에너지가 차 있어 0.002면 이틀마다 두 배로 늘었다(7일에 13 → 99)
   */
  childChance: 0.0004,
  childRange: 2,
  childEnergy: 0.4,
  childCost: 0.4,
  /** 자리 둘레 수평 반경 crowdRadius 안에 다육이 crowdMax 포기 이상이면 새끼를 두지 않는다 */
  crowdRadius: 2,
  crowdMax: 2,
} as const;

/**
 * 클로버 (SPEC-v2 1절): 이끼처럼 지표를 덮지만 빛을 더 바란다. 빛 반응 (L/fullLight)², L ≥ fullLight면 1.
 * 하루 평균 빛 반응: 땡볕 0.49(이끼 0.46), 잎 한 장 그늘 0.43(0.30), 두 장 0.19(0.19).
 * eff를 이끼와 같은 0.6으로 두면 급증 뒤 몇 칸만 남아 이끼에 자리를 다 내주고 60일 안에 5시드 모두 사라졌다.
 * 해 드는 곳에서 이끼보다 빨리 차오르고(eff 0.9), 번진 직후의 이끼(E 0.3~0.45)를 차지할 수 있어야(takeMossBelow 0.5)
 * 이끼와 함께 오르내린다
 */
export const CLOVER = {
  eff: 0.9,
  fullLight: 0.6,
  upkeep: 0.0025,
  /** 질소 고정: 틱마다 아래 흙 양분 += */
  nitrogen: 0.00004,
  childEnergy: 0.45,
  parentCost: 0.45,
  /** 이 에너지보다 낮은 이끼 칸을 차지할 수 있다 */
  takeMossBelow: 0.5,
  /** 옆으로 못 번지면 이 확률로 ±sporeRange 안의 햇빛 드는(L/햇빛 > sporeMinLight) 맨흙 지표에 */
  sporeChance: 0.05,
  sporeRange: 10,
  sporeMinLight: 0.8,
  sporeMinMoisture: 0.25,
  sporeEnergy: 0.4,
  sporeCost: 0.4,
} as const;

/**
 * 꽃 (SPEC-v2 1절): 다 자란(높이 제한에 닿은) 줄기 끝 칸이 에너지·양분·빛이 넉넉하면 틱마다 낮은 확률로 꽃이 된다.
 * 줄기 칸에는 나이가 없어 "일정 나이"를 높이 제한 도달과 확률로 대신한다.
 * 꽃 칸의 에너지는 남은 개화 일수다. 다 피면 씨앗을 떨구고 시들어 사라진다 (flower.ts)
 */
export const FLOWER = {
  minEnergy: 0.8,
  minNutrient: 0.3,
  minLight: 0.5,
  /**
   * 풀은 자리 간격(SEEDS.spacing) 때문에 줄기 기둥이 15개 안팎이라 꽃이 필 수 있는 끝 칸도 그만큼이다.
   * 0.0005면 하루 1송이 남짓 피어 꽃이 0~1송이였다
   */
  chance: 0.002,
  bloomDaysMin: 2,
  bloomDaysSpread: 1,
  seedsMin: 3,
  seedsSpread: 3,
  /** 씨앗은 꽃 아래 수평 ±seedRange 칸 안에 떨어진다 */
  seedRange: 2,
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
  /**
   * 물 위에 놓인 생물(떨어졌거나 서 있던 칸에 물이 참)은 다른 일을 하지 않고 물가로 헤엄친다 (common.ts).
   * 물가는 이 반경(가로·세로 칸) 안에서 찾고, 없으면 보던 방향으로 헤엄친다
   */
  shoreRange: 8,
  /** 물 위에서 틱마다 한 칸 헤엄칠 확률. 반경 8 끝의 물가도 약 30틱이면 닿는다 */
  swimChance: 0.5,
  /** 물 위에 이만큼(약 1/3일) 이어서 있으면 죽어 낙엽이 된다 */
  drownTicks: 200,
} as const;

/**
 * 갇힘 (쥐며느리·달팽이): 평소에는 흙·돌 벽을 타지 않고, 갇혔을 때만 타서 빠져나온다.
 * 기준 자리에서 수평(맨해튼)으로 reach칸 안에 ticks틱 넘게 머물면서 그동안 tries번 넘게 움직이려 했으면 갇힌 것이다.
 * (tries: 달팽이는 평소 3% 확률로만 움직여, 그냥 쉬는 것과 막힌 것을 가르려면 시도 횟수를 봐야 한다)
 * 갇힌 높이보다 rise칸 위에 올라서면 빠져나온 것이다 (한 칸 턱은 평소에도 오르므로 갇힘은 두 칸 이상 벽이다)
 */
export const TRAP = {
  ticks: 200,
  /** 물 위(헤엄)에서는 이만큼이면 갇힌 것이다. 물 위에서는 CRITTER.drownTicks(200)면 죽으므로 그 절반에 판정한다 */
  wetTicks: 100,
  tries: 20,
  reach: 2,
  rise: 2,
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
  /**
   * 새끼를 친 뒤 다시 치지 못하는 틱 (2.5일). 첫 7일 최고치 300 이하가 목표:
   * 쿨다운이 없으면 처음 낙엽 120장을 먹고 3~4일 만에 상한 700까지 늘어 클로버를 다 먹었다.
   * 첫 7일 최고치(시드 1~5): 0틱 700 ×5, 600틱 617~700, 1200틱 231~313, 1500틱 158~271, 1800틱 137~158
   */
  breedCooldown: 1500,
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
  /** 처음 배치하는 거미의 에너지. 가득 채워 쥐며느리가 늘기 전 초반에 굶어 죽지 않게 한다 */
  initialEnergy: 2.2,
  /** e < huntBelow일 때만 huntRange(맨해튼) 안 가장 가까운 쥐며느리를 쫓는다 */
  huntBelow: 1.2,
  huntRange: 15,
  /**
   * 붙잡을 확률 = catchChance × n² / (n² + densityHalf²). n은 그 쥐며느리 둘레 수평 반경 densityRadius 안 쥐며느리 수(자신 포함).
   * 쥐며느리가 드물면 급격히 낮아진다(n=1이면 1/17, 2면 1/5, 4면 1/2, 8이면 0.8배). 쥐며느리가 바닥일 때 거미가
   * 마지막 몇 마리까지 잡아 둘 다 끊기던 것을 막는다 (M9 시드 4: 30일차 쥐며느리 2, 거미 20)
   */
  catchChance: 0.15,
  densityRadius: 6,
  densityHalf: 4,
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

/**
 * 도감의 희귀 변이와 장식 개체 (SPEC-v2 2절). 장식 개체는 먹이사슬에 끼지 않고, 무작위는 판정마다 따로 둔 world.codexRng만 쓴다.
 * "비"는 결로로 맺힌 물방울 수. 닫힌 상자의 밤 하나에 38~88개, 하루에 1,066~3,174개 맺힌다 (시드 1, 60일)
 */
export const CODEX = {
  /** 희귀: 출생·개화·돋음마다의 확률 */
  whiteBug: 1 / 500,
  /**
   * SPEC 초안 1/300·1/200·1/150은 60일 동안의 달팽이 출생(약 100)·개화(약 90)·버섯 돋음(약 25)에 비해 드물어
   * 금빛 달팽이·빛나는 버섯이 5시드 모두에서 한 번도 안 나왔다
   */
  goldSnail: 1 / 100,
  blueFlower: 1 / 150,
  glowMushroom: 1 / 20,
  /** 반딧불이: 밤 물방울이 이만큼 이상인 밤이 nights번 이어지고 이끼가 minMoss칸 이상이면 그다음 밤에 나온다 */
  humidNightRain: 60,
  fireflyNights: 3,
  fireflyMinMoss: 1000,
  fireflyCount: 8,
  /**
   * 반딧불이가 나온 밤에 그중 한 마리가 오로라 반딧불이일 확률. 반딧불이 밤이 90일에 26~54번이라
   * SPEC 1/50이면 3시드였다 (전설 목표: 90일 × 5시드에서 1~2시드)
   */
  auroraChance: 1 / 120,
  /** 나비: 꽃이 minFlowers송이 이상인 채로 holdTicks가 지나면 나와 stayTicks 동안 머문다 */
  butterflyFlowers: 5,
  butterflyHoldTicks: 600,
  butterflyStayTicks: 600,
  /**
   * 유리날개 나비: 어제 물방울이 이만큼 이상이면 "비가 많이 내린 다음 날". 그날 나오는 나비가 이 확률로 유리날개.
   * 기준은 90일 × 5시드 450일의 하루 물방울 상위 10% (중앙 2,146 · 상위 25% 2,463 · 최대 3,182)
   */
  heavyRain: 2844,
  /** 비 많은 다음 날 나오는 나비는 90일에 시드마다 2~9마리. 1/30이면 1시드, 1/8이면 4시드, 1/15면 2시드 (90일 × 5시드) */
  glasswingChance: 1 / 15,
  /** 거대 버섯: 하루 물방울이 이만큼 이상인 날이 days일 이어지면 낙엽 더미(지표 낙엽 칸 둘레 3×3×3에 낙엽 minLitter칸 이상) 위에 */
  humidDayRain: 2300,
  giantDays: 5,
  giantMinLitter: 3,
  /** 무지갯빛 달팽이: 금빛 달팽이가 이 나이(일)를 넘기면 */
  rainbowSnailDays: 20,
  /**
   * 백발 거미: 이 나이(일)를 넘기는 순간 이 확률로. 처음 거미가 배부르게 시작하면서 30일을 넘기는 거미가 시드마다 나와
   * 확률 없이는 5시드 모두에서 나타났다
   */
  silverSpiderDays: 30,
  silverSpiderChance: 1 / 6,
  /** 웅덩이 개구리: 웅덩이 물이 pondCells칸 이상인 날이 pondDays일 이어지고 쥐며느리가 minBugs마리 이상이면 */
  frogPondCells: 200,
  frogPondDays: 20,
  frogMinBugs: 200,
  /**
   * 조건이 맞은 날마다 이 확률로 나타난다. 조건만으로는 5시드 모두 20여 일째에 나타났다.
   * 조건이 맞는 날이 90일에 32~70일이라 1/30이면 60일 안에 3시드였다
   */
  frogChance: 1 / 80,
  /** 개구리 자리: 이웃 열 수면과의 높이 차가 이만큼 안인 마른 지표 */
  frogEdgeDrop: 2,
  /** 돌 속 화석: 이 날 이후 하루마다 이 확률로 드러난 돌 칸 하나에 */
  fossilAfterDay: 40,
  fossilChance: 1 / 1000,
  /**
   * 균형의 정원: 꽃·버섯을 뺀 기본 9종을 모두 본 날이 이만큼 이어지고, 그 기간 안에 꽃과 버섯도 각각 한 번 이상
   * 봤으면 상자 위에 작은 무지개. 11종을 날마다 보는 조건은 버섯이 90일 중 67~76일 없어 이어지는 날이 길어야 8일이었다
   */
  gardenDays: 30,
  /**
   * 조건이 맞은 날마다 이 확률로 뜬다. 조건은 5시드 모두 30일째부터 90일까지 끊기지 않아(61일)
   * 확률 없이는 모두 31일째에 떴다. 1/100이면 90일 안에 시드마다 약 45%
   */
  gardenChance: 1 / 100,
  /** 장식 개체 자리를 찾는 시도 수 */
  attempts: 300,
} as const;

/**
 * 휴면 알 (SPEC-v2 3절): 걷는 생물 4종 중 한 종이 0마리가 되면 delayDaysMin~+spread일 뒤 습한 지표에서
 * countMin~+spread마리가 깨어난다. 사용자가 넣은 개체도 같은 종이라, 넣으면 기다리던 알은 없어진다
 */
export const DORMANT = {
  delayDaysMin: 3,
  delayDaysSpread: 2,
  countMin: 2,
  /** rng.int(countSpread)를 더한다: 2~3마리 */
  countSpread: 2,
  /** 지표 흙 수분이 이 이상인 열에서만 깨어난다 (닫힌 상자 낮은 땅 0.50~0.54, 언덕 0.41~0.45) */
  minMoisture: 0.48,
  /** 한 틱에 자리를 찾는 시도 수. 못 찾으면 다음 틱에 다시 찾는다 */
  attempts: 200,
  /** 지렁이는 지표 아래 이 깊이에 깨어난다 */
  wormDepth: 2,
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
  /**
   * 잎·꽃은 배고플 때(e < leafBelow)만 먹는다. 버섯·낙엽은 eatBelow 그대로.
   * 언제나 먹게 두면 시드 1에서 달팽이가 10 → 32마리로 느는 동안 풀이 528 → 232칸으로 줄었다 (뒤 20일 −30%)
   */
  leafBelow: 0.8,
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
  /**
   * 번식 조건이 맞은 틱마다의 확률.
   * M11에서 처음 거미를 배부르게 시작하자 0.0005로는 달팽이가 상한 80% 이상인 날이 22%가 되어 0.0004로 낮췄다
   * (0.0003도 목표는 맞지만 풀 뒤 20일 변화가 +17%까지 벌어졌다)
   */
  breedChance: 0.0004,
  /**
   * 새끼를 친 뒤 다시 치지 못하는 틱 (8일, 쥐며느리와 같은 방식). 갇힌 달팽이가 벽을 타고 살아 나오게 되자
   * 상한 50 근처에 붙는 날이 늘어(시드 1~10 중 3개만 목표 통과) 넣었다. 60일차 달팽이 37~48 → 23~36.
   * 8000이면 달팽이 14~24로 줄지만 클로버·꽃 목표가 한 시드씩 나빠졌다
   */
  breedCooldown: 4800,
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
