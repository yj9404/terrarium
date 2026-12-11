/**
 * 생물 모델의 다리·더듬이 움직임과 쥐며느리 말기를 정점 셰이더에서 한다 (실사풍).
 * 쥐며느리 700마리 × 다리 14개를 CPU에서 행렬로 만들면 한 프레임에 행렬 1만 개를 계산하고 올려야 한다.
 * 그래서 CPU는 개체마다 몸 행렬 하나와 aRig(vec4)만 넘기고, 다리 모양은 정점마다 rig(vec4)로 정해 GPU가 움직인다.
 *
 * rig (정점): [부분, 위상, 쪽(+1 오른쪽, −1 왼쪽), 무게(붙은 자리 0 ~ 끝 1)]
 * aRig (개체): [걸음 위상(라디안), 걷는 정도 0~1, 말린 정도 0~1, 개체 위상]
 *
 * 걸음: 다리마다 위상이 밀린 한 주기 안에서 duty 몫은 발끝이 땅을 딛고 몸 뒤로 미끄러지고(몸이 나아가는 만큼이라
 * 발이 땅에 붙어 보인다), 나머지는 들어 올려 앞으로 옮긴다. 걸음 위상은 간 거리에 비례해 돈다 (critters.ts의 gait).
 * 말기: 몸 축(curl.y 높이)을 x축 둘레로 굽히다가, 끝에는 마디가 공 표면의 귤 조각이 되는 꼴로 넘어간다.
 */
import * as THREE from 'three';

/** 정점 rig의 부분 종류 */
export const PART = { BODY: 0, LEG: 1, ANTENNA: 2 } as const;

export interface RigConfig {
  /** 프로그램을 가르는 이름 */
  name: string;
  /** 발끝이 한 걸음에 앞뒤로 쓸고 가는 길이 (칸). duty × 걸음 길이면 땅에 붙어 보인다 */
  sweep: number;
  /** 발을 드는 높이 (칸) */
  lift: number;
  /** 한 주기 중 발이 땅에 닿아 있는 몫 */
  duty: number;
  /**
   * 말기 (칸): 몸길이, 반쯤 말 때 굽히는 축 높이와 바닥에 닿게 더 올리는 높이,
   * 등판 단면(가장 넓은 반폭, 옆 가장자리 높이, 가장자리부터 등 마루까지 높이), 다 말린 공의 반지름.
   * 몸 반폭은 모델과 같은 꼴 (halfW · (1 − (z / 0.56L)²)^0.45)로 본다
   */
  curl?: { len: number; y: number; rise: number; halfW: number; skirt: number; h: number; ball: number };
}

