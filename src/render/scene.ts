/** 렌더러, 조명, 유리 상자와 받침대 (SPEC 8절). 배경 하늘은 CSS가 그린다 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { TIME } from '../sim/params';
import { TOP, X } from '../sim/world';
import { DofPass, type DofState } from './dof';
import type { QualityProfile } from './quality';

/** 격자 좌표 → 장면 좌표 이동량. 상자 가운데가 원점에 오도록 x·z를 민다 */
export const CENTER = (X - 1) / 2;
/** 유리 상자 크기 (장면 좌표): 한 변 w, 높이 h, 바닥 y. 뚜껑(lid.ts)과 결로(glass.ts)가 같은 값을 쓴다 */
export const GLASS = { w: X - 1.8, h: TOP + 0.4, bottom: 0.5 } as const;

// physically correct 조명이라 프로토타입(r128 legacy) 세기에 π를 곱해 맞춘다
const PI = Math.PI;
const HEMI = { base: 0.32 * PI, day: 0.6 * PI };
const SUN = { base: 0.12 * PI, day: 0.9 * PI };
/** 받침대: 유리 상자 밑에 깔린 나무 판 */
const BASE = { margin: 1.6, height: 1.4, color: 0x4a3627 };
/**
 * 햇빛 그림자 맵 (품질 높음). 상자 전체(가로 64, 높이 30)가 햇빛 쪽에서 본 직교 투영 안에 들어오게 잡는다.
 * 2048이면 칸 한 변에 약 20텍셀이라 도트 화면에서 계단이 보이지 않는다
 */
const SHADOW = { mapSize: 2048, half: 48, distance: 100, bias: -0.0004, normalBias: 0.04 };
/**
 * 밤 블룸 (품질 높음). 밤에도 지형은 반구광으로 0.7 안팎까지 밝아 문턱을 그보다 높게 두고,
 * 빛나는 것들은 밤에 1을 넘게 밝혀(voxels·deco의 setNightGlow) 그것만 번지게 한다
 */
const BLOOM = { strength: 0.55, radius: 0.35, threshold: 0.85 };
/** 햇빛이 이보다 약해지면 밤으로 보고 블룸을 켠다. 0이면 완전한 밤 */
const NIGHT_FROM = 0.35;

/**
 * 실사풍 (품질 보통·높음) 빛. 해는 시뮬레이션 햇빛(daylight)이 0을 넘는 동안 동(−x)에서 서(+x)로 하늘을 가로지르고,
 * 밤에는 같은 빛이 푸른 달빛이 되어 반대편에서 다시 건너간다. 지평선 가까이에서는 세기를 0으로 줄였다가 바꿔 튀지 않게 한다.
 * - tilt: 해 길이 남쪽(+z, 기본 카메라 쪽)으로 기운 정도. minElev: 지평선에서도 이만큼은 위에서 비춘다
 * - exposure: ACES 톤 매핑 노출. hemi: 반구광 배율(지형은 환경광도 받으므로 낮춘다). tint: 반구광에 하늘 색조를 섞는 정도
 */
const REAL = { tilt: 0.42, minElev: 0.07, horizonFade: 8, exposure: 1.05, hemi: 0.75, moon: 0.75, tint: 0.35 };
/** 해 색 (sRGB): 지평선 가까이 → 조금 떠오름 → 한낮. 달빛 */
const SUN_LOW = new THREE.Color('#ffae72');
const SUN_MID = new THREE.Color('#ffdcb8');
const SUN_HIGH = new THREE.Color('#fff8ef');
const MOON = new THREE.Color('#9db5e8');
/**
 * 한낮: 해가 이 높이(0~1) 사이를 지나며 0→1로 한낮이 된다. 한낮에는 노출을 drop만큼 낮추고 하늘 환경광을 noon 색으로 바꾼다.
 * 해가 낮은 아침·저녁과 밤에는 영향이 없다
 */
