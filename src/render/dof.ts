/**
 * 눈높이 시점의 피사계 심도 (합성 단계 하나).
 * - 깊이(품질 높음): 장면 깊이로 칸마다 흐림 반경을 정한다. 초점 거리에서 멀수록(앞뒤 모두) 흐리다.
 * - 틸트시프트(품질 보통): 깊이 없이 초점의 화면 높이에서 위아래로 멀어질수록 흐리다. 미니어처 사진처럼 보인다.
 * 한 번에 원판 모양으로 모아 흐린다(황금각 나선 표본). 앞의 또렷한 것이 뒤의 흐린 배경으로 번지지 않게
 * 깊이 모드에서는 더 가까운 표본은 그 표본의 흐림 반경이 닿을 때만 섞는다.
 * 색은 미리 곱한 알파 그대로 섞는다 (배경이 투명해 CSS 하늘이 비친다).
 */
import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';

export type DofMode = 'tilt' | 'depth';

export interface DofState {
  mode: DofMode;
  /** 0이면 흐림 없음, 1이면 다 흐림 (눈높이로 오가는 동안 사이 값) */
  amount: number;
  /** 초점까지 거리 (칸, 깊이 모드) */
  distance: number;
  /** 초점의 화면 높이 (0 아래 ~ 1 위, 틸트시프트) */
  centerY: number;
}

/** 표본 수 */
const TAPS = 24;
/** 가장 큰 흐림 반경: 화면 높이에 대한 비율 (해상도가 달라도 같아 보이게) */
const MAX_BLUR = 0.011;
/** 깊이 모드: 흐림 반경 = APERTURE · |z − 초점| / z (화면 높이 비율) */
const APERTURE = 0.006;
/** 틸트시프트: 초점 높이에서 이만큼(화면 높이 비율)은 또렷하고, 그 뒤 RAMP만큼에 걸쳐 가장 흐려진다 */
const TILT = { band: 0.08, ramp: 0.32 };

const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const fragmentShader = /* glsl */ `
#include <packing>
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform vec2 texel;
uniform float height;
uniform float depthMode;
uniform float amount;
uniform float focus;
uniform float near;
uniform float far;
uniform float centerY;
varying vec2 vUv;

float viewDepth(vec2 uv) {
  return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, near, far);
}
// 흐림 반경 (px)
float coc(vec2 uv, float z) {
  float r;
  if (depthMode > 0.5) r = ${APERTURE.toFixed(4)} * abs(z - focus) / max(z, 1e-3);
  else r = ${MAX_BLUR.toFixed(4)} * smoothstep(${TILT.band.toFixed(3)}, ${(TILT.band + TILT.ramp).toFixed(3)}, abs(uv.y - centerY));
  return min(r, ${MAX_BLUR.toFixed(4)}) * height * amount;
}
void main() {
  float z0 = depthMode > 0.5 ? viewDepth(vUv) : 0.0;
  float c0 = coc(vUv, z0);
  vec4 sum = texture2D(tColor, vUv);
  if (c0 < 0.5) {
    gl_FragColor = sum;
    return;
  }
  float wsum = 1.0;
  for (int i = 0; i < ${TAPS}; i++) {
    float f = (float(i) + 0.5) / ${TAPS}.0;
    float r = sqrt(f) * c0;
    float a = float(i) * 2.39996323;
    vec2 uv = vUv + vec2(cos(a), sin(a)) * r * texel;
    float w = 1.0;
    if (depthMode > 0.5) {
      float z = viewDepth(uv);
      // 더 가까운 표본: 그 표본도 이만큼 흐려 이 자리까지 번질 때만 섞는다
      if (z < z0) w = clamp(coc(uv, z) - r + 1.0, 0.0, 1.0);
    }
    sum += texture2D(tColor, uv) * w;
    wsum += w;
  }
  gl_FragColor = sum / wsum;
}`;

export class DofPass extends Pass {
  readonly uniforms = {
    tColor: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    texel: { value: new THREE.Vector2() },
    height: { value: 1 },
    depthMode: { value: 0 },
    amount: { value: 0 },
    focus: { value: 10 },
    near: { value: 0.1 },
    far: { value: 100 },
    centerY: { value: 0.5 },
  };
  private readonly quad: FullScreenQuad;
  private readonly material: THREE.ShaderMaterial;

  constructor() {
    super();
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader,
      fragmentShader,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });
    this.quad = new FullScreenQuad(this.material);
  }

  /** 이번 프레임의 초점과 카메라 (깊이를 거리로 되돌릴 때 가까운 면·먼 면을 쓴다) */
  set(state: DofState, camera: THREE.Camera): void {
    const u = this.uniforms;
    u.depthMode.value = state.mode === 'depth' ? 1 : 0;
    u.amount.value = state.amount;
    u.focus.value = state.distance;
    u.centerY.value = state.centerY;
    if (camera instanceof THREE.PerspectiveCamera) {
      u.near.value = camera.near;
      u.far.value = camera.far;
    }
    this.enabled = state.amount > 0.001;
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    const u = this.uniforms;
    u.tColor.value = readBuffer.texture;
    u.tDepth.value = readBuffer.depthTexture;
    u.texel.value.set(1 / readBuffer.width, 1 / readBuffer.height);
    u.height.value = readBuffer.height;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  dispose(): void {
    this.material.dispose();
    this.quad.dispose();
  }
}