const HEAD = /* glsl */ `
attribute vec4 rig;
attribute vec4 aRig;
uniform float uRigTime;
vec3 rigDeform(vec3 p, inout vec3 n) {
  float part = rig.x;
  float w = rig.w;
  if (part > 0.5 && part < 1.5) {
    float c = fract((aRig.x + rig.y) / 6.2831853);
    float sweep;
    float lift = 0.0;
    if (c < RIG_DUTY) sweep = 0.5 - c / RIG_DUTY;
    else {
      float u = (c - RIG_DUTY) / (1.0 - RIG_DUTY);
      sweep = -0.5 + u * u * (3.0 - 2.0 * u);
      lift = sin(u * 3.14159265);
    }
    p += vec3(0.0, lift * RIG_LIFT, sweep * RIG_SWEEP) * (aRig.y * w);
    // 말리면 다리를 몸 아래로 접는다
    p.x *= 1.0 - 0.7 * aRig.z * w;
  } else if (part > 1.5 && part < 2.5) {
    // 더듬이: 천천히 흔들며 더듬는다. 걸을 때는 걸음에 맞춰 조금 더
    float s = sin(uRigTime * 2.1 + aRig.w * 3.0 + rig.z) + 0.6 * sin(uRigTime * 3.7 + rig.y) * aRig.y;
    p.x += s * 0.03 * w * rig.z;
    p.y += sin(uRigTime * 1.6 + aRig.w + rig.z * 1.3) * 0.02 * w;
    p.x *= 1.0 - 0.8 * aRig.z * w;
  }
#ifdef RIG_CURL
  float cu = aRig.z;
  if (cu > 0.002) {
    float k = cu * 6.2831853 / RIG_CURL_LEN;
    float R = 1.0 / k;
    // 반쯤 말린 자세: 몸 축을 원통처럼 굽힌다. 축 아래로 R보다 깊은 점(옆구리 끝·배·다리)도 축 반대편으로
    // 넘어가지 않게 축까지의 거리를 지수로 줄인다
    float r = R * exp((p.y - RIG_CURL_Y) / R);
    float th = p.z * k;
    float sn = sin(th);
    float co = cos(th);
    vec3 cp = vec3(p.x * (1.0 - 0.3 * cu), RIG_CURL_Y - R + co * r + R * (1.0 - cos(3.14159265 * cu)) + cu * RIG_CURL_RISE, sn * r);
    vec3 cn = vec3(n.x, co * n.y - sn * n.z, sn * n.y + co * n.z);
    // 다 말린 공: 마디 하나하나가 공 표면의 귤 조각이 된다. 등 마루는 공 둘레(th)에, 옆 가장자리는 공의 양 극(±x)에 모인다.
    // 원통으로만 굽히면 옆 가장자리가 마디마다 다른 자리에 놓여 옆에서 볼 때 지느러미처럼 튀어나왔다
    float hw = max(0.06, RIG_CURL_HW * pow(clamp(1.0 - pow(p.z / (RIG_CURL_LEN * 0.56), 2.0), 0.0, 1.0), 0.45));
    float dy = max(p.y - RIG_CURL_SKIRT, 0.0);
    float lat = atan(p.x / hw, dy / RIG_CURL_H);
    // 등판 바깥 면(타원 단면 위)이 1, 안쪽은 1보다 작다. 겹친 마디 앞 가장자리가 앞 마디 밑으로 들어가는 차이를 지킨다
    float e = length(vec2(p.x / hw, dy / RIG_CURL_H));
    // 다리·더듬이는 공 안쪽에, 꼬리 돌기처럼 등판보다 바깥으로 뻗은 몸 조각도 공 표면 밖으로 나오지 않게
    e = min(e, part > 0.5 ? 0.8 : 1.0);
    float rho = RIG_CURL_BALL * (0.55 + 0.45 * e);
    vec3 dir = vec3(sin(lat), cos(lat) * co, cos(lat) * sn);
    vec3 sp = vec3(0.0, RIG_CURL_BALL, 0.0) + rho * dir;
    float out1 = dot(n.xy, vec2(p.x / hw, dy / RIG_CURL_H)) >= 0.0 ? 1.0 : -1.0;
    float s = smoothstep(0.35, 1.0, cu);
    p = mix(cp, sp, s);
    n = normalize(mix(cn, dir * out1, s));
  }
#endif
  return p;
}
`;

const f = (x: number) => x.toFixed(5);

function defines(cfg: RigConfig): Record<string, string | number | boolean> {
  const d: Record<string, string | number | boolean> = { RIG_DUTY: f(cfg.duty), RIG_LIFT: f(cfg.lift), RIG_SWEEP: f(cfg.sweep) };
  if (cfg.curl)
    Object.assign(d, {
      RIG_CURL: true,
      RIG_CURL_LEN: f(cfg.curl.len),
      RIG_CURL_Y: f(cfg.curl.y),
      RIG_CURL_RISE: f(cfg.curl.rise),
      RIG_CURL_HW: f(cfg.curl.halfW),
      RIG_CURL_SKIRT: f(cfg.curl.skirt),
      RIG_CURL_H: f(cfg.curl.h),
      RIG_CURL_BALL: f(cfg.curl.ball),
    });
  return d;
}

/** 모든 생물 재질이 같이 쓰는 시간 (초) */
export const rigTime = { value: 0 };

/**
 * base 재질에 rig 변형을 붙이고, 그림자 맵에 같은 모양을 그릴 깊이 재질을 만든다.
 * 조명 재질은 법선을 계산한 자리(beginnormal)에서 변형해 위치와 법선을 함께 굽힌다
 */
export function rigMaterials<T extends THREE.Material>(base: T, cfg: RigConfig): { mat: T; depth: THREE.MeshDepthMaterial } {
  base.defines = { ...base.defines, ...defines(cfg) };
  base.onBeforeCompile = (sh) => {
    sh.uniforms.uRigTime = rigTime;
    sh.vertexShader = (HEAD + sh.vertexShader)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvec3 rigPos = rigDeform(position, objectNormal);')
      .replace('#include <begin_vertex>', 'vec3 transformed = rigPos;');
  };
  base.customProgramCacheKey = () => `rig-${cfg.name}`;
  const depth = new THREE.MeshDepthMaterial();
  depth.defines = defines(cfg);
  depth.onBeforeCompile = (sh) => {
    sh.uniforms.uRigTime = rigTime;
    sh.vertexShader = (HEAD + sh.vertexShader).replace(
      '#include <begin_vertex>',
      'vec3 rigN = vec3(0.0, 1.0, 0.0);\nvec3 transformed = rigDeform(position, rigN);',
    );
  };
  depth.customProgramCacheKey = () => `rig-depth-${cfg.name}`;
  return { mat: base, depth };
}
