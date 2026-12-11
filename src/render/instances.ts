/**
 * 개수가 매번 바뀌는 InstancedMesh. 스냅샷마다 처음부터 채우고(begin → push… → end), 모자라면 두 배로 늘린다.
 * 칸 종류마다 상한(내부 칸 수 11만)만큼 미리 잡으면 행렬만 종류당 7MB라 필요한 만큼만 쓴다.
 * withAo면 지형 모서리 음영 묶음(ao.ts의 aoPack, vec2)도 인스턴스마다 둔다. 인스턴스 속성은 지오메트리에
 * 달리므로 그런 레이어는 지오메트리를 다른 레이어와 같이 쓰면 안 된다.
 */
import * as THREE from 'three';

const START = 256;

export class Instances {
  mesh: THREE.InstancedMesh;
  /** 이번에 채운 개수 */
  n = 0;
  private m!: Float32Array;
  private c: Float32Array | null = null;
  private a: Float32Array | null = null;
  private aoAttr: THREE.InstancedBufferAttribute | null = null;
  /** 그림자 맵(품질 높음)에서 드리우는지·받는지. 버퍼를 늘려 메시를 새로 만들어도 이어진다 */
  private cast = false;
  private receive = false;
  /** 정점 셰이더로 모양을 바꾸는 재질이면 그림자 맵에도 같은 모양을 그릴 깊이 재질 */
  private depthMat: THREE.Material | null = null;
  /** 인스턴스마다 덧붙이는 속성 (예: 바람 흔들림의 줄기 높이·위상) */
  private extras = new Map<string, THREE.InstancedBufferAttribute>();

  constructor(
    private readonly scene: THREE.Object3D,
    private readonly geometry: THREE.BufferGeometry,
    private readonly material: THREE.Material | THREE.Material[],
    private readonly colored: boolean,
    private readonly withAo = false,
  ) {
    this.mesh = this.make(START);
  }

  private make(capacity: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(this.geometry, this.material, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // 인스턴스가 상자 전체에 퍼져 있어 바운딩 계산을 매번 하느니 컬링을 끈다
    mesh.frustumCulled = false;
    mesh.count = 0;
    if (this.colored) {
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      this.c = mesh.instanceColor.array as Float32Array;
    }
    if (this.withAo) {
      const old = this.aoAttr;
      this.aoAttr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2);
      this.aoAttr.setUsage(THREE.DynamicDrawUsage);
      this.a = this.aoAttr.array as Float32Array;
      if (old) this.a.set(old.array);
      this.geometry.setAttribute('aoPack', this.aoAttr);
    }
    this.m = mesh.instanceMatrix.array as Float32Array;
    mesh.castShadow = this.cast;
    mesh.receiveShadow = this.receive;
    if (this.depthMat) mesh.customDepthMaterial = this.depthMat;
    for (const [name, old] of this.extras) this.extras.set(name, this.makeExtra(name, old.itemSize, capacity, old));
    this.scene.add(mesh);
    return mesh;
  }

