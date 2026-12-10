/** 렌더러, 조명, 유리 상자와 받침대 (SPEC 8절). 배경 하늘은 CSS가 그린다 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { TOP, X } from '../sim/world';
import type { QualityProfile } from './quality';

/** 격자 좌표 → 장면 좌표 이동량. 상자 가운데가 원점에 오도록 x·z를 민다 */
export const CENTER = (X - 1) / 2;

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
  /** 그림자 맵과 블룸을 켜고 끈다. 그림자를 바꾸면 장면의 재질을 다시 컴파일한다 */
  setQuality(q: QualityProfile): void;
  /** 장면을 그린다. 밤 블룸이 켜져 있으면 합성을 거친다 */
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

  const clipPlanes: THREE.Plane[] = [];

  // 유리: 반투명 상자 + 모서리 선. 내부(1..X-2) 바깥면에 딱 맞춘다
  const gw = X - 1.8;
  const gh = TOP + 0.4;
  const glassGeo = new THREE.BoxGeometry(gw, gh, gw);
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
  glass.position.y = 0.5 + gh / 2;
  glass.renderOrder = 2;
  const edgeMat = new THREE.LineBasicMaterial({
    color: 0x7f9a9f,
    transparent: true,
    opacity: 0.7,
    clippingPlanes: clipPlanes,
  });
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(glassGeo), edgeMat);
  edges.position.copy(glass.position);
  scene.add(glass, edges);

  const baseMat = new THREE.MeshLambertMaterial({ color: BASE.color, clippingPlanes: clipPlanes });
  const base = new THREE.Mesh(new THREE.BoxGeometry(gw + BASE.margin, BASE.height, gw + BASE.margin), baseMat);
  base.position.y = 0.5 - BASE.height / 2;
  base.receiveShadow = true;
  scene.add(base);

  // 밤 블룸: 처음 켤 때 만든다 (낮음·보통에서는 렌더 타깃을 잡지 않는다)
  let composer: EffectComposer | null = null;
  let bloom: UnrealBloomPass | null = null;
  let renderPass: RenderPass | null = null;
  let glowOn = false;
  let night = 0;
  const size = new THREE.Vector2();
  const lastSize = new THREE.Vector2();
  function ensureComposer(camera: THREE.Camera): { composer: EffectComposer; bloom: UnrealBloomPass } {
    renderer.getDrawingBufferSize(size);
    if (!composer || !bloom || !renderPass) {
      composer = new EffectComposer(renderer);
      renderPass = new RenderPass(scene, camera);
      // 배경을 투명하게 지워 CSS 하늘이 비치게 둔다 (블룸 합성은 알파를 블룸 밝기로 낸다)
      renderPass.clearAlpha = 0;
      bloom = new UnrealBloomPass(size.clone(), BLOOM.strength, BLOOM.radius, BLOOM.threshold);
      composer.addPass(renderPass);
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
    return { composer, bloom };
  }

  return {
    renderer,
    scene,
    clipPlanes,
    materials: [glassMat, edgeMat, baseMat],
    setDaylight(dl) {
      hemi.intensity = HEMI.base + HEMI.day * dl;
      sun.intensity = SUN.base + SUN.day * dl;
      night = nightness(dl);
    },
    setQuality(q) {
      glowOn = q.nightGlow;
      if (renderer.shadowMap.enabled === q.shadows) return;
      renderer.shadowMap.enabled = q.shadows;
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
    render(camera) {
      if (!glowOn || night <= 0) {
        renderer.render(scene, camera);
        return;
      }
      const c = ensureComposer(camera);
      c.bloom.strength = BLOOM.strength * night;
      c.composer.render();
    },
  };
}
