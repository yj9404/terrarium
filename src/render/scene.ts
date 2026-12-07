/** 렌더러, 조명, 유리 상자와 받침대 (SPEC 8절). 배경 하늘은 CSS가 그린다 */
import * as THREE from 'three';
import { TOP, X } from '../sim/world';

/** 격자 좌표 → 장면 좌표 이동량. 상자 가운데가 원점에 오도록 x·z를 민다 */
export const CENTER = (X - 1) / 2;

// physically correct 조명이라 프로토타입(r128 legacy) 세기에 π를 곱해 맞춘다
const PI = Math.PI;
const HEMI = { base: 0.32 * PI, day: 0.6 * PI };
const SUN = { base: 0.12 * PI, day: 0.9 * PI };
/** 받침대: 유리 상자 밑에 깔린 나무 판 */
const BASE = { margin: 1.6, height: 1.4, color: 0x4a3627 };

export interface Stage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  /** 단면 보기에서 쓰는 자르는 면. 모든 재질이 같은 배열을 공유한다 */
  clipPlanes: THREE.Plane[];
  /** 단면을 켜고 끌 때 다시 컴파일해야 하는 재질 */
  materials: THREE.Material[];
  setDaylight(dl: number): void;
}

export function createStage(canvas: HTMLCanvasElement): Stage {
  // 배경은 투명하게 두고 페이지(CSS)가 하늘을 그린다. 하늘이 사이트 전체와 이어지게 하려는 것
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true });
  renderer.setClearColor(0x000000, 0);
  renderer.localClippingEnabled = true;

  const scene = new THREE.Scene();
  const hemi = new THREE.HemisphereLight(0xeaf3ff, 0x6b5236, HEMI.base + HEMI.day);
  const sun = new THREE.DirectionalLight(0xfff3dc, SUN.base + SUN.day);
  sun.position.set(40, 70, 25);
  scene.add(hemi, sun);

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
  scene.add(base);

  return {
    renderer,
    scene,
    clipPlanes,
    materials: [glassMat, edgeMat, baseMat],
    setDaylight(dl) {
      hemi.intensity = HEMI.base + HEMI.day * dl;
      sun.intensity = SUN.base + SUN.day * dl;
    },
  };
}
