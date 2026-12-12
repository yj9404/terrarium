/**
 * 뚜껑과 김 (화면 전용, 시뮬레이션은 바꾸지 않는다).
 * - 뚜껑: 유리 상자 입구를 덮는 유리판. 열면 +x 쪽으로 미끄러지고, 무게중심이 상자 테두리를 넘어가면 그 테두리를 축으로
 *   비스듬히 기운다. 닫으면 같은 길을 거꾸로 돌아온다 (기울기가 미끄러진 거리로 정해지므로 저절로 그렇다).
 * - 김: 뚜껑이 열린 동안 열린 틈 위로 옅은 김 입자가 천천히 올라가 흩어진다. 공기 습도가 높을수록 많고 진하다.
 * 좌표는 장면 좌표 (상자 가운데가 원점, y는 위).
 */
import * as THREE from 'three';
import { humidityLevel } from './dew';
import { GLASS } from './scene';

/** 뚜껑 판: 상자보다 조금 넓고(가장자리를 덮는다) 얇다. 손잡이는 가운데의 작은 덩어리 */
const PLATE = { margin: 0.5, thick: 0.35 };
const KNOB = { w: 3, h: 0.7, d: 1.4 };
/**
 * 여닫기: 다 열리는 데 걸리는 시간(초), 가장 멀리 미끄러지는 거리(상자 한 변의 비율), 테두리를 넘은 뒤 기우는 각(라디안).
 * 기울기는 뚜껑 가운데가 테두리를 지나 tiltSpan(한 변의 비율)만큼 더 가는 동안 0에서 tilt까지 커진다
 */
const SLIDE = { seconds: 1.3, far: 0.58, tilt: 0.12, tiltSpan: 0.08 };
/**
 * 김 입자: 최대 수, 초당 생기는 수(습도 가득·다 열림), 사는 시간(초), 올라가는 빠르기(칸/초), 크기(칸, 처음 → 끝),
 * 가장 진할 때의 불투명도. 습도가 humidFrom보다 낮으면 거의 보이지 않는다
 */
const STEAM = { max: 160, rate: 22, lifeMin: 4, lifeMax: 7.5, riseMin: 0.6, riseMax: 1.5, size0: 1.6, size1: 6, alpha: 0.3, humidFrom: 0.12 };
/** 김 색 (sRGB)과 밤 색조. 유리 결로(glass.ts)와 같은 계열 */
const STEAM_COLOR = new THREE.Color('#eef6f8');
const NIGHT_TINT = new THREE.Color('#5d7099');

const VERT = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
uniform float uHalfH;
varying float vAlpha;
#include <clipping_planes_pars_vertex>
void main() {
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  // 크기는 장면 단위. 원근이면 거리로 나누고, 직교면 화면 배율(projectionMatrix[1][1])만 곱한다
  bool persp = projectionMatrix[2][3] < -0.5;
  gl_PointSize = aSize * projectionMatrix[1][1] * uHalfH / (persp ? max(0.001, -mvPosition.z) : 1.0);
  vAlpha = aAlpha;
  #include <clipping_planes_vertex>
}
`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
varying float vAlpha;
#include <clipping_planes_pars_fragment>
void main() {
  #include <clipping_planes_fragment>
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = vAlpha * pow(max(0.0, 1.0 - r), 1.6);
  if (a < 0.003) discard;
  gl_FragColor = vec4(uColor, a);
  #include <colorspace_fragment>
}
`;

export interface Lid {
  /** 뚜껑을 열고 닫는다. instant면 움직이지 않고 바로 그 자리에 둔다 (처음 불러올 때) */
  setOpen(open: boolean, instant?: boolean): void;
  /** 시뮬레이션 공기 습도 (스냅샷 값) */
  setHumidity(h: number): void;
  /** 햇빛 (0~1): 김 밝기 */
  setDaylight(dl: number): void;
  /** 매 프레임. bufferHeight는 그리는 해상도의 세로 픽셀 수 (김 입자 크기에 쓴다) */
  update(now: number, bufferHeight: number): void;
  /** 상자 입구가 열린 폭 (칸, −x 쪽 벽부터). 닫혀 있으면 0 */
  gap(): number;
  /** 단면을 켜고 끌 때 다시 컴파일해야 하는 재질 */
  readonly materials: THREE.Material[];
}

