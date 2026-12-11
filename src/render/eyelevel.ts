/**
 * 눈높이(접사) 시점: 유리 안 지표 가까이에서 수평에 가깝게 바라본다.
 *
 * 카메라는 바라보는 점(초점)을 중심으로 지표 위를 돈다.
 * - 끌기: 좌우로 끌면 초점 둘레를 지표를 따라 천천히 돌고, 위아래로 끌면 고개를 조금 들거나 숙인다.
 * - 휠·두 손가락: 바라보는 쪽으로 앞뒤 이동. 따라가는 중이면 그 개체에 다가가거나 물러난다.
 * - 높이는 발밑 지표(물이면 수면)에 눈높이를 더해 따라간다. 유리벽 안쪽을 넘지 않는다.
 * 들어오고 나갈 때는 원래 시점의 카메라 자리에서(로) 부드럽게 옮겨 간다. 그 자리는 controls가 매 프레임 준다.
 */
import * as THREE from 'three';
import { X, Z } from '../sim/world';

/** 지표에서 눈까지 (칸). 생물 키가 한 칸 안팎이라 그보다 조금 위 */
const EYE = 1.3;
/** 초점은 지표에서 이만큼 위 (칸): 수평보다 살짝 내려다본다 */
const FOCUS_LIFT = 0.8;
/** 따라가는 개체는 몸통 가운데를 보고, 카메라는 개체보다 적어도 이만큼 위에서 내려다본다 (풀에 가리지 않게) */
const CRITTER_LIFT = 0.4;
const FOLLOW_ABOVE = 2.2;
const FOV = 55;
const FAR = 900;
/** 가까운 면: 초점까지 거리의 이 비율. 원래 시점으로 멀어질 때 깊이 정밀도를 지킨다 */
const NEAR = { ratio: 0.005, min: 0.05, max: 3 };
/** 초점까지 거리 (칸): 처음, 따라가기 처음, 휠로 다가가고 물러날 수 있는 범위 */
const ORBIT = { free: 9, follow: 4, min: 2.5, max: 16 };
/** 카메라·초점이 갈 수 있는 x·z 한계 (장면): 유리벽 안쪽 */
const CAMERA_WALL = (Math.min(X, Z) - 2) / 2 - 0.8;
const FOCUS_WALL = (Math.min(X, Z) - 2) / 2 - 0.5;
/** 끌기 감도 (라디안/px)와 고개 각도 범위. 수평 기준 위가 +, 아래가 − */
const LOOK = { yaw: 0.0045, pitch: 0.003, min: -0.45, max: 0.3 };
/** 앞뒤 이동: 휠 deltaY 1당, 두 손가락 거리 1px당 칸 */
const MOVE = { wheel: 0.012, pinch: 0.05 };
/** 프레임마다 목표까지 남은 만큼의 비율: 돌기·이동, 높이 */
const EASE = { look: 0.12, move: 0.12, height: 0.18 };
/** 발밑 높이는 이 반경 네 귀퉁이 중 가장 높은 곳으로 잰다 (비탈에서 땅에 박히지 않게) */
const FOOT = 0.6;
/** 들어가고 나오는 시간 (ms) */
const TRANSITION_MS = 1100;
const UP = new THREE.Vector3(0, 1, 0);

export interface Pose {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  fov: number;
}

export interface EyeLevel {
  readonly camera: THREE.PerspectiveCamera;
  /** 눈높이로 들어간다. from: 지금 원래 시점 카메라 자리, at: 처음 바라볼 곳 (장면 좌표) */
  enter(from: Pose, at: THREE.Vector3): void;
  /** 원래 시점으로 돌아가기 시작한다. 다 돌아가면 active()가 false */
  exit(): void;
  /** 눈높이이거나 오가는 중 */
  active(): boolean;
  /** 눈높이에 들어와 있다 (나가는 중은 아니다) */
  on(): boolean;
  /** 오가는 정도: 0 원래 시점, 1 눈높이 */
  amount(): number;
  /** 매 프레임. back: 돌아갈 원래 시점 자리, follow: 따라가는 개체 (없으면 null) */
  update(back: Pose, follow: THREE.Vector3 | null): void;
  /** 초점까지 거리 (칸) */
  focusDistance(): number;
  /** 초점 (장면 좌표) */
  focus(): THREE.Vector3;
  /** 열 (장면 x, z)의 지표 높이(장면 y, 물이면 수면). 모르면 NaN */
  setGround(fn: (x: number, z: number) => number): void;
  resize(aspect: number): void;
}

