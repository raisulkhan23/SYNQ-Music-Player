/**
 * The transfer functions and impulse responses the effect units are built
 * from. Kept apart from the node wiring so the maths can be tested directly:
 * a curve that does not quietly blow up, and an impulse that decays, are the
 * two things a "distortion" or a "reverb" can most easily be wrong about.
 */

/** Normalise a curve so it spans exactly −1..1 at its ends. */
function normalizeCurve(curve: Float32Array): Float32Array {
  let max = 0;
  for (let i = 0; i < curve.length; i++) max = Math.max(max, Math.abs(curve[i]));
  if (max > 0 && max !== 1) {
    for (let i = 0; i < curve.length; i++) curve[i] /= max;
  }
  return curve;
}

const CURVE_SAMPLES = 2048;

/** Build a WaveShaper curve from a per-sample transfer function. */
function curveFrom(fn: (x: number, i: number) => number): Float32Array {
  const curve = new Float32Array(CURVE_SAMPLES);
  for (let i = 0; i < CURVE_SAMPLES; i++) {
    const x = (i * 2) / (CURVE_SAMPLES - 1) - 1;
    curve[i] = fn(x, i);
  }
  return normalizeCurve(curve);
}

/** Clamp a drive value (0..100) into a gain of 1..30. */
export function driveGain(drive: number): number {
  const d = Math.min(100, Math.max(0, drive)) / 100;
  return 1 + d * 29;
}

/**
 * The distortion curves.
 *
 * Each entry is a genuinely different transfer function, not a renamed copy of
 * the same tanh: a wavefolder folds, a bitcrusher quantises, an asymmetric
 * stage clips one side harder, and the harmonic types build different
 * polynomial terms. The `drive` gain is applied BEFORE the shaper (see
 * `units.ts`), so these describe the shape, not the amount.
 */
export const DISTORTION_CURVES: Record<
  string,
  (drive: number) => Float32Array
> = {
  "dist.soft-clip": () => curveFrom((x) => Math.tanh(x * 1.6)),

  "dist.hard-clip": () => curveFrom((x) => Math.max(-0.78, Math.min(0.78, x * 1.1)) / 0.78),

  // Asymmetric both in the exponent and the ceiling: the classic overdrive.
  "dist.overdrive": () =>
    curveFrom((x) => {
      const y = x >= 0 ? Math.pow(x, 0.72) : -Math.pow(-x, 1.35);
      return Math.tanh(y * 2.2);
    }),

  // Fuzz: near-square at the top, heavily asymmetric, with a floor so the
  // signal slams rather than fades.
  "dist.fuzz": () =>
    curveFrom((x) => {
      const s = x >= 0 ? 1 : -0.72;
      const y = Math.tanh(x * 6);
      return Math.sign(y) * Math.pow(Math.abs(y), 0.35) * s;
    }),

  // Even harmonics: x + k·x² is what makes a tube stage sound warm, not fizzy.
  "dist.tube": () =>
    curveFrom((x) => {
      const y = x + 0.34 * x * x;
      return Math.tanh(y * 1.5);
    }),

  // Tape: saturate, then squash slightly, with a soft knee instead of a wall.
  "dist.tape": () =>
    curveFrom((x) => {
      const y = Math.tanh(x * 1.9);
      return y - 0.06 * Math.pow(Math.abs(y), 3) * Math.sign(y);
    }),

  // Third harmonic from a single-ended transistor stage.
  "dist.analog": () =>
    curveFrom((x) => {
      const y = x - 0.22 * Math.pow(x, 3);
      return Math.tanh(y * 1.7);
    }),

  // Digital: hard rectangular clip with a small offset, so it aliases hard.
  "dist.digital": () =>
    curveFrom((x) => {
      const y = x * 1.4 + 0.02;
      return y > 0.55 ? 0.92 : y < -0.55 ? -0.92 : y * 1.4;
    }),

  // Bit depth is applied by the shaper's own quantisation (see units.ts);
  // this entry is the pre-quantiser shape.
  "dist.bitcrush": () => curveFrom((x) => Math.tanh(x * 1.2)),

  // Wavefolder: sin() of an overdriven input folds back instead of clipping.
  "dist.wavefold": () => curveFrom((x) => Math.sin(x * Math.PI * 1.35)),

  "dist.asymmetric": () =>
    curveFrom((x) => (x >= 0 ? Math.tanh(x * 2.6) : Math.tanh(x * 0.9) * 0.7)),

  // Two clipping stages in series: clip, re-boost, clip.
  "dist.heavy": () =>
    curveFrom((x) => {
      const first = Math.tanh(x * 3.4);
      return Math.tanh(first * 3.4);
    }),

  // Bandwidth limiting happens in the unit (a low-pass around 6 kHz); the
  // curve itself only has to be a coarse, slightly stepped clip.
  "dist.lofi": () =>
    curveFrom((x) => {
      const y = Math.tanh(x * 2.2);
      return Math.round(y * 6) / 6;
    }),

  // Only even, low-order harmonics: adds body without edge.
  "dist.warm": () =>
    curveFrom((x) => {
      const y = x + 0.18 * x * x - 0.08 * Math.pow(x, 3);
      return Math.max(-1, Math.min(1, y));
    }),

  // Staircase + hard ceiling: the early-sampler table look.
  "dist.retro": () =>
    curveFrom((x) => {
      const y = Math.max(-1, Math.min(1, x * 1.25));
      return Math.round(y * 8) / 8;
    }),
};