export function createLid(scene: THREE.Scene, clipPlanes: THREE.Plane[]): Lid {
  const gw = GLASS.w;
  const top = GLASS.bottom + GLASS.h;
  const lw = gw + PLATE.margin;

  // ---------- 뚜껑 판: 상자와 같은 유리, 조금 더 짙게 ----------
  const plateMat = new THREE.MeshPhongMaterial({
    color: 0xcfe8ee,
    transparent: true,
    opacity: 0.16,
    side: THREE.DoubleSide,
    depthWrite: false,
    shininess: 90,
    clippingPlanes: clipPlanes,
  });
  const knobMat = plateMat.clone();
  knobMat.opacity = 0.32;
  knobMat.clippingPlanes = clipPlanes;
  const edgeMat = new THREE.LineBasicMaterial({ color: 0x7f9a9f, transparent: true, opacity: 0.8, clippingPlanes: clipPlanes });
  const plateGeo = new THREE.BoxGeometry(lw, PLATE.thick, lw);
  const knobGeo = new THREE.BoxGeometry(KNOB.w, KNOB.h, KNOB.d);
  const plate = new THREE.Group();
  const plateMesh = new THREE.Mesh(plateGeo, plateMat);
  plateMesh.renderOrder = 2;
  const knob = new THREE.Mesh(knobGeo, knobMat);
  knob.position.y = PLATE.thick / 2 + KNOB.h / 2;
  knob.renderOrder = 2;
  plate.add(
    plateMesh,
    new THREE.LineSegments(new THREE.EdgesGeometry(plateGeo), edgeMat),
    knob,
    new THREE.LineSegments(new THREE.EdgesGeometry(knobGeo), edgeMat),
  );
  plate.children[3].position.copy(knob.position);
  // 축: +x 쪽 상자 테두리. 판은 축에서 (미끄러진 거리 − 한 변의 절반)만큼 떨어져 있다
  const hinge = new THREE.Group();
  hinge.position.set(gw / 2, top, 0);
  hinge.add(plate);
  scene.add(hinge);

  // ---------- 김 입자 ----------
  const n = STEAM.max;
  const pos = new Float32Array(n * 3);
  const size = new Float32Array(n);
  const alpha = new Float32Array(n);
  const vel = new Float32Array(n * 3);
  const age = new Float32Array(n).fill(1);
  const life = new Float32Array(n).fill(1);
  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
  const sizeAttr = new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage);
  const alphaAttr = new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('aSize', sizeAttr);
  geo.setAttribute('aAlpha', alphaAttr);
  const color = STEAM_COLOR.clone();
  const steamMat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: { uHalfH: { value: 300 }, uColor: { value: color } },
    transparent: true,
    depthWrite: false,
    clipping: true,
    toneMapped: false,
  });
  steamMat.clippingPlanes = clipPlanes;
  const steam = new THREE.Points(geo, steamMat);
  steam.frustumCulled = false;
  steam.renderOrder = 4;
  steam.visible = false;
  scene.add(steam);

  // ---------- 상태 ----------
  let target = 0;
  /** 여닫기 진행 0~1 (시간에 비례), 화면에는 부드럽게 꺾어 쓴다 */
  let progress = 0;
  let humid = 0;
  let last = 0;
  let spawnDebt = 0;
  let live = 0;

  const smooth = (t: number) => t * t * (3 - 2 * t);
  /** 지금 미끄러진 거리 (장면 단위) */
  const slide = () => smooth(progress) * SLIDE.far * gw;

  function place(): void {
    const s = slide();
    const past = (s - gw / 2) / (SLIDE.tiltSpan * gw);
    plate.position.set(s - gw / 2, PLATE.thick / 2, 0);
    hinge.rotation.z = -SLIDE.tilt * smooth(Math.min(1, Math.max(0, past)));
  }
  place();

  /** 뚜껑 왼쪽 끝(가운데 − 판 폭의 절반)과 −x 쪽 벽 사이 */
  function gapWidth(): number {
    return Math.max(0, slide() - lw / 2 + gw / 2);
  }

  /** 열린 정도에 비례한 김의 진하기 0~1 (습도와 열린 틈) */
  function density(): number {
    const h = Math.min(1, Math.max(0, (humidityLevel(humid) - STEAM.humidFrom) / (1 - STEAM.humidFrom)));
    return h * Math.min(1, gapWidth() / (gw * 0.25));
  }

  function spawn(k: number, gap: number): void {
    pos[k * 3] = -gw / 2 + Math.random() * gap;
    pos[k * 3 + 1] = top - 0.5 + Math.random();
    pos[k * 3 + 2] = (Math.random() - 0.5) * gw * 0.95;
    const rise = STEAM.riseMin + Math.random() * (STEAM.riseMax - STEAM.riseMin);
    vel[k * 3] = (Math.random() - 0.35) * 0.35;
    vel[k * 3 + 1] = rise;
    vel[k * 3 + 2] = (Math.random() - 0.5) * 0.35;
    age[k] = 0;
    life[k] = STEAM.lifeMin + Math.random() * (STEAM.lifeMax - STEAM.lifeMin);
  }

  function moveSteam(dt: number, t: number): void {
    const gap = gapWidth();
    const d = density();
    if (gap > 0.5 && d > 0.01) spawnDebt += STEAM.rate * d * dt;
    else spawnDebt = 0;
    live = 0;
    for (let k = 0; k < n; k++) {
      if (age[k] >= life[k]) {
        if (spawnDebt >= 1) {
          spawnDebt -= 1;
          spawn(k, gap);
        } else {
          alpha[k] = 0;
          continue;
        }
      }
      age[k] += dt;
      const f = Math.min(1, age[k] / life[k]);
      // 위로 갈수록 느려지며 옆으로 천천히 흔들린다
      const slow = 1 - 0.5 * f;
      pos[k * 3] += (vel[k * 3] + Math.sin(t * 0.7 + k) * 0.25) * dt;
      pos[k * 3 + 1] += vel[k * 3 + 1] * slow * dt;
      pos[k * 3 + 2] += (vel[k * 3 + 2] + Math.cos(t * 0.6 + k * 1.7) * 0.25) * dt;
      size[k] = STEAM.size0 + (STEAM.size1 - STEAM.size0) * Math.sqrt(f);
      // 처음에 짙어졌다가 흩어지며 옅어진다. 진하기는 지금 습도·틈을 따른다 (닫으면 남은 김도 빨리 사라진다)
      const fade = Math.min(1, f / 0.15) * (1 - f) ** 1.5;
      alpha[k] = STEAM.alpha * fade * (0.25 + 0.75 * d);
      if (alpha[k] > 0.002) live++;
    }
    posAttr.needsUpdate = true;
    sizeAttr.needsUpdate = true;
    alphaAttr.needsUpdate = true;
  }

  return {
    materials: [plateMat, knobMat, edgeMat, steamMat],
    setOpen(open, instant = false) {
      target = open ? 1 : 0;
      if (instant) {
        progress = target;
        place();
      }
    },
    setHumidity(h) {
      humid = h;
    },
    setDaylight(dl) {
      const lit = Math.min(1, Math.max(0, dl / 0.5));
      color.copy(STEAM_COLOR).lerp(NIGHT_TINT, 1 - lit).multiplyScalar(0.25 + 0.75 * lit);
    },
    update(now, bufferHeight) {
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      if (progress !== target) {
        const step = dt / SLIDE.seconds;
        progress = target > progress ? Math.min(target, progress + step) : Math.max(target, progress - step);
        place();
      }
      steamMat.uniforms.uHalfH.value = bufferHeight / 2;
      if (progress === 0 && live === 0) {
        steam.visible = false;
        return;
      }
      moveSteam(dt, now / 1000);
      steam.visible = live > 0;
    },
    gap: gapWidth,
  };
}