const NOON = { from: 0.5, to: 0.9, drop: 0.22 };
/** 하늘 환경광 그라디언트 (sRGB): 위, 지평선, 아래(땅). noon은 한낮: 지평선이 덜 하얘 흙·이끼에 흰빛이 덜 낀다 */
const SKY = {
  day: ['#a9c8e6', '#e9eef0', '#5a4a3a'],
  noon: ['#8db2db', '#c9d6dc', '#4c3e31'],
  warm: ['#6f7fa0', '#eaa97c', '#3a3028'],
  night: ['#0e1728', '#1e2b45', '#0a0908'],
} as const;
/** 환경광은 이 간격(ms)보다 자주 다시 만들지 않는다. 색이 거의 그대로면 건너뛴다 */
const ENV_INTERVAL = 1500;
const ENV_EPS = 0.01;
/** 부드러운 그림자 (PCF 반경, 그림자 맵 텍셀) */
const SOFT_SHADOW_RADIUS = 3;

/** 해가 뜨고 지는 하루 위치 (0~1): daylight의 sin 항이 −offset을 지나는 곳 */
const RISE = 1 - Math.asin(TIME.daylightOffset) / (Math.PI * 2);
const SET = 0.5 + Math.asin(TIME.daylightOffset) / (Math.PI * 2);
const DAY_LEN = SET - RISE + 1;

/** 햇빛 → 밤인 정도 (0 낮, 1 한밤) */
export const nightness = (dl: number) => Math.min(1, Math.max(0, (NIGHT_FROM - dl) / NIGHT_FROM));

export interface Stage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  /** 단면 보기에서 쓰는 자르는 면. 모든 재질이 같은 배열을 공유한다 */
  clipPlanes: THREE.Plane[];
  /** 단면을 켜고 끌 때 다시 컴파일해야 하는 재질 */
  materials: THREE.Material[];
  setDaylight(dl: number): void;
  /** 실사풍: 시각(틱, 소수 가능)에 맞춰 해·달 자리와 색, 하늘 환경광을 바꾼다. 복셀 화면에서는 아무 일도 하지 않는다 */
  setTime(tick: number): void;
  /** 실사풍 빛(ACES 톤 매핑, 움직이는 해, 하늘 환경광)을 켜고 끈다. 끄면 지금까지의 복셀 빛으로 돌아간다 */
  setRealistic(on: boolean): void;
  /** 그림자 맵과 블룸을 켜고 끈다. 그림자를 바꾸면 장면의 재질을 다시 컴파일한다 */
  setQuality(q: QualityProfile): void;
  /** 눈높이 시점의 피사계 심도. null이면 끈다 */
  setDof(dof: DofState | null): void;
  /** 장면을 그린다. 밤 블룸이나 피사계 심도가 켜져 있으면 합성을 거친다 */
  render(camera: THREE.Camera): void;
}