const smoother = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

export function createEyeLevel(canvas: HTMLCanvasElement): EyeLevel {
  const camera = new THREE.PerspectiveCamera(FOV, 1, NEAR.min, FAR);
  let ground: (x: number, z: number) => number = () => NaN;
  let inside = false;
  /** 오가는 중: dir 1 들어감, −1 나감. t는 0→1 */
  let move: { dir: 1 | -1; t0: number; from: Pose } | null = null;
  let mix = 0;

  // 지금 값과 목표 값. yaw는 바라보는 수평 방향 (sin, cos) = (x, z)
  const focusAt = new THREE.Vector3();
  const focusGoal = new THREE.Vector3();
  let yaw = 0;
  let yawGoal = 0;
  let pitch = 0;
  let pitchGoal = 0;
  let dist: number = ORBIT.free;
  let distGoal: number = ORBIT.free;
  let eyeY = NaN;
  let following = false;

  const pose: Pose = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), fov: FOV };
  const look = new THREE.Vector3();
  // 방향 계산용: 카메라는 −z로 보므로 일반 Object3D가 아니라 카메라로 lookAt 한다
  const tmp = new THREE.Camera();

  /** 장면 (x, z) 발밑 높이: 둘레 네 귀퉁이 중 가장 높은 지표. 모르면 NaN */
  function footAt(x: number, z: number): number {
    let h = -Infinity;
    for (const [dx, dz] of [
      [-FOOT, -FOOT],
      [FOOT, -FOOT],
      [-FOOT, FOOT],
      [FOOT, FOOT],
    ]) {
      const g = ground(x + dx, z + dz);
      if (!Number.isNaN(g)) h = Math.max(h, g);
    }
    return h === -Infinity ? NaN : h;
  }
  const clampWall = (v: number, wall: number) => THREE.MathUtils.clamp(v, -wall, wall);

  // ---------- 입력: 눈높이에 있을 때만 ----------
  const pointers = new Map<number, { x: number; y: number }>();
  let pinch = 0;
  const forward = (cells: number) => {
    if (following) distGoal = THREE.MathUtils.clamp(distGoal - cells, ORBIT.min, ORBIT.max);
    else {
      focusGoal.x = clampWall(focusGoal.x + Math.sin(yawGoal) * cells, FOCUS_WALL);
      focusGoal.z = clampWall(focusGoal.z + Math.cos(yawGoal) * cells, FOCUS_WALL);
    }
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (!inside) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = Math.hypot(a.x - b.x, a.y - b.y);
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!inside || !p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (pointers.size === 1) {
      // 끄는 쪽으로 장면이 따라오게: 오른쪽으로 끌면 초점 둘레를 왼쪽으로 돈다
      yawGoal += dx * LOOK.yaw;
      pitchGoal = THREE.MathUtils.clamp(pitchGoal + dy * LOOK.pitch, LOOK.min, LOOK.max);
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      forward((d - pinch) * MOVE.pinch);
      pinch = d;
    }
  });
  const lift = (e: PointerEvent) => pointers.delete(e.pointerId);
  canvas.addEventListener('pointerup', lift);
  canvas.addEventListener('pointercancel', lift);
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (!inside) return;
      e.preventDefault();
      // 줄 단위 휠은 픽셀로 바꾼다
      const px = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      forward(-px * MOVE.wheel);
    },
    { passive: false },
  );

  /** 눈높이 카메라 자리를 pose에 만든다 */
  function place(follow: THREE.Vector3 | null): void {
    following = follow !== null;
    if (follow) focusGoal.set(clampWall(follow.x, FOCUS_WALL), follow.y + CRITTER_LIFT, clampWall(follow.z, FOCUS_WALL));
    else {
      const g = footAt(focusGoal.x, focusGoal.z);
      if (!Number.isNaN(g)) focusGoal.y = g + FOCUS_LIFT;
    }
    focusAt.lerp(focusGoal, following ? EASE.move * 1.5 : EASE.move);
    yaw += (yawGoal - yaw) * EASE.look;
    pitch += (pitchGoal - pitch) * EASE.look;
    dist += (distGoal - dist) * EASE.move;

    const sx = Math.sin(yaw);
    const sz = Math.cos(yaw);
    const cx = clampWall(focusAt.x - sx * dist, CAMERA_WALL);
    const cz = clampWall(focusAt.z - sz * dist, CAMERA_WALL);
    const foot = footAt(cx, cz);
    let want = (Number.isNaN(foot) ? focusAt.y - FOCUS_LIFT : foot) + EYE;
    if (following) want = Math.max(want, focusAt.y - CRITTER_LIFT + FOLLOW_ABOVE);
    // 오르막은 바로 올라서 땅에 박히지 않게, 내리막은 부드럽게 내려간다
    eyeY = Number.isNaN(eyeY) || want > eyeY ? want : eyeY + (want - eyeY) * EASE.height;
    pose.position.set(cx, eyeY, cz);
    tmp.position.copy(pose.position);
    tmp.up.copy(UP);
    look.copy(focusAt);
    tmp.lookAt(look);
    tmp.rotateX(pitch);
    pose.quaternion.copy(tmp.quaternion);
    pose.fov = FOV;
  }

  /** focusDist: 카메라에서 초점까지. 가까운 면을 정한다 */
  function apply(p: Pose, focusDist: number): void {
    camera.position.copy(p.position);
    camera.quaternion.copy(p.quaternion);
    camera.fov = p.fov;
    camera.near = THREE.MathUtils.clamp(focusDist * NEAR.ratio, NEAR.min, NEAR.max);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  const between: Pose = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), fov: FOV };
  return {
    camera,
    enter(from, at) {
      if (inside && move?.dir !== -1) return;
      inside = true;
      // 원래 시점이 바라보던 방향 그대로, 그 중심 앞에 선다
      const dir = at.clone().sub(from.position);
      yaw = yawGoal = Math.atan2(dir.x, dir.z);
      pitch = pitchGoal = 0;
      dist = distGoal = ORBIT.free;
      focusAt.set(clampWall(at.x, FOCUS_WALL), at.y, clampWall(at.z, FOCUS_WALL));
      focusGoal.copy(focusAt);
      eyeY = NaN;
      const start: Pose = move
        ? { position: camera.position.clone(), quaternion: camera.quaternion.clone(), fov: camera.fov }
        : { position: from.position.clone(), quaternion: from.quaternion.clone(), fov: from.fov };
      move = { dir: 1, t0: performance.now(), from: start };
    },
    exit() {
      if (!inside || move?.dir === -1) return;
      move = { dir: -1, t0: performance.now(), from: pose };
      pointers.clear();
    },
    active: () => inside,
    on: () => inside && move?.dir !== -1,
    amount: () => mix,
    update(back, follow) {
      if (!inside) return;
      // 따라가기를 새로 시작하면 개체 가까이로 다가간다
      if (follow && !following) distGoal = ORBIT.follow;
      if (!follow && following) {
        distGoal = ORBIT.free;
        focusGoal.copy(focusAt);
      }
      place(follow);
      const focusDist = pose.position.distanceTo(focusAt);
      if (!move) {
        mix = 1;
        apply(pose, focusDist);
        return;
      }
      const t = Math.min(1, (performance.now() - move.t0) / TRANSITION_MS);
      const s = smoother(t);
      // 들어갈 때는 출발 자리 → 눈높이, 나갈 때는 눈높이 → 지금의 원래 시점 자리
      const a = move.dir === 1 ? move.from : pose;
      const b = move.dir === 1 ? pose : back;
      between.position.lerpVectors(a.position, b.position, s);
      between.quaternion.slerpQuaternions(a.quaternion, b.quaternion, s);
      between.fov = a.fov + (b.fov - a.fov) * s;
      mix = move.dir === 1 ? s : 1 - s;
      apply(between, between.position.distanceTo(focusAt));
      if (t < 1) return;
      if (move.dir === -1) {
        inside = false;
        mix = 0;
      }
      move = null;
    },
    focusDistance: () => camera.position.distanceTo(focusAt),
    focus: () => focusAt,
    setGround(fn) {
      ground = fn;
    },
    resize(aspect) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    },
  };
}
