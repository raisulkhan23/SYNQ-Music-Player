/**
 * The effect catalog: every effect SYNQ can process, what it does, and the
 * parameters a listener can change.
 *
 * This file is DATA ONLY. It is the single source of truth the engine builds
 * from (`units.ts`), the UI renders from, presets are written against, and the
 * persistence layer validates with. Adding an effect means adding one entry
 * here plus one builder in `units.ts`; no UI or store change is needed.
 *
 * Honesty rule: an effect appears here only when its builder really changes
 * the audio. There is no entry for an effect that would only move a slider.
 */

export type FxKind =
  | "distortion"
  | "time"
  | "modulation"
  | "filter"
  | "dynamics"
  | "stereo";

export type FxParamUnit = "db" | "ms" | "hz" | "pct" | "x" | "bits" | "khz" | "db/s";

export interface FxParamSpec {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  default: number;
  unit: FxParamUnit;
  /** Shown under the control; says what the value does to the sound. */
  hint?: string;
}

export interface FxDefinition {
  id: string;
  kind: FxKind;
  label: string;
  /** One sentence, concrete. Used in the effect list and the panel. */
  description: string;
  params: FxParamSpec[];
}

export const FX_KIND_LABELS: Record<FxKind, string> = {
  distortion: "Distortion and saturation",
  time: "Reverb and delay",
  modulation: "Modulation",
  filter: "Filters and tone",
  dynamics: "Dynamics",
  stereo: "Stereo",
};

const p = (
  key: string,
  label: string,
  min: number,
  max: number,
  step: number,
  def: number,
  unit: FxParamUnit,
  hint?: string,
): FxParamSpec => ({ key, label, min, max, step, default: def, unit, hint });

/** Parameters every distortion shares, so a new type is one curve away. */
const distortionParams = (
  extra: FxParamSpec[] = [],
  driveDefault = 55,
): FxParamSpec[] => [
  p("drive", "Drive", 0, 100, 1, driveDefault, "pct", "How hard the shaper is pushed"),
  p("tone", "Tone", 400, 16000, 50, 9000, "hz", "Low-pass after the shaper"),
  p("mix", "Mix", 0, 100, 1, 100, "pct", "Dry and shaped signal"),
  p("output", "Output", -24, 12, 1, -3, "db", "Level out of this effect"),
  ...extra,
];

/** Parameters shared by the delay family. */
const delayParams = (
  time: number,
  feedback: number,
  mix: number,
  damping = 6000,
): FxParamSpec[] => [
  p("time", "Time", 20, 1500, 5, time, "ms", "Space between repeats"),
  p("feedback", "Feedback", 0, 90, 1, feedback, "pct", "How long the repeats run"),
  p("mix", "Mix", 0, 100, 1, mix, "pct", "Level of the delayed signal"),
  p("damping", "Damping", 400, 16000, 50, damping, "hz", "Repeats get darker as they fade"),
  p("width", "Width", 0, 100, 1, 60, "pct", "Stereo spread of the repeats"),
];

/** Parameters shared by the reverb family. */
const reverbParams = (
  decay: number,
  mix: number,
  predelay: number,
  damping = 6000,
): FxParamSpec[] => [
  p("decay", "Decay", 0.2, 8, 0.1, decay, "x", "Length of the tail in seconds"),
  p("mix", "Mix", 0, 100, 1, mix, "pct", "Level of the wet signal"),
  p("predelay", "Pre-delay", 0, 150, 1, predelay, "ms", "Gap before the tail starts"),
  p("damping", "Damping", 500, 16000, 50, damping, "hz", "High end absorbed by the room"),
  p("width", "Width", 0, 100, 1, 80, "pct", "Stereo spread of the tail"),
];

const filterParams = (
  freq: number,
  q: number,
  gain = 0,
  extra: FxParamSpec[] = [],
): FxParamSpec[] => [
  p("freq", "Frequency", 20, 20000, 10, freq, "hz", "Where the filter acts"),
  p("q", "Resonance", 0.1, 20, 0.1, q, "x", "Emphasis at the cutoff"),
  p("gain", "Gain", -18, 18, 0.5, gain, "db", "Boost or cut"),
  ...extra,
];