  private makeExtra(name: string, size: number, capacity: number, old?: THREE.InstancedBufferAttribute): THREE.InstancedBufferAttribute {
    const attr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size);
    attr.setUsage(THREE.DynamicDrawUsage);
    if (old) (attr.array as Float32Array).set(old.array as Float32Array);
    this.geometry.setAttribute(name, attr);
    return attr;
  }

  /** 인스턴스마다 size개짜리 속성 name을 둔다. 지오메트리에 달리므로 이 레이어만 쓰는 지오메트리여야 한다 */
  attribute(name: string, size: number): this {
    this.extras.set(name, this.makeExtra(name, size, this.mesh.instanceMatrix.count));
    return this;
  }

  /** 마지막으로 더한 것의 속성 name 값 (속성 크기만큼 앞에서부터) */
  set(name: string, a: number, b = 0, c = 0, d = 0): void {
    const attr = this.extras.get(name)!;
    const arr = attr.array as Float32Array;
    const size = attr.itemSize;
    const o = (this.n - 1) * size;
    arr[o] = a;
    if (size > 1) arr[o + 1] = b;
    if (size > 2) arr[o + 2] = c;
    if (size > 3) arr[o + 3] = d;
  }

  /** 그림자 맵에 쓸 깊이 재질 (버퍼를 늘려 메시를 새로 만들어도 이어진다) */
  depth(mat: THREE.Material): this {
    this.depthMat = this.mesh.customDepthMaterial = mat;
    return this;
  }

  /** 그림자를 드리우는지·받는지 정한다 (켜는 것은 렌더러의 그림자 맵이 켜졌을 때만 효과가 있다) */
  shadow(cast: boolean, receive: boolean): this {
    this.cast = this.mesh.castShadow = cast;
    this.receive = this.mesh.receiveShadow = receive;
    return this;
  }

  private grow(): void {
    const old = this.mesh;
    const oldM = this.m;
    const oldC = this.c;
    this.mesh = this.make(old.instanceMatrix.count * 2);
    this.m.set(oldM);
    if (oldC && this.c) this.c.set(oldC);
    this.mesh.visible = old.visible;
    this.mesh.renderOrder = old.renderOrder;
    this.scene.remove(old);
    // 지오메트리와 재질은 같이 쓰므로 인스턴스 버퍼만 놓아준다
    old.dispose();
  }

  begin(): void {
    this.n = 0;
  }

  /** y축 회전 yaw와 크기 scale을 준 자리에 하나 더한다. 반환값은 그 번호 */
  push(x: number, y: number, z: number, yaw = 0, scale = 1): number {
    return this.pushSinCos(x, y, z, Math.sin(yaw), Math.cos(yaw), scale);
  }

  /** push와 같되 회전을 sin·cos로 받는다 (한 개체의 여러 부분이 같은 회전을 쓸 때 다시 계산하지 않게) */
  pushSinCos(x: number, y: number, z: number, sin: number, cos: number, scale = 1): number {
    if (this.n >= this.mesh.instanceMatrix.count) this.grow();
    const k = this.n++;
    const c = cos * scale;
    const s = sin * scale;
    const m = this.m;
    const o = k * 16;
    m[o] = c;
    m[o + 1] = 0;
    m[o + 2] = -s;
    m[o + 3] = 0;
    m[o + 4] = 0;
    m[o + 5] = scale;
    m[o + 6] = 0;
    m[o + 7] = 0;
    m[o + 8] = s;
    m[o + 9] = 0;
    m[o + 10] = c;
    m[o + 11] = 0;
    m[o + 12] = x;
    m[o + 13] = y;
    m[o + 14] = z;
    m[o + 15] = 1;
    return k;
  }

  /**
   * y축 회전(sy, cy) 뒤 x축 회전(sa, ca)을 준 자리: Ry · Rx. 비탈에 기울인 생물 몸처럼 많이 쓰는 꼴이라
   * Matrix4를 거치지 않고 버퍼에 바로 쓴다
   */
  pushYawPitch(x: number, y: number, z: number, sy: number, cy: number, sa: number, ca: number): number {
    if (this.n >= this.mesh.instanceMatrix.count) this.grow();
    const k = this.n++;
    const m = this.m;
    const o = k * 16;
    m[o] = cy;
    m[o + 1] = 0;
    m[o + 2] = -sy;
    m[o + 3] = 0;
    m[o + 4] = sy * sa;
    m[o + 5] = ca;
    m[o + 6] = cy * sa;
    m[o + 7] = 0;
    m[o + 8] = sy * ca;
    m[o + 9] = -sa;
    m[o + 10] = cy * ca;
    m[o + 11] = 0;
    m[o + 12] = x;
    m[o + 13] = y;
    m[o + 14] = z;
    m[o + 15] = 1;
    return k;
  }

  /** 아무 변환이나 (다리처럼 축이 여러 번 겹치는 경우) */
  pushMatrix(mat: THREE.Matrix4): number {
    if (this.n >= this.mesh.instanceMatrix.count) this.grow();
    const k = this.n++;
    this.m.set(mat.elements, k * 16);
    return k;
  }

  /** 마지막으로 더한 것의 색 (선형 RGB). 정점 색에 곱해진다 */
  color(r: number, g: number, b: number): void {
    const o = (this.n - 1) * 3;
    const c = this.c!;
    c[o] = r;
    c[o + 1] = g;
    c[o + 2] = b;
  }

  /** 마지막으로 더한 것의 AO 묶음 (ao.ts packAo 결과) */
  ao(pack: Float32Array): void {
    const o = (this.n - 1) * 2;
    const a = this.a!;
    a[o] = pack[0];
    a[o + 1] = pack[1];
  }

  /** 개수를 확정하고 쓴 앞부분만 GPU에 올린다 */
  end(): void {
    const n = this.n;
    this.mesh.count = n;
    const upload = (a: THREE.BufferAttribute) => {
      a.clearUpdateRanges();
      a.addUpdateRange(0, Math.max(1, n) * a.itemSize);
      a.needsUpdate = true;
    };
    upload(this.mesh.instanceMatrix);
    if (this.mesh.instanceColor) upload(this.mesh.instanceColor);
    if (this.aoAttr) upload(this.aoAttr);
    for (const attr of this.extras.values()) upload(attr);
  }

  set visible(v: boolean) {
    this.mesh.visible = v;
  }
}
