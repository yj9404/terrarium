/**
 * 카메라와 조작 (SPEC 8절): 회전·이동·확대(OrbitControls), 90° 스냅, 아이소메트릭/원근 전환,
 * 도트 배율, 단면 보기, 개체 따라가기(SPEC-v2 3절).
 *
 * 입력 (OrbitControls 기본 배치): 마우스는 왼쪽 끌기 회전, 오른쪽 끌기나 Shift(Ctrl·⌘)+왼쪽 끌기 이동, 휠 확대·축소.
 * 터치는 한 손가락 회전, 두 손가락은 한 제스처에서 끌면 이동, 벌리고 오므리면 확대·축소.
 *
 * 회전 중심(pivot):
 * - 이동: 화면을 끄는 만큼 중심과 카메라를 같이 옮긴다 (OrbitControls가 옮긴 만큼을 syncPan이 중심에 더한다).
 * - 확대: 커서·손가락(두 손가락 가운데) 아래 지점을 찾아(setAim) 그 지점이 화면에서 제자리에 있도록 중심과 카메라를
 *   같은 프레임에 옮긴다 (지도 앱처럼). 확대는 중심을 기준으로 한 닮음이라, 닮음 중심을 그 지점으로 바꾸는 이동이다.
 * - 축소: 중심이 상자 가운데(home)로 돌아간다. 축소한 정도에 비례해 끝까지 축소하면 정확히 가운데다.
 * - 가운데로(recenter, 빈 곳 두 번 누르기): 중심이 상자 가운데로 부드럽게 돌아간다. 배율은 그대로다.
 * - 중심은 상자 안을 벗어나지 않는다. 회전은 늘 지금 중심을 기준으로 한다.
 * 따라가는 동안에는 중심이 개체이고, 놓으면 따라가기 전 중심과 배율로 부드럽게 돌아온다.
 *
 * 눈높이(eyelevel.ts): 켜 있는 동안 카메라와 입력은 그쪽이 맡는다. 원래 시점은 그대로 멈춰 두었다가(따라가기는 계속) 끄면 그 자리로 돌아온다.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TOP, X, Z } from '../sim/world';
import type { DofState } from './dof';
import { createEyeLevel, type Pose } from './eyelevel';

export type Projection = 'iso' | 'persp';
/** 0 = 도트 효과 끄기 (기기 해상도로 그림). 1은 CSS 픽셀 하나가 도트 하나 (고해상도 화면에서는 기기 픽셀 2~3개) */
export type PixelScale = 0 | 1 | 2 | 3 | 4;

/** 직교 카메라가 줌 1일 때 화면 세로로 담는 칸 수의 절반 */
const ORTHO_HALF = 46;
const FOV = 32;
/** 등각(직교) 시점과 눈높이를 오갈 때 쓰는 좁은 화각: 직교에 가깝게 보이는 원근 카메라 자리로 바꿔 잇는다 */
const ORTHO_AS_FOV = 12;
const TAN_HALF_FOV = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
/** 아이소메트릭처럼 보이도록 대각선(45° + k·90°)에 스냅한다 */
const SNAP_BASE = Math.PI / 4;
const QUARTER = Math.PI / 2;
/** 스냅 회전: 프레임마다 남은 각도의 이만큼 돈다 */
const SNAP_EASE = 0.18;
const SNAP_DONE = 0.0015;
const MAX_DEVICE_RATIO = 2;
/** 끌어서 돌리는 감도 (OrbitControls 기본값 1의 절반). 마우스·터치 모두 이 값을 쓴다 */
const ROTATE_SPEED = 0.5;
/** 단면 축을 바꾸기 전에 두 축 성분이 이만큼은 벌어져야 한다 */
const CUT_HYSTERESIS = 0.08;
const UP = new THREE.Vector3(0, 1, 0);
/** 따라가기: 프레임마다 개체까지 남은 거리의 이만큼 다가간다 */
const FOLLOW_EASE = 0.15;
/** 따라가기를 시작하면 이 배율(직교 줌)·거리(원근)까지 확대한다. 이미 더 가까우면 그대로 둔다 */
const FOLLOW_ZOOM = 4;
const FOLLOW_DISTANCE = 45;
/** 확대는 시작하고 이 프레임 수 동안만 한다. 그 뒤 사용자가 휠로 바꾼 배율은 건드리지 않는다.
 * 놓은 뒤 따라가기 전 배율로 되돌릴 때도 같은 프레임 수만 쓴다 */