const modParams = (rate: number, depth: number, mix = 50, feedback = 0): FxParamSpec[] => [
  p("rate", "Rate", 0.05, 12, 0.05, rate, "hz", "Speed of the movement"),
  p("depth", "Depth", 0, 100, 1, depth, "pct", "How far the movement travels"),
  p("mix", "Mix", 0, 100, 1, mix, "pct", "Dry and processed signal"),
  p("stereo", "Spread", 0, 100, 1, 60, "pct", "Left and right move apart"),
  ...(feedback > 0
    ? [p("feedback", "Feedback", 0, 90, 1, feedback, "pct", "Sharpens the effect")]
    : []),
];

export const FX_DEFINITIONS: FxDefinition[] = [
  // --- distortion and saturation ------------------------------------------
  {
    id: "dist.soft-clip",
    kind: "distortion",
    label: "Soft clip",
    description: "Rounds the peaks off smoothly, the gentlest way to add grit.",
    params: distortionParams([], 40),
  },
  {
    id: "dist.hard-clip",
    kind: "distortion",
    label: "Hard clip",
    description: "Squares off anything past the ceiling, for a tight, loud edge.",
    params: distortionParams([], 60),
  },
  {
    id: "dist.overdrive",
    kind: "distortion",
    label: "Overdrive",
    description: "Asymmetric soft clipping, the sound of a pushed guitar amp.",
    params: distortionParams([], 55),
  },
  {
    id: "dist.fuzz",
    kind: "distortion",
    label: "Fuzz",
    description: "Extreme asymmetric clipping that turns chords into buzz.",
    params: distortionParams([], 80),
  },
  {
    id: "dist.tube",
    kind: "distortion",
    label: "Tube saturation",
    description: "Even harmonics and a soft ceiling, warm without the fizz.",
    params: distortionParams([], 45),
  },
  {
    id: "dist.tape",
    kind: "distortion",
    label: "Tape saturation",
    description: "Compresses the peaks and rolls the top end off like tape.",
    params: distortionParams([], 35),
  },
  {
    id: "dist.analog",
    kind: "distortion",
    label: "Analog saturation",
    description: "Third-harmonic colour from a transistor-style stage.",
    params: distortionParams([], 50),
  },
  {
    id: "dist.digital",
    kind: "distortion",
    label: "Digital distortion",
    description: "Aliased, brittle clipping from overdriving a hard converter.",
    params: distortionParams([], 70),
  },
  {
    id: "dist.bitcrush",
    kind: "distortion",
    label: "Bitcrusher",
    description: "Reduces bit depth and sample rate for a broken-sampler sound.",
    params: distortionParams(
      [
        p("bits", "Bit depth", 2, 16, 1, 6, "bits", "Lower keeps fewer levels"),
        p("downsample", "Sample rate", 1, 48, 1, 12, "khz", "Lower holds each sample longer"),
      ],
      50,
    ),
  },
  {
    id: "dist.wavefold",
    kind: "distortion",
    label: "Wavefolder",
    description: "Folds the waveform back on itself instead of clipping it.",
    params: distortionParams([], 60),
  },
  {
    id: "dist.asymmetric",
    kind: "distortion",
    label: "Asymmetric",
    description: "Clips the top and bottom differently, adding odd harmonics.",
    params: distortionParams([], 55),
  },
  {
    id: "dist.heavy",
    kind: "distortion",
    label: "Heavy distortion",
    description: "Stacked clipping stages. Maximum weight, minimum subtlety.",
    params: distortionParams([], 85),
  },
  {
    id: "dist.lofi",
    kind: "distortion",
    label: "Lo-fi",
    description: "Narrow bandwidth and coarse levels, like a cheap sampler.",
    params: distortionParams(
      [p("bits", "Bit depth", 3, 16, 1, 8, "bits", "Lower keeps fewer levels")],
      45,
    ),
  },
  {
    id: "dist.warm",
    kind: "distortion",
    label: "Warm harmonics",
    description: "Low-order harmonics only, so it thickens without crunching.",
    params: distortionParams([], 30),
  },
  {
    id: "dist.retro",
    kind: "distortion",
    label: "Retro digital",
    description: "Stair-stepped levels with a thin top end, early sampler grit.",
    params: distortionParams(
      [p("bits", "Bit depth", 4, 14, 1, 7, "bits", "Lower keeps fewer levels")],
      55,
    ),
  },

  // --- reverb -------------------------------------------------------------
  {
    id: "time.reverb-room",
    kind: "time",
    label: "Room reverb",
    description: "A small, early-reflection space. Keeps the mix tight.",
    params: reverbParams(1.1, 30, 8, 5000),
  },
  {
    id: "time.reverb-hall",
    kind: "time",
    label: "Hall reverb",
    description: "Long, diffuse tail with a slow build.",
    params: reverbParams(3.2, 35, 40, 3800),
  },
  {
    id: "time.reverb-plate",
    kind: "time",
    label: "Plate reverb",
    description: "Bright and dense, the classic vocal plate.",
    params: reverbParams(1.8, 30, 12, 9000),
  },
  {
    id: "time.reverb-spring",
    kind: "time",
    label: "Spring reverb",
    description: "Twangy, band-limited tail like a guitar amp tank.",
    params: reverbParams(1.4, 30, 4, 3200),
  },
  {
    id: "time.reverb",
    kind: "time",
    label: "Reverb",
    description: "A balanced room of medium size for general listening.",
    params: reverbParams(2.2, 28, 20, 6000),
  },

  // --- delay --------------------------------------------------------------
  {
    id: "time.delay",
    kind: "time",
    label: "Delay",
    description: "Clean repeats at one tempo.",
    params: delayParams(320, 32, 26),
  },
  {
    id: "time.echo",
    kind: "time",
    label: "Echo",
    description: "Softer, darker repeats that sit behind the dry signal.",
    params: delayParams(300, 35, 22, 4000),
  },
  {
    id: "time.ping-pong",
    kind: "time",
    label: "Ping-pong delay",
    description: "Repeats bounce left to right instead of sitting in the middle.",
    params: delayParams(280, 40, 30, 7000),
  },
  {
    id: "time.tape-delay",
    kind: "time",
    label: "Tape delay",
    description: "Repeats with wow and a darker top end, like worn tape.",
    params: delayParams(380, 42, 26, 3500),
  },
  {
    id: "time.slapback",
    kind: "time",
    label: "Slapback",
    description: "One short, single repeat. Rockabilly, not dub.",
    params: delayParams(110, 0, 28, 8000),
  },

  // --- modulation ---------------------------------------------------------
  {
    id: "mod.chorus",
    kind: "modulation",
    label: "Chorus",
    description: "Detuned copies widen the sound without obvious movement.",
    params: modParams(0.9, 45, 45),
  },
  {
    id: "mod.flanger",
    kind: "modulation",
    label: "Flanger",
    description: "A moving comb filter, from a slow sweep to a jet whoosh.",
    params: modParams(0.35, 55, 50, 40),
  },
  {
    id: "mod.phaser",
    kind: "modulation",
    label: "Phaser",
    description: "Sweeping notches that swirl through the stereo field.",
    params: modParams(0.4, 60, 50, 35),
  },
  {
    id: "mod.tremolo",
    kind: "modulation",
    label: "Tremolo",
    description: "Rhythmic volume movement, no pitch change.",
    params: modParams(4, 55, 100),
  },
  {
    id: "mod.vibrato",
    kind: "modulation",
    label: "Vibrato",
    description: "Pitch wobbles while the volume stays steady.",
    params: modParams(5, 35, 100),
  },
  {
    id: "mod.rotary",
    kind: "modulation",
    label: "Rotary speaker",
    description: "Pan and tremolo together, like a spinning horn cabinet.",
    params: modParams(1.2, 60, 100),
  },
  {
    id: "mod.auto-pan",
    kind: "modulation",
    label: "Auto-pan",
    description: "Moves the whole signal across the speakers.",
    params: modParams(0.5, 80, 100),
  },
  {
    id: "mod.ring",
    kind: "modulation",
    label: "Ring modulation",
    description: "Multiplies the signal by a carrier. Metallic and inharmonic.",
    params: [
      p("rate", "Carrier", 20, 4000, 1, 420, "hz", "Frequency of the carrier"),
      p("depth", "Depth", 0, 100, 1, 60, "pct", "How much carrier reaches the mix"),
      p("mix", "Mix", 0, 100, 1, 55, "pct", "Dry and modulated signal"),
    ],
  },

  // --- filters ------------------------------------------------------------
  {
    id: "filt.low-pass",
    kind: "filter",
    label: "Low-pass",
    description: "Cuts everything above the cutoff.",
    params: filterParams(8000, 0.7),
  },
  {
    id: "filt.high-pass",
    kind: "filter",
    label: "High-pass",
    description: "Cuts everything below the cutoff, clearing rumble.",
    params: filterParams(120, 0.7),
  },
  {
    id: "filt.band-pass",
    kind: "filter",
    label: "Band-pass",
    description: "Keeps a band and drops what sits either side of it.",
    params: filterParams(1200, 1.2),
  },
  {
    id: "filt.notch",
    kind: "filter",
    label: "Notch",
    description: "Removes one narrow band. Aim it at a resonance.",
    params: filterParams(1000, 6),
  },
  {
    id: "filt.resonant",
    kind: "filter",
    label: "Resonant low-pass",
    description: "A low-pass with a peak at the cutoff that rings.",
    params: filterParams(2000, 12),
  },
  {
    id: "filt.auto-wah",
    kind: "filter",
    label: "Auto-wah",
    description: "The filter sweeps itself, following the LFO rate.",
    params: [
      p("rate", "Rate", 0.1, 8, 0.05, 1.6, "hz", "Speed of the sweep"),
      p("depth", "Depth", 0, 100, 1, 70, "pct", "Range of the sweep"),
      p("q", "Resonance", 1, 18, 0.1, 7, "x", "Sharpness of the peak"),
      p("mix", "Mix", 0, 100, 1, 100, "pct", "Dry and processed signal"),
    ],
  },
  {
    id: "filt.formant",
    kind: "filter",
    label: "Formant",
    description: "Three vocal-shaped peaks. Turns music into a vowel.",
    params: [
      p("freq", "Vowel", 200, 1200, 5, 500, "hz", "Moves the peaks together"),
      p("q", "Sharpness", 1, 16, 0.2, 6, "x", "How pronounced the peaks are"),
      p("mix", "Mix", 0, 100, 1, 70, "pct", "Dry and processed signal"),
    ],
  },
  {
    id: "filt.bass-boost",
    kind: "filter",
    label: "Bass boost",
    description: "Low shelf lift under 120 Hz.",
    params: [p("gain", "Gain", -18, 18, 0.5, 6, "db", "Lift or cut")],
  },
  {
    id: "filt.treble-boost",
    kind: "filter",
    label: "Treble boost",
    description: "High shelf lift above 6 kHz.",
    params: [p("gain", "Gain", -18, 18, 0.5, 5, "db", "Lift or cut")],
  },
  {
    id: "filt.mid-boost",
    kind: "filter",
    label: "Midrange boost",
    description: "Peaking lift around 1.8 kHz for presence.",
    params: [
      p("gain", "Gain", -18, 18, 0.5, 5, "db", "Lift or cut"),
      p("freq", "Centre", 200, 6000, 10, 1800, "hz", "Where the lift sits"),
    ],
  },
  {
    id: "filt.sub-bass",
    kind: "filter",
    label: "Sub-bass",
    description: "Adds weight under 60 Hz plus a gentle top-end cut.",
    params: [p("gain", "Depth", -18, 18, 0.5, 7, "db", "Weight under 60 Hz")],
  },

  // --- dynamics -----------------------------------------------------------
  {
    id: "dyn.compressor",
    kind: "dynamics",
    label: "Compressor",
    description: "Evens out the loud and quiet parts.",
    params: [
      p("threshold", "Threshold", -60, 0, 1, -22, "db", "Where compression starts"),
      p("ratio", "Ratio", 1, 20, 0.5, 3.5, "x", "How firmly peaks are held"),
      p("attack", "Attack", 0, 100, 1, 12, "ms", "How fast it clamps down"),
      p("release", "Release", 20, 1000, 10, 220, "ms", "How fast it lets go"),
      p("makeup", "Makeup", 0, 18, 0.5, 3, "db", "Level back after compressing"),
    ],
  },
  {
    id: "dyn.limiter",
    kind: "dynamics",
    label: "Limiter",
    description: "A hard ceiling so nothing clips past the top.",
    params: [
      p("threshold", "Ceiling", -24, 0, 0.5, -1.5, "db", "Highest level allowed"),
      p("release", "Release", 10, 400, 5, 60, "ms", "How fast it recovers"),
    ],
  },
  {
    id: "dyn.gate",
    kind: "dynamics",
    label: "Noise gate",
    description: "Silences anything quieter than the threshold.",
    params: [
      p("threshold", "Threshold", -80, -20, 1, -52, "db", "What counts as silence"),
      p("attack", "Attack", 0, 60, 1, 4, "ms", "How fast it opens"),
      p("release", "Release", 20, 800, 10, 180, "ms", "How fast it closes"),
    ],
  },
  {
    id: "dyn.exciter",
    kind: "dynamics",
    label: "Exciter",
    description: "Adds harmonics above 3 kHz so quiet detail cuts through.",
    params: [
      p("amount", "Amount", 0, 100, 1, 35, "pct", "Overall harmonic level"),
      p("freq", "Start", 1000, 12000, 100, 3200, "hz", "Where the harmonics begin"),
    ],
  },
  {
    id: "dyn.transient",
    kind: "dynamics",
    label: "Transient shaper",
    description: "Sharpens attacks or softens them, without touching the level.",
    params: [
      p("attack", "Attack", -100, 100, 1, 35, "pct", "Negative softens, positive sharpens"),
      p("release", "Sustain", -100, 100, 1, 0, "pct", "Negative tightens the tail"),
    ],
  },

  // --- stereo -------------------------------------------------------------
  {
    id: "stereo.width",
    kind: "stereo",
    label: "Stereo width",
    description: "Collapses to mono or pushes the sides wider.",
    params: [p("width", "Width", 0, 200, 1, 120, "pct", "100% is unchanged")],
  },
  {
    id: "stereo.enhancer",
    kind: "stereo",
    label: "Stereo enhancer",
    description: "Widens the sides and keeps the middle anchored.",
    params: [
      p("width", "Width", 100, 220, 1, 150, "pct", "How far the sides spread"),
      p("bass", "Bass mono", 0, 100, 1, 60, "pct", "Keeps low end centred"),
    ],
  },
];

