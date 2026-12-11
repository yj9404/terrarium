/**
 * 타임랩스 재생과 영상 저장. 기록된 장들을 1일차부터 오늘까지 DURATION_MS 동안 흘려 보낸다.
 * 재생 틱은 끊김 없이 흐르고(해·날짜 표시가 이것을 따른다), 상자 모습은 그 틱까지 남은 마지막 장을 보여 준다.
 * 장은 필요할 때 몇 장 앞서 압축을 푼다 (1년치를 한꺼번에 풀면 100MB가 넘는다).
 */
import { TIME } from '../sim/params';
import type { Snapshot } from '../worker/protocol';
import { type StoredFrame, decodeFrame } from './timelapse-store';

/** 재생 길이 (기록이 며칠이든) */
export const DURATION_MS = 20_000;
/** 끝난 뒤 마지막 모습을 이만큼 더 보여 준다 */
const HOLD_MS = 1500;
/** 지금 장 뒤로 미리 풀어 두는 장 수 */
const PREFETCH = 4;

export interface PlayFrame {
  /** 지금 재생 틱 (해·날짜 표시용) */
  tick: number;
  /** 0~1 */
  progress: number;
  /** 새로 보여 줄 모습. 바뀌지 않았으면 null */
  snap: Snapshot | null;
  /** 하루가 몇 번 지나가는지 (1초당). 화면이 밤낮 깜빡임을 누그러뜨리는 데 쓴다 */
  daysPerSecond: number;
  done: boolean;
}

export interface Player {
  /** 장들을 처음부터 재생한다. 2장 이상이어야 한다 */
  start(frames: StoredFrame[], now: number): void;
  stop(): void;
  readonly playing: boolean;
  /** 매 프레임 부른다. 재생 중이 아니면 null */
  frame(now: number): PlayFrame | null;
}

export function createPlayer(): Player {
  let frames: StoredFrame[] = [];
  let t0 = 0;
  let shown = -1;
  let playing = false;
  const cache = new Map<number, Snapshot | null>();
  const pending = new Set<number>();
  /** 재생을 새로 시작하면 이전 재생의 늦게 풀린 장을 버린다 */
  let session = 0;

  function want(i: number): void {
    if (i < 0 || i >= frames.length || cache.has(i) || pending.has(i)) return;
    pending.add(i);
    const s = session;
    void decodeFrame(frames[i]).then((snap) => {
      if (s !== session) return;
      pending.delete(i);
      cache.set(i, snap);
    });
  }

  return {
    get playing() {
      return playing;
    },
    start(list, now) {
      session++;
      frames = list;
      cache.clear();
      pending.clear();
      shown = -1;
      t0 = now;
      playing = frames.length >= 2;
      for (let i = 0; i <= PREFETCH; i++) want(i);
    },
    stop() {
      session++;
      playing = false;
      cache.clear();
      pending.clear();
    },
    frame(now) {
      if (!playing) return null;
      const first = frames[0].tick;
      const last = frames[frames.length - 1].tick;
      const elapsed = now - t0;
      const progress = Math.min(1, elapsed / DURATION_MS);
      const tick = first + (last - first) * progress;
      // 그 틱까지 남은 마지막 장 (장 사이가 비어 있어도 된다)
      let target = shown < 0 ? 0 : shown;
      while (target + 1 < frames.length && frames[target + 1].tick <= tick) target++;
      for (let i = target; i <= target + PREFETCH; i++) want(i);
      for (const k of cache.keys()) if (k < target - 1) cache.delete(k);
      let snap: Snapshot | null = null;
      // 아직 덜 풀렸으면 지난 모습을 그대로 둔다. 읽을 수 없는 장(null)은 건너뛴다
      if (target !== shown && cache.has(target)) {
        snap = cache.get(target) ?? null;
        shown = target;
      }
      const daysPerSecond = (last - first) / TIME.dayTicks / (DURATION_MS / 1000);
      const done = progress >= 1 && shown === frames.length - 1 && elapsed >= DURATION_MS + HOLD_MS;
      return { tick, progress, snap, daysPerSecond, done };
    },
  };
}

// ---------- 영상 저장 ----------

export type Aspect = 'portrait' | 'square';
/** 저장 크기 (px): 세로 9:16, 정사각 1:1 */
export const VIDEO_SIZE: Record<Aspect, { width: number; height: number }> = {
  portrait: { width: 720, height: 1280 },
  square: { width: 1080, height: 1080 },
};
const VIDEO_FPS = 30;
const VIDEO_BITRATE = 8_000_000;
/** 앞에 있을수록 먼저 고른다. mp4를 쓰는 브라우저(사파리 등)는 mp4로 */
const MIME_TYPES = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];

/** 이 브라우저가 캔버스를 영상으로 저장할 수 있으면 그 형식, 아니면 null (버튼을 숨긴다) */
export function recordingMime(): string | null {
  if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement.prototype.captureStream !== 'function') return null;
  return MIME_TYPES.find((m) => MediaRecorder.isTypeSupported(m)) ?? null;
}

export interface Recorder {
  /** 상자를 그린 직후 매 프레임 부른다: 그 캔버스를 영상 크기로 옮겨 그리고 글자를 얹는다 */
  frame(label: string, sub: string): void;
  /** 멈추고 영상 파일을 돌려준다 */
  stop(): Promise<Blob>;
}

/** source(상자 캔버스)를 aspect 크기의 영상으로 남긴다. source는 화면에서도 같은 비율로 맞춰 둔다 (보이는 대로 저장) */
export function createRecorder(source: HTMLCanvasElement, aspect: Aspect, mime: string): Recorder {
  const { width, height } = VIDEO_SIZE[aspect];
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const g = out.getContext('2d')!;
  const chunks: Blob[] = [];
  const rec = new MediaRecorder(out.captureStream(VIDEO_FPS), { mimeType: mime, videoBitsPerSecond: VIDEO_BITRATE });
  rec.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data);
  };
  rec.start(1000);
  const font = getComputedStyle(document.body).fontFamily;
  return {
    frame(label, sub) {
      // 비율이 조금 달라도 가득 차게 (가운데 맞춰 넘치는 쪽을 자른다). 도트 배율이면 도트가 흐려지지 않게 늘린다
      const sw = source.width;
      const sh = source.height;
      if (!sw || !sh) return;
      const scale = Math.max(width / sw, height / sh);
      const dw = sw * scale;
      const dh = sh * scale;
      g.imageSmoothingEnabled = source.style.imageRendering !== 'pixelated';
      g.drawImage(source, (width - dw) / 2, (height - dh) / 2, dw, dh);
      const pad = Math.round(width * 0.05);
      const big = Math.round(width * 0.06);
      g.save();
      g.shadowColor = 'rgba(0,0,0,0.45)';
      g.shadowBlur = big * 0.4;
      g.fillStyle = '#fff';
      g.textBaseline = 'bottom';
      g.font = `700 ${big}px ${font}`;
      g.fillText(label, pad, height - pad - big * 0.55);
      g.font = `${Math.round(big * 0.45)}px ${font}`;
      g.fillText(sub, pad, height - pad);
      g.restore();
    },
    stop() {
      return new Promise((resolve) => {
        rec.onstop = () => resolve(new Blob(chunks, { type: mime.split(';')[0] }));
        rec.stop();
      });
    },
  };
}