const FOLLOW_ZOOM_FRAMES = 40;
/** 가운데로 돌아올 때 남은 거리가 이보다 작으면 딱 맞춘다 */
const HOME_DONE = 0.01;
/** 회전 중심이 머무를 수 있는 곳: 상자 안쪽 칸 (장면 좌표) */
const BOUNDS = new THREE.Box3(new THREE.Vector3(-(X - 2) / 2, 0.5, -(Z - 2) / 2), new THREE.Vector3((X - 2) / 2, TOP + 0.5, (Z - 2) / 2));

export interface CutPlane {
  nx: number;
  nz: number;
}

export interface ViewControls {
  readonly camera: THREE.Camera;
  setProjection(p: Projection): void;
  setPixelScale(s: PixelScale): void;
  /** dir 1 = 왼쪽(반시계), -1 = 오른쪽(시계) */
  snap(dir: 1 | -1): void;
  setCut(on: boolean): void;
  /** 단면이 켜져 있으면 자르는 면의 수평 법선 */
  cutPlane(): CutPlane | null;
  /** 매 프레임 호출. 단면이 움직여 복셀을 다시 만들어야 하면 true */
  update(): boolean;
  /** 화면 가운데(회전 중심) 칸 한 변이 그리는 해상도로 몇 픽셀인지. 세부 모델 LOD에 쓴다 */
  cellPixels(): number;
  /**
   * 따라가기: 개체 위치(장면 좌표)를 매 프레임 주면 회전 중심을 그쪽으로 옮겨 화면 가운데에 두고, 처음에는 확대한다.
   * null이면 그만 따라가고 중심을 상자 가운데로, 배율을 따라가기 전으로 부드럽게 돌린다. start는 새 개체를 따라가기 시작할 때 true
   */
  follow(p: THREE.Vector3 | null, start?: boolean): void;
  /** 캔버스를 다른 창(PiP)으로 옮겼을 때처럼 크기를 다시 맞춘다 */
  resize(): void;
  /** 개발용(bench): 지금 중심을 기준으로 카메라를 방위각 a(라디안, +z 쪽이 0, +x 쪽이 π/2)로 바로 돌린다 */
  setAzimuth(a: number): void;
  /** 확대할 때 다가갈 지점을 찾는 함수: 화면 좌표(client) → 장면 좌표, 못 찾으면 null */
  setAim(aim: (clientX: number, clientY: number) => THREE.Vector3 | null): void;
  /** 눈높이 시점을 켜고 끈다. 끄면 원래 시점으로 부드럽게 돌아간다 */
  setEyeLevel(on: boolean): void;
  /** 눈높이 시점에 들어와 있다 (돌아가는 중은 아니다) */
  eyeLevel(): boolean;
  /** 눈높이에서 발밑 높이를 재는 함수: 장면 (x, z) → 지표·수면 높이 (장면 y), 모르면 NaN */
  setGround(fn: (x: number, z: number) => number): void;
  /** 눈높이 시점의 초점 (오가는 동안 amount가 0~1). 눈높이가 아니면 null. mode는 품질에 따라 부르는 쪽이 고른다 */
  focus(): Omit<DofState, 'mode'> | null;
  /** 회전 중심을 상자 가운데로 부드럽게 돌린다 (배율은 그대로). 따라가는 중이거나 눈높이면 아무 일도 하지 않는다 */
  recenter(): void;
}