/** Fast id → definition lookup. */
const BY_ID = new Map(FX_DEFINITIONS.map((d) => [d.id, d]));

export function fxDefinition(id: string): FxDefinition | undefined {
  return BY_ID.get(id);
}

/** A definition's default parameter set, as a fresh mutable object. */
export function fxDefaults(id: string): Record<string, number> {
  const def = BY_ID.get(id);
  if (!def) return {};
  const out: Record<string, number> = {};
  for (const param of def.params) out[param.key] = param.default;
  return out;
}

/** One configured effect in the chain. */
export interface FxInstance {
  /** The catalog id, e.g. "dist.tube". */
  id: string;
  enabled: boolean;
  params: Record<string, number>;
}

/**
 * The whole chain state. `order` lists every instance the user has added, in
 * processing order; a single instance cannot appear twice (two of the same
 * effect would need two ids, and the chain reuses nodes by id so that a slider
 * move never rebuilds them).
 */
export interface FxChainState {
  /** Master bypass: the chain is skipped entirely, configuration kept. */
  bypass: boolean;
  order: string[];
  instances: Record<string, FxInstance>;
}

export const EMPTY_FX_CHAIN: FxChainState = {
  bypass: false,
  order: [],
  instances: {},
};

/** True when at least one effect is enabled and the chain is not bypassed. */
export function fxChainActive(state: FxChainState | null | undefined): boolean {
  if (!state || state.bypass) return false;
  return state.order.some((id) => state.instances[id]?.enabled);
}

/** How many effects the chain is actively processing. */
export function fxActiveCount(state: FxChainState | null | undefined): number {
  if (!state || state.bypass) return 0;
  return state.order.filter((id) => state.instances[id]?.enabled).length;
}