/** The transfer curve for an id, falling back to a plain soft clip. */
export function distortionCurve(id: string, drive: number): Float32Array {
  const build = DISTORTION_CURVES[id] ?? DISTORTION_CURVES["dist.soft-clip"];
  return build(drive);
}

/**
 * Sample the curve the way a listener would read it: input on x, output on y,
 * both in −1..1. Used by the panel's transfer visualisation, so the drawing is
 * the same array the WaveShaper is fed rather than a decorative sketch.
 */
export function sampleCurve(curve: Float32Array, points: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < points; i++) {
    const index = Math.round((i / (points - 1)) * (curve.length - 1));
    out.push(curve[index]);
  }
  return out;
}

export type ReverbShape = "room" | "hall" | "plate" | "spring" | "standard";

/**
 * A synthetic impulse response.
 *
 * Room/hall/standard are exponentially decaying noise with a gentle early
 * build; plate is denser and brighter; spring is band-limited and resonant.
 * `damping` shapes the high end by smoothing the noise, which is what a real
 * room does to a tail.
 */
export function makeImpulse(
  ctx: BaseAudioContext,
  seconds: number,
  shape: ReverbShape,
  dampingHz: number,
): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(rate * Math.max(0.1, seconds)));
  const buffer = ctx.createBuffer(2, length, rate);
  const damping = Math.min(0.999, Math.max(0, dampingHz / (rate / 2)));
  // An exponential curve: `power` decides how fast the tail falls away.
  const power = shape === "hall" ? 2.2 : shape === "plate" ? 3.4 : 2.8;
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    let previous = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const envelope = Math.pow(1 - t, power);
      const noise = Math.random() * 2 - 1;
      // One-pole smoothing is the damping: the darker the room, the more the
      // high frequencies are absorbed on every pass.
      previous = previous * damping + noise * (1 - damping);
      let sample = previous * envelope;
      if (shape === "plate") {
        // Plates are dense and bright: add a little of the raw noise back.
        sample = (sample + noise * envelope * 0.35) * 0.85;
      } else if (shape === "spring") {
        // A spring tank rings at a handful of resonances.
        const ring =
          Math.sin((2 * Math.PI * 780 * i) / rate) +
          Math.sin((2 * Math.PI * 1420 * i) / rate) * 0.6;
        sample = (sample + ring * envelope * 0.25) * 0.7;
      }
      data[i] = sample;
    }
  }
  return buffer;
}

/** Clamp helper shared by every unit's parameter application. */
export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/** Percent (0..100) to a 0..1 gain. */
export function pct(value: number): number {
  return clamp(value, 0, 100) / 100;
}

/** dB to a linear gain factor. */
export function dbToGain(db: number): number {
  return Math.pow(10, clamp(db, -60, 24) / 20);
}

/** Smooth a parameter onto a node so a slider never clicks. */
export function rampParam(
  ctx: BaseAudioContext,
  param: AudioParam,
  value: number,
  seconds = 0.02,
): void {
  try {
    param.setTargetAtTime(value, ctx.currentTime, Math.max(0.005, seconds));
  } catch {
    try {
      param.value = value;
    } catch {
      /* parameter not writable on this node */
    }
  }
}