export function createControls(
  renderer: THREE.WebGLRenderer,
  container: HTMLElement,
  clipPlanes: THREE.Plane[],
  materials: THREE.Material[],
  // 상자 가운데 축 위, 높이(0~31)의 가운데보다 조금 아래를 본다. 아래 조작부에 가리지 않게 상자가 살짝 위에 놓인다
  home = new THREE.Vector3(0, 12, 0),
): ViewControls {
  const canvas = renderer.domElement;
  const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, -600, 600);
  const persp = new THREE.PerspectiveCamera(FOV, 1, 1, 800);
  ortho.position.set(100, 82, 100).add(home);
  persp.position.copy(ortho.position);

  let camera: THREE.OrthographicCamera | THREE.PerspectiveCamera = ortho;
  /**
   * 확대 지점 아래 지점 (확대 직전 카메라로 찾는다). OrbitControls는 휠·두 손가락 이벤트 안에서 곧바로 배율을 바꾸므로
   * 그보다 먼저 받는 리스너(휠은 캡처 단계, 손가락은 캔버스 — OrbitControls는 document에서 받는다)에서 찾아 두고,
   * 배율이 바뀐 직후(orbit 'change')에 zoomPivot으로 맞춘다
   */
  let anchor: THREE.Vector3 | null = null;
  /** 마지막으로 본 배율. orbit 'change'에서 이것과 다르면 사용자가 바꾼 것이다 */
  let lastZoom = 0;
  let orbit = makeOrbit(home);
  let pixelScale: PixelScale = 2;
  let snapTarget: number | null = null;
  const followAt = new THREE.Vector3();
  let following = false;
  let zoomFrames = 0;
  /** 따라가기 전 배율(직교 줌 또는 원근 거리). 놓으면 이리로 돌아온다. 따라가지 않았으면 null */
  let homeZoom: number | null = null;
  let unzoomFrames = 0;
  /** 따라가지 않을 때의 회전 중심 */
  const pivot = home.clone();
  /**
   * 이 파일이 아는 orbit.target 자리. 이 파일이 중심을 옮길 때는 같이 옮기고, 이것과 달라진 만큼은
   * OrbitControls가 화면 이동(pan)으로 옮긴 것이다 (syncPan)
   */
  const known = home.clone();
  function findAnchor(x: number, y: number): void {
    anchor = null;
    if (!aim || !orbit.enabled || following) return;
    camera.updateMatrixWorld();
    anchor = aim(x, y);
  }
  let aim: ((clientX: number, clientY: number) => THREE.Vector3 | null) | null = null;
  const touches = new Map<number, { x: number; y: number }>();
  canvas.addEventListener(
    'wheel',
    (e) => findAnchor(e.clientX, e.clientY),
    { passive: true, capture: true },
  );
  /**
   * 두 손가락 확대 중: 두 번째 손가락이 닿을 때 가운데 아래 지점을 한 번만 찾아 손을 뗄 때까지 쓴다.
   * pointermove는 손가락마다 따로 와서, 한 손가락만 옮겨진 순간의 가운데로 매번 다시 찾으면 그 어긋남이 쌓여 지점이 밀린다
   */
  let pinching = false;
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size !== 2) return;
    const [a, b] = [...touches.values()];
    findAnchor((a.x + b.x) / 2, (a.y + b.y) / 2);
    pinching = true;
  });
  const lift = (e: PointerEvent) => {
    touches.delete(e.pointerId);
    if (pinching && touches.size < 2) {
      pinching = false;
      anchor = null;
    }
  };
  canvas.addEventListener('pointerup', lift);
  canvas.addEventListener('pointercancel', lift);

  const eye = createEyeLevel(canvas);

  const clip = new THREE.Plane(new THREE.Vector3(1, 0, 0), 0);
  let cutOn = false;
  const lastNormal = new THREE.Vector2(NaN, NaN);

  function makeOrbit(at: THREE.Vector3): OrbitControls {
    const c = new OrbitControls(camera, canvas);
    c.target.copy(at);
    // 끌어서 옮기기는 OrbitControls에 맡기고(화면 평면으로) 옮긴 만큼을 syncPan이 회전 중심에 반영한다.
    // 커서 쪽 확대는 여기서 한다 (zoomPivot: 실제 지표 지점 기준)
    c.enablePan = true;
    c.screenSpacePanning = true;
    c.zoomToCursor = false;
    c.enableDamping = true;
    c.dampingFactor = 0.12;
    c.rotateSpeed = ROTATE_SPEED;
    c.minPolarAngle = 0.15;
    c.maxPolarAngle = Math.PI / 2 + 0.2;
    c.minDistance = 30;
    c.maxDistance = 320;
    c.minZoom = 0.6;
    c.maxZoom = 8;
    // 사용자가 직접 끌면 진행 중인 스냅은 멈춘다
    c.addEventListener('start', () => (snapTarget = null));
    c.update();
    // 휠·두 손가락으로 배율이 바뀌었다 (OrbitControls가 이벤트 안에서 바로 바꾼다): 확대 지점이 제자리에 있게 중심을 옮긴다.
    // 처음 맞추는 update 뒤에 붙인다
    c.addEventListener('change', () => {
      syncPan();
      const z = zoomLevel();
      if (z === lastZoom) return;
      // 카메라를 바꿔(lastZoom 0) 비교할 배율이 없으면 기억만 한다
      if (lastZoom > 0) zoomPivot(lastZoom, z, anchor);
      lastZoom = z;
      if (!pinching) anchor = null;
    });
    return c;
  }

  function resize(): void {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h) return;
    if (pixelScale === 0) {
      // PiP 창으로 옮겨 가 있으면 그 창의 배율을 쓴다
      renderer.setPixelRatio(Math.min(MAX_DEVICE_RATIO, (canvas.ownerDocument.defaultView ?? window).devicePixelRatio || 1));
      renderer.setSize(w, h, false);
    } else {
      renderer.setPixelRatio(1);
      renderer.setSize(Math.max(1, Math.floor(w / pixelScale)), Math.max(1, Math.floor(h / pixelScale)), false);
    }
    canvas.style.imageRendering = pixelScale === 0 ? 'auto' : 'pixelated';
    const aspect = w / h;
    // 세로 화면에서도 상자 폭이 잘리지 않게 좁은 쪽 기준으로 맞춘다
    const half = aspect < 1 ? ORTHO_HALF / aspect : ORTHO_HALF;
    ortho.left = -half * aspect;
    ortho.right = half * aspect;
    ortho.top = half;
    ortho.bottom = -half;
    ortho.updateProjectionMatrix();
    persp.aspect = aspect;
    persp.updateProjectionMatrix();
    eye.resize(aspect);
  }
  new ResizeObserver(resize).observe(container);
  resize();

  function updateClip(): boolean {
    const v = camera.position.clone().sub(orbit.target);
    v.y = 0;
    if (v.lengthSq() < 1e-6) v.set(1, 0, 0);
    // 면을 가장 가까운 축 방향으로 맞춘다. 대각선으로 자르면 칸이 계단식으로 잘려 줄무늬가 생기고,
    // 축에 맞추면 칸 경계(원점)에서 깔끔하게 잘린다. 두 축이 비슷할 땐 이전 축을 유지해 깜빡임을 막는다
    const ax = Math.abs(v.x);
    const az = Math.abs(v.z);
    const wasX = lastNormal.x !== 0 && !Number.isNaN(lastNormal.x);
    const useX = Math.abs(ax - az) < CUT_HYSTERESIS ? wasX : ax > az;
    // 카메라 쪽 절반을 자른다: 법선을 카메라 반대쪽으로 두면 카메라 쪽이 음수가 되어 잘린다
    const nx = useX ? -Math.sign(v.x) : 0;
    const nz = useX ? 0 : -Math.sign(v.z);
    clip.normal.set(nx, 0, nz);
    clip.constant = 0;
    const moved = nx !== lastNormal.x || nz !== lastNormal.y;
    if (moved) lastNormal.set(nx, nz);
    return moved;
  }

  const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

  function stepSnap(): void {
    if (snapTarget === null) return;
    const delta = wrap(snapTarget - orbit.getAzimuthalAngle());
    const a = Math.abs(delta) < SNAP_DONE ? delta : delta * SNAP_EASE;
    const offset = camera.position.clone().sub(orbit.target).applyAxisAngle(UP, a);
    camera.position.copy(orbit.target).add(offset);
    if (Math.abs(delta) < SNAP_DONE) snapTarget = null;
  }

  /** 지금 배율: 직교면 줌, 원근이면 중심까지 거리 */
  const zoomLevel = () => (camera === ortho ? ortho.zoom : camera.position.distanceTo(orbit.target));
  /** 배율을 to 쪽으로 한 걸음. closerOnly면 to가 지금보다 확대일 때만 움직인다 */
  function easeZoom(to: number, closerOnly: boolean): void {
    if (camera === ortho) {
      if (closerOnly && ortho.zoom >= to) return;
      ortho.zoom += (to - ortho.zoom) * FOLLOW_EASE;
      ortho.updateProjectionMatrix();
    } else {
      const offset = camera.position.clone().sub(orbit.target);
      const d = offset.length();
      if (closerOnly && d <= to) return;
      camera.position.copy(orbit.target).add(offset.setLength(d + (to - d) * FOLLOW_EASE));
    }
  }

  const panMove = new THREE.Vector3();
  const panClamp = new THREE.Vector3();
  /**
   * OrbitControls가 화면 이동으로 옮긴 중심을 받아들인다: 상자 밖으로 나가지 않게 막고(카메라도 같은 만큼 되돌린다),
   * 따라가지 않으면 옮긴 만큼 회전 중심(pivot)도 옮긴다. 이동은 이벤트 안과 감속(damping) 중 매 프레임에 일어난다
   */
  function syncPan(): void {
    const t = orbit.target;
    if (t.equals(known)) return;
    BOUNDS.clampPoint(t, panClamp);
    if (!panClamp.equals(t)) {
      camera.position.add(panMove.copy(panClamp).sub(t));
      t.copy(panClamp);
    }
    panMove.copy(t).sub(known);
    known.copy(t);
    if (following) return;
    pivot.add(panMove);
    BOUNDS.clampPoint(pivot, pivot);
  }

  const shift = new THREE.Vector3();
  /** 중심을 따라가는 개체 쪽으로, 따라가지 않으면 회전 중심(pivot)으로 옮긴다. 카메라도 같이 옮겨 보는 방향은 그대로다 */
  function stepFollow(): void {
    const goal = following ? followAt : pivot;
    shift.copy(goal).sub(orbit.target);
    // 가운데에 거의 다 왔으면 남은 만큼 한 번에 옮긴다
    if (following || shift.lengthSq() >= HOME_DONE * HOME_DONE) shift.multiplyScalar(FOLLOW_EASE);
    orbit.target.add(shift);
    camera.position.add(shift);
    known.add(shift);
    if (following && zoomFrames > 0) {
      zoomFrames--;
      easeZoom(camera === ortho ? FOLLOW_ZOOM : FOLLOW_DISTANCE, true);
    }
    if (!following && unzoomFrames > 0 && homeZoom !== null) {
      unzoomFrames--;
      easeZoom(homeZoom, false);
      if (unzoomFrames === 0) homeZoom = null;
    }
  }

  const zoomShift = new THREE.Vector3();
  /**
   * 사용자가 바꾼 배율(z0 → z1)에 맞춰 회전 중심을 옮긴다.
   * 확대면 확대 전 확대 지점 아래에 있던 지점 p가 화면 그 자리에 남도록 중심과 카메라를 (p − 중심) × (1 − 1/비율)만큼 바로 옮긴다.
   * (직교는 화면 배율, 원근은 중심 쪽 거리 줄이기라 둘 다 중심을 기준으로 한 닮음이다. 이 이동을 더하면 닮음 중심이 p가 된다)
   * 축소면 가운데 쪽으로 (가장 축소한 배율까지 남은 몫에 비례해 줄인다. 이쪽은 중심이 부드럽게 따라간다)
   */
  function zoomPivot(z0: number, z1: number, p: THREE.Vector3 | null): void {
    if (Math.abs(z1 - z0) < 1e-6 || following || zoomFrames > 0 || unzoomFrames > 0) return;
    const isOrtho = camera === ortho;
    // closer: 확대 비율 (> 1이면 확대)
    const closer = isOrtho ? z1 / z0 : z0 / z1;
    if (closer > 1) {
      if (!p) return;
      zoomShift.copy(p).sub(orbit.target).multiplyScalar(1 - 1 / closer).add(orbit.target);
      BOUNDS.clampPoint(zoomShift, zoomShift);
      zoomShift.sub(orbit.target);
      orbit.target.add(zoomShift);
      camera.position.add(zoomShift);
      known.add(zoomShift);
      camera.updateMatrixWorld();
      pivot.copy(orbit.target);
      return;
    } else {
      const far = isOrtho ? orbit.minZoom : orbit.maxDistance;
      const left0 = Math.abs(z0 - far);
      const k = left0 < 1e-6 ? 0 : THREE.MathUtils.clamp(Math.abs(z1 - far) / left0, 0, 1);
      pivot.sub(home).multiplyScalar(k).add(home);
    }
    BOUNDS.clampPoint(pivot, pivot);
  }

  /** 원래 시점 카메라 자리를 원근 카메라 자리로: 직교면 좁은 화각으로 화면에 같은 크기가 되는 거리까지 물린다 */
  const overview: Pose = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), fov: FOV };
  function overviewPose(): Pose {
    overview.quaternion.copy(camera.quaternion);
    if (camera === persp) {
      overview.position.copy(persp.position);
      overview.fov = FOV;
      return overview;
    }
    const half = ortho.top / ortho.zoom;
    const dist = half / Math.tan(THREE.MathUtils.degToRad(ORTHO_AS_FOV / 2));
    overview.position.copy(ortho.position).sub(orbit.target).setLength(dist).add(orbit.target);
    overview.fov = ORTHO_AS_FOV;
    return overview;
  }
  const focusNdc = new THREE.Vector3();

  return {
    get camera() {
      return eye.active() ? eye.camera : camera;
    },
    setProjection(p) {
      const next = p === 'iso' ? ortho : persp;
      if (next === camera) return;
      // 화면에 보이는 크기가 비슷하게 유지되도록 줌 ↔ 거리를 환산한다
      const offset = camera.position.clone().sub(orbit.target);
      if (next === persp) {
        const dist = (ORTHO_HALF / ortho.zoom) / TAN_HALF_FOV;
        offset.setLength(THREE.MathUtils.clamp(dist, orbit.minDistance, orbit.maxDistance));
      } else {
        ortho.zoom = THREE.MathUtils.clamp(ORTHO_HALF / (offset.length() * TAN_HALF_FOV), orbit.minZoom, orbit.maxZoom);
        ortho.updateProjectionMatrix();
      }
      next.position.copy(orbit.target).add(offset);
      const at = orbit.target.clone();
      orbit.dispose();
      camera = next;
      lastZoom = 0;
      orbit = makeOrbit(at);
      // 돌아갈 배율은 카메라마다 단위가 달라 버린다 (중심은 그대로 가운데로 돌아온다)
      homeZoom = null;
      lastNormal.set(NaN, NaN);
    },
    setPixelScale(s) {
      pixelScale = s;
      resize();
    },
    resize,
    snap(dir) {
      // 연속으로 누르면 진행 중인 목표에서 이어서 돈다
      const from = snapTarget ?? SNAP_BASE + Math.round((orbit.getAzimuthalAngle() - SNAP_BASE) / QUARTER) * QUARTER;
      snapTarget = wrap(from + dir * QUARTER);
    },
    setCut(on) {
      cutOn = on;
      clipPlanes.length = 0;
      if (on) clipPlanes.push(clip);
      // 자르는 면 개수가 바뀌면 셰이더를 다시 만들어야 한다
      for (const m of materials) m.needsUpdate = true;
      lastNormal.set(NaN, NaN);
    },
    cutPlane() {
      return cutOn ? { nx: clip.normal.x, nz: clip.normal.z } : null;
    },
    cellPixels() {
      const h = canvas.height;
      if (eye.active()) return h / (2 * eye.focusDistance() * Math.tan(THREE.MathUtils.degToRad(eye.camera.fov / 2)));
      if (camera === ortho) return (h * ortho.zoom) / (ortho.top - ortho.bottom);
      return h / (2 * camera.position.distanceTo(orbit.target) * TAN_HALF_FOV);
    },
    follow(p, start = false) {
      if (p && !following && homeZoom === null) homeZoom = zoomLevel();
      if (!p && following) unzoomFrames = FOLLOW_ZOOM_FRAMES;
      following = p !== null;
      if (p) {
        followAt.copy(p);
        unzoomFrames = 0;
      }
      if (start) zoomFrames = FOLLOW_ZOOM_FRAMES;
      if (!p) zoomFrames = 0;
    },
    setAim(fn) {
      aim = fn;
    },
    setEyeLevel(on) {
      if (on) {
        snapTarget = null;
        eye.enter(overviewPose(), following ? followAt : orbit.target);
      } else eye.exit();
    },
    eyeLevel: () => eye.on(),
    setGround(fn) {
      eye.setGround(fn);
    },
    focus() {
      if (!eye.active()) return null;
      focusNdc.copy(eye.focus()).project(eye.camera);
      return { amount: eye.amount(), distance: eye.focusDistance(), centerY: THREE.MathUtils.clamp((focusNdc.y + 1) / 2, 0, 1) };
    },
    recenter() {
      if (following || eye.active()) return;
      pivot.copy(home);
    },
    setAzimuth(a) {
      snapTarget = null;
      const offset = camera.position.clone().sub(orbit.target);
      const h = Math.hypot(offset.x, offset.z);
      offset.set(Math.sin(a) * h, offset.y, Math.cos(a) * h);
      camera.position.copy(orbit.target).add(offset);
      orbit.update();
    },
    update() {
      // 눈높이에 있는 동안 원래 시점은 입력을 받지 않는다 (따라가기로 중심만 옮겨 간다)
      orbit.enabled = !eye.active();
      stepSnap();
      stepFollow();
      // 따라가기·스냅이 바꾼 배율은 사용자 확대가 아니다
      lastZoom = zoomLevel();
      orbit.update();
      // 감속 중 이동이 아주 작아 change가 오지 않은 프레임도 받아들인다
      syncPan();
      lastZoom = zoomLevel();
      eye.update(overviewPose(), following ? followAt : null);
      return cutOn ? updateClip() : false;
    },
  };
}
