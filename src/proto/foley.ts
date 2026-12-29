/**
 * 克制的夜班 Foley 声场（WebAudio 程序合成，零外部音频素材）。
 * 共享 src/ui/sfx.ts 的静音开关（localStorage: 8beds.muted），峰值增益严格 <= 0.09，
 * 异常情况下静默吞错，绝不阻塞交互或报错。
 */
import { isMuted } from "../ui/sfx";

export type FoleyName =
  | "paper"
  | "footstep"
  | "curtain"
  | "wash"
  | "scan"
  | "treat"
  | "discharge"
  | "dawn"
  | "flatline";

let ctx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;

function ensureAudio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    if (!ctx) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      ctx = new Ctor();
    }
    if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    return ctx;
  } catch {
    return null;
  }
}

function getNoise(c: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === c.sampleRate) return noiseBuffer;
  const len = Math.floor(c.sampleRate * 0.6);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  noiseBuffer = buf;
  return buf;
}

function tone(
  c: AudioContext,
  freq: number,
  dur: number,
  gainPeak: number,
  at = 0,
  type: OscillatorType = "sine",
  slideTo?: number,
): void {
  const t0 = c.currentTime + at;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo != null) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
  }
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.min(0.09, gainPeak), t0 + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

function noiseBurst(
  c: AudioContext,
  dur: number,
  gainPeak: number,
  freqStart: number,
  freqEnd: number,
  q = 2.0,
  at = 0,
): void {
  const t0 = c.currentTime + at;
  const src = c.createBufferSource();
  src.buffer = getNoise(c);
  const flt = c.createBiquadFilter();
  flt.type = "bandpass";
  flt.Q.value = q;
  flt.frequency.setValueAtTime(freqStart, t0);
  if (freqEnd !== freqStart) {
    flt.frequency.exponentialRampToValueAtTime(Math.max(80, freqEnd), t0 + dur);
  }
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.min(0.09, gainPeak), t0 + Math.min(0.025, dur * 0.28));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(flt).connect(g).connect(c.destination);
  src.start(t0);
  src.stop(t0 + dur + 0.04);
}

export function playFoley(name: FoleyName): void {
  if (isMuted()) return;
  const c = ensureAudio();
  if (!c) return;
  try {
    switch (name) {
      case "paper":
        noiseBurst(c, 0.095, 0.042, 1900, 3200, 1.8);
        noiseBurst(c, 0.055, 0.025, 1100, 1800, 2.4, 0.035);
        break;
      case "footstep": {
        const pitch = 195 + (Math.random() - 0.5) * 42;
        noiseBurst(c, 0.04, 0.018, pitch * 2.2, pitch, 1.6);
        tone(c, pitch * 0.58, 0.035, 0.014, 0, "triangle", pitch * 0.35);
        break;
      }
      case "curtain":
        // 金属帘轨轻响 + 布料滑过声
        tone(c, 1680, 0.045, 0.018, 0, "triangle", 1120);
        noiseBurst(c, 0.25, 0.052, 850, 2200, 2.1, 0.015);
        tone(c, 320, 0.11, 0.03, 0.21, "triangle", 220);
        break;
      case "wash":
        noiseBurst(c, 0.12, 0.04, 2400, 4200, 1.5, 0);
        noiseBurst(c, 0.13, 0.038, 1800, 3600, 1.8, 0.09);
        tone(c, 740, 0.08, 0.018, 0.06, "sine", 1120);
        break;
      case "scan":
        tone(c, 580, 0.14, 0.032, 0, "sine", 1420);
        tone(c, 1180, 0.09, 0.038, 0.12, "sine");
        tone(c, 1560, 0.11, 0.035, 0.21, "sine");
        break;
      case "treat":
        tone(c, 520, 0.11, 0.042, 0, "sine", 680);
        tone(c, 660, 0.13, 0.045, 0.11, "sine", 880);
        break;
      case "discharge":
        tone(c, 659, 0.12, 0.042, 0, "sine");
        tone(c, 880, 0.12, 0.040, 0.09, "sine");
        tone(c, 1319, 0.24, 0.045, 0.18, "sine");
        break;
      case "dawn":
        // 黎明胜利：克制温暖的大九和弦轻盈渐入
        tone(c, 261.63, 1.45, 0.035, 0.0, "sine");
        tone(c, 329.63, 1.38, 0.030, 0.08, "sine");
        tone(c, 392.00, 1.32, 0.028, 0.16, "sine");
        tone(c, 493.88, 1.24, 0.024, 0.24, "sine");
        tone(c, 587.33, 1.18, 0.020, 0.34, "sine");
        break;
      case "flatline":
        // 心跳归零 + 监护仪长鸣 + 远景急诊红灯双脉冲
        tone(c, 1080, 0.09, 0.038, 0.0, "sine");
        tone(c, 1080, 0.09, 0.038, 0.16, "sine");
        tone(c, 920, 1.55, 0.044, 0.34, "sine");
        tone(c, 580, 0.14, 0.022, 0.55, "triangle");
        tone(c, 580, 0.14, 0.020, 1.05, "triangle");
        break;
    }
  } catch {
    /* 静音/无音频设备时静默忽略 */
  }
}