export function createStage(canvas: HTMLCanvasElement): Stage {
  // 배경은 투명하게 두고 페이지(CSS)가 하늘을 그린다. 하늘이 사이트 전체와 이어지게 하려는 것
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true });
  renderer.setClearColor(0x000000, 0);
  renderer.localClippingEnabled = true;
  renderer.shadowMap.type = THREE.BasicShadowMap;

  const scene = new THREE.Scene();
  const hemi = new THREE.HemisphereLight(0xeaf3ff, 0x6b5236, HEMI.base + HEMI.day);
  const sun = new THREE.DirectionalLight(0xfff3dc, SUN.base + SUN.day);
  sun.position.set(40, 70, 25).setLength(SHADOW.distance);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -SHADOW.half;
  sc.right = sc.top = SHADOW.half;
  sc.near = SHADOW.distance - SHADOW.half * 1.5;
  sc.far = SHADOW.distance + SHADOW.half * 1.5;
  sc.updateProjectionMatrix();
  sun.shadow.mapSize.set(SHADOW.mapSize, SHADOW.mapSize);
  sun.shadow.bias = SHADOW.bias;
  sun.shadow.normalBias = SHADOW.normalBias;
  // 그림자는 상자 가운데 위쪽(높이 절반)을 겨눈다
  sun.target.position.set(0, TOP / 2, 0);
  sun.position.add(sun.target.position);
  scene.add(hemi, sun, sun.target);
  const fixedSun = sun.position.clone();
  const hemiSky = hemi.color.clone();
  const hemiGround = hemi.groundColor.clone();
  const sunColor = sun.color.clone();

  const clipPlanes: THREE.Plane[] = [];

  // 유리: 반투명 상자 + 모서리 선. 내부(1..X-2) 바깥면에 딱 맞춘다.
  // 윗면은 비워 두고 따로 그린 뚜껑(lid.ts)이 덮는다. 모서리 선은 윗면 테두리(상자 입구)까지 그대로 그린다
  const gw = GLASS.w;
  const gh = GLASS.h;
  const glassGeo = new THREE.BoxGeometry(gw, gh, gw);
  const boxEdges = new THREE.EdgesGeometry(glassGeo);
  // BoxGeometry 면 순서: +x, −x, +y, −y, +z, −z (면마다 인덱스 6개). +y(윗면)를 뺀다
  const fullIndex = glassGeo.getIndex()!.array;
  glassGeo.setIndex([...Array.from(fullIndex.slice(0, 12)), ...Array.from(fullIndex.slice(18))]);
  glassGeo.clearGroups();
  const glassMat = new THREE.MeshPhongMaterial({
    color: 0xcfe8ee,
    transparent: true,
    opacity: 0.12,
    side: THREE.DoubleSide,
    depthWrite: false,
    shininess: 90,
    clippingPlanes: clipPlanes,
  });
  const glass = new THREE.Mesh(glassGeo, glassMat);
  glass.position.y = GLASS.bottom + gh / 2;
  glass.renderOrder = 2;
  const edgeMat = new THREE.LineBasicMaterial({
    color: 0x7f9a9f,
    transparent: true,
    opacity: 0.7,
    clippingPlanes: clipPlanes,
  });
  const edges = new THREE.LineSegments(boxEdges, edgeMat);
  edges.position.copy(glass.position);
  scene.add(glass, edges);

  const baseMat = new THREE.MeshLambertMaterial({ color: BASE.color, clippingPlanes: clipPlanes });
  const base = new THREE.Mesh(new THREE.BoxGeometry(gw + BASE.margin, BASE.height, gw + BASE.margin), baseMat);
  base.position.y = 0.5 - BASE.height / 2;
  base.receiveShadow = true;
  scene.add(base);

  // 밤 블룸·피사계 심도: 처음 켤 때 만든다 (켜지 않으면 렌더 타깃을 잡지 않는다).
  // 피사계 심도가 장면 깊이를 읽도록 합성 버퍼에 깊이 텍스처를 붙인다 (캔버스처럼 MSAA는 쓰지 않는다)
  let composer: EffectComposer | null = null;
  let bloom: UnrealBloomPass | null = null;
  let renderPass: RenderPass | null = null;
  let dofPass: DofPass | null = null;
  let dof: DofState | null = null;
  let glowOn = false;
  let night = 0;
  const size = new THREE.Vector2();
  const lastSize = new THREE.Vector2();
  function ensureComposer(camera: THREE.Camera): { composer: EffectComposer; bloom: UnrealBloomPass; dof: DofPass } {
    renderer.getDrawingBufferSize(size);
    if (!composer || !bloom || !renderPass || !dofPass) {
      const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType });
      target.depthTexture = new THREE.DepthTexture(size.x, size.y);
      composer = new EffectComposer(renderer, target);
      renderPass = new RenderPass(scene, camera);
      // 배경을 투명하게 지워 CSS 하늘이 비치게 둔다 (블룸 합성은 알파를 블룸 밝기로 낸다)
      renderPass.clearAlpha = 0;
      bloom = new UnrealBloomPass(size.clone(), BLOOM.strength, BLOOM.radius, BLOOM.threshold);
      dofPass = new DofPass();
      composer.addPass(renderPass);
      composer.addPass(dofPass);
      composer.addPass(bloom);
      composer.addPass(new OutputPass());
      lastSize.set(0, 0);
    }
    // 도트 배율로 그리는 크기가 바뀌면 합성 버퍼도 맞춘다
    if (!size.equals(lastSize)) {
      composer.setPixelRatio(1);
      composer.setSize(size.x, size.y);
      lastSize.copy(size);
    }
    renderPass.camera = camera;
    return { composer, bloom, dof: dofPass };
  }

  // ---------- 실사풍 빛: 해 길, 하늘 환경광 ----------
  let realistic = false;
  let daylightNow = 0;
  /** 해(달) 세기 배율: 지평선 가까이에서 0으로 줄어든다 */
  let lightFade = 1;
  let pmrem: THREE.PMREMGenerator | null = null;
  let envTarget: THREE.WebGLRenderTarget | null = null;
  let envAt = -Infinity;
  const envScene = new THREE.Scene();
  const envGeo = new THREE.SphereGeometry(10, 32, 16);
  envGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(envGeo.getAttribute('position').count * 3), 3));
  envScene.add(new THREE.Mesh(envGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const sky = SKY.day.map(() => new THREE.Color());
  const builtSky = SKY.day.map(() => new THREE.Color(-1, -1, -1));
  const palette = (k: keyof typeof SKY) => SKY[k].map((h) => new THREE.Color(h));
  const SKY_DAY = palette('day');
  const SKY_NOON = palette('noon');
  /** 한낮인 정도 (0~1, NOON) */
  let noon = 0;
  const SKY_WARM = palette('warm');
  const SKY_NIGHT = palette('night');
  const tmp = new THREE.Color();
  const dir = new THREE.Vector3();

  function rebuildEnv(): void {
    const pos = envGeo.getAttribute('position');
    const col = envGeo.getAttribute('color') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / 10;
      tmp.copy(y > 0 ? sky[0] : sky[2]).lerp(sky[1], 1 - Math.abs(y));
      col.setXYZ(i, tmp.r, tmp.g, tmp.b);
    }
    col.needsUpdate = true;
    pmrem ??= new THREE.PMREMGenerator(renderer);
    const next = pmrem.fromScene(envScene, 0.04);
    scene.environment = next.texture;
    envTarget?.dispose();
    envTarget = next;
    sky.forEach((c, k) => builtSky[k].copy(c));
  }

  /** out = base에 color의 색조(가장 밝은 채널을 1로 맞춘 색)를 REAL.tint만큼 섞은 것 */
  function tint(out: THREE.Color, base: THREE.Color, color: THREE.Color): void {
    const m = Math.max(color.r, color.g, color.b, 1e-4);
    out.copy(base).lerp(color.multiplyScalar(1 / m), REAL.tint);
  }

  /** 하루 위치 p(0~1)의 빛 방향과 낮인지. 낮은 해, 밤은 달이 각자의 길(0~1)을 건넌다 */
  function lightPath(p: number): { day: boolean; t: number } {
    const a = (((p - RISE) % 1) + 1) % 1;
    return a < DAY_LEN ? { day: true, t: a / DAY_LEN } : { day: false, t: (a - DAY_LEN) / (1 - DAY_LEN) };
  }

  function placeSun(tick: number): void {
    const { day, t } = lightPath((((tick % TIME.dayTicks) + TIME.dayTicks) % TIME.dayTicks) / TIME.dayTicks);
    const arc = Math.PI * t;
    const elev = Math.sin(arc);
    dir.set(-Math.cos(arc), Math.max(REAL.minElev, elev), day ? REAL.tilt : -REAL.tilt).normalize();
    sun.position.copy(sun.target.position).addScaledVector(dir, SHADOW.distance);
    lightFade = Math.min(1, Math.min(t, 1 - t) * REAL.horizonFade);
    if (day) {
      if (elev < 0.35) sun.color.copy(SUN_LOW).lerp(SUN_MID, elev / 0.35);
      else sun.color.copy(SUN_MID).lerp(SUN_HIGH, Math.min(1, (elev - 0.35) / 0.35));
    } else sun.color.copy(MOON);
    // 하늘: 해가 낮을수록 따뜻한 색, 햇빛이 없으면 밤하늘
    const warm = day ? 1 - THREE.MathUtils.smoothstep(elev, 0.15, 0.6) : 0;
    const lit = THREE.MathUtils.smoothstep(daylightNow, 0, 0.5);
    noon = day ? THREE.MathUtils.smoothstep(elev, NOON.from, NOON.to) : 0;
    for (let k = 0; k < 3; k++) sky[k].copy(SKY_DAY[k]).lerp(SKY_NOON[k], noon).lerp(SKY_WARM[k], warm).lerp(SKY_NIGHT[k], 1 - lit);
    // 반구광은 색조만 하늘을 따른다 (밝기는 세기로 정한다). 하늘색을 그대로 쓰면 밤·새벽에 밝기가 두 번 깎여 새까매진다
    tint(hemi.color, hemiSky, tmp.copy(sky[0]).lerp(sky[1], 0.5));
    tint(hemi.groundColor, hemiGround, tmp.copy(sky[2]));
  }

  function applyIntensity(): void {
    const dl = daylightNow;
    if (!realistic) {
      hemi.intensity = HEMI.base + HEMI.day * dl;
      sun.intensity = SUN.base + SUN.day * dl;
      return;
    }
    hemi.intensity = (HEMI.base + HEMI.day * dl) * REAL.hemi;
    sun.intensity = (dl > 0 ? SUN.base + SUN.day * dl : SUN.base * REAL.moon) * lightFade;
    renderer.toneMappingExposure = REAL.exposure * (1 - NOON.drop * noon);
  }

  return {
    renderer,
    scene,
    clipPlanes,
    materials: [glassMat, edgeMat, baseMat],
    setDaylight(dl) {
      daylightNow = dl;
      applyIntensity();
      night = nightness(dl);
    },
    setTime(tick) {
      if (!realistic) return;
      placeSun(tick);
      applyIntensity();
      const now = performance.now();
      if (now - envAt < ENV_INTERVAL) return;
      const moved = sky.some((c, k) => Math.abs(c.r - builtSky[k].r) + Math.abs(c.g - builtSky[k].g) + Math.abs(c.b - builtSky[k].b) > ENV_EPS);
      if (!moved) return;
      envAt = now;
      rebuildEnv();
    },
    setRealistic(on) {
      if (on === realistic) return;
      realistic = on;
      renderer.toneMapping = on ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
      renderer.toneMappingExposure = on ? REAL.exposure : 1;
      if (on) {
        envAt = -Infinity;
        builtSky.forEach((c) => c.setRGB(-1, -1, -1));
        return;
      }
      scene.environment = null;
      envTarget?.dispose();
      envTarget = null;
      sun.position.copy(fixedSun);
      sun.color.copy(sunColor);
      hemi.color.copy(hemiSky);
      hemi.groundColor.copy(hemiGround);
      lightFade = 1;
      applyIntensity();
    },
    setQuality(q) {
      glowOn = q.nightGlow;
      // 실사풍 그림자는 부드럽게(PCF), 복셀 화면은 칸 경계가 또렷하게(Basic)
      const type = realistic ? THREE.PCFShadowMap : THREE.BasicShadowMap;
      sun.shadow.radius = realistic ? SOFT_SHADOW_RADIUS : 1;
      if (renderer.shadowMap.enabled === q.shadows && (!q.shadows || renderer.shadowMap.type === type)) return;
      renderer.shadowMap.enabled = q.shadows;
      renderer.shadowMap.type = type;
      sun.castShadow = q.shadows;
      // 그림자 맵을 켜고 끄면 받는 쪽 셰이더가 바뀐다. 단면 보기에서 잘려 나간 쪽은 그림자도 드리우지 않게 한다
      scene.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        for (const mat of Array.isArray(m) ? m : m ? [m] : []) {
          if (mat.clippingPlanes) mat.clipShadows = true;
          mat.needsUpdate = true;
        }
      });
    },
    setDof(d) {
      dof = d && d.amount > 0.001 ? d : null;
    },
    render(camera) {
      const glow = glowOn && night > 0;
      if (!glow && !dof) {
        renderer.render(scene, camera);
        return;
      }
      const c = ensureComposer(camera);
      c.bloom.enabled = glow;
      c.bloom.strength = BLOOM.strength * night;
      if (dof) c.dof.set(dof, camera);
      else c.dof.enabled = false;
      c.composer.render();
    },
  };
}
