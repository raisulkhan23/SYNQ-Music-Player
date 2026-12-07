/**
 * Listening presets and chain recipes.
 *
 * A preset here is a full chain state: which effects, in what order, with what
 * parameters. They are genuinely different settings, not the same EQ curve
 * under different names. Every value is written in the units the catalog
 * declares (percent, dB, Hz, ms), and `makeChain()` fills anything missing from
 * the effect's defaults so a preset can never produce an invalid node value.
 */

import { fxDefaults, fxDefinition, type FxChainState, type FxInstance } from "./catalog";

export interface FxPreset {
  id: string;
  label: string;
  group: "Listening" | "Bass" | "Styles" | "Experimental";
  /** One line, says what it does to the sound. */
  summary: string;
  chain: FxChainRecipe;
}

export type FxChainRecipe = {
  bypass?: boolean;
  effects: {
    id: string;
    /** Instance key, so one preset can hold two of the same effect. */
    key?: string;
    params?: Record<string, number>;
  }[];
};

/**
 * Build a chain state from a recipe. Missing parameters come from the catalog
 * defaults, and the order is the recipe's array order — which is what makes
 * "EQ before distortion" and "distortion before EQ" different presets.
 */
export function makeChain(recipe: FxChainRecipe): FxChainState {
  const order: string[] = [];
  const instances: Record<string, FxInstance> = {};
  recipe.effects.forEach((effect, index) => {
    const key = effect.key ?? `${effect.id}#${index}`;
    order.push(key);
    const params = { ...fxDefaults(effect.id) };
    const definition = fxDefinition(effect.id);
    for (const [name, value] of Object.entries(effect.params ?? {})) {
      const spec = definition?.params.find((entry: { key: string }) => entry.key === name);
      // Clamp to the catalog range: a preset is data, and a typo in it must
      // never push an AudioParam outside what the effect declares.
      params[name] = spec ? Math.min(spec.max, Math.max(spec.min, value)) : value;
    }
    instances[key] = { id: effect.id, enabled: true, params };
  });
  return { bypass: recipe.bypass ?? false, order, instances };
}


export const FX_PRESETS: FxPreset[] = [
  // --- general listening ---------------------------------------------------
  {
    id: "flat",
    label: "Flat",
    group: "Listening",
    summary: "No processing. The mix as it was mastered.",
    chain: { effects: [] },
  },
  {
    id: "balanced",
    label: "Balanced",
    group: "Listening",
    summary: "A touch of low lift and presence, nothing pushed.",
    chain: {
      effects: [
        { id: "filt.bass-boost", params: { gain: 3 } },
        { id: "filt.mid-boost", params: { gain: 1.5, freq: 1800 } },
        { id: "filt.treble-boost", params: { gain: 2 } },
      ],
    },
  },
  {
    id: "warm",
    label: "Warm",
    group: "Listening",
    summary: "Tape saturation and a softer top end.",
    chain: {
      effects: [
        { id: "dist.tape", params: { drive: 32, mix: 55, tone: 7000, output: -2 } },
        { id: "filt.bass-boost", params: { gain: 2.5 } },
        { id: "filt.treble-boost", params: { gain: -2 } },
      ],
    },
  },
  {
    id: "natural",
    label: "Natural",
    group: "Listening",
    summary: "Gentle compression only, so levels even out.",
    chain: {
      effects: [
        {
          id: "dyn.compressor",
          params: { threshold: -20, ratio: 2, attack: 20, release: 260, makeup: 2 },
        },
      ],
    },
  },
  {
    id: "clear",
    label: "Clear",
    group: "Listening",
    summary: "Presence lift and a clean high-pass to remove mud.",
    chain: {
      effects: [
        { id: "filt.high-pass", params: { freq: 45, q: 0.7 } },
        { id: "filt.mid-boost", params: { gain: 3, freq: 2200 } },
        { id: "dyn.exciter", params: { amount: 18, freq: 5000 } },
      ],
    },
  },
  {
    id: "detailed",
    label: "Detailed",
    group: "Listening",
    summary: "Exciter and a wider image for quiet listening.",
    chain: {
      effects: [
        { id: "dyn.exciter", params: { amount: 30, freq: 3800 } },
        { id: "stereo.enhancer", params: { width: 135, bass: 70 } },
        {
          id: "dyn.compressor",
          params: { threshold: -24, ratio: 2.5, attack: 25, release: 300, makeup: 2 },
        },
      ],
    },
  },
  {
    id: "studio-monitor",
    label: "Studio monitor",
    group: "Listening",
    summary: "Flat EQ, tight dynamics, no colour.",
    chain: {
      effects: [
        { id: "filt.high-pass", params: { freq: 35, q: 0.7 } },
        { id: "dyn.limiter", params: { threshold: -1, release: 40 } },
      ],
    },
  },

  // --- bass ----------------------------------------------------------------
  {
    id: "deep-bass",
    label: "Deep bass",
    group: "Bass",
    summary: "Sub weight under 60 Hz, kept clean.",
    chain: {
      effects: [
        { id: "filt.sub-bass", params: { gain: 8 } },
        { id: "filt.low-pass", params: { freq: 16000, q: 0.7 } },
      ],
    },
  },
  {
    id: "extra-bass",
    label: "Extra bass",
    group: "Bass",
    summary: "Shelf lift plus a compressor to keep it controlled.",
    chain: {
      effects: [
        { id: "filt.bass-boost", params: { gain: 11 } },
        {
          id: "dyn.compressor",
          params: { threshold: -26, ratio: 3, attack: 15, release: 200, makeup: 3 },
        },
      ],
    },
  },
  {
    id: "sub-bass",
    label: "Sub-bass",
    group: "Bass",
    summary: "Weight below the bassline, with the top rolled back.",
    chain: {
      effects: [
        { id: "filt.sub-bass", params: { gain: 12 } },
        { id: "filt.low-pass", params: { freq: 11000, q: 0.7 } },
      ],
    },
  },
  {
    id: "punchy-bass",
    label: "Punchy bass",
    group: "Bass",
    summary: "Transient shaper and compression for attack, not rumble.",
    chain: {
      effects: [
        { id: "dyn.transient", params: { attack: 55, release: -20 } },
        { id: "filt.bass-boost", params: { gain: 5 } },
        {
          id: "dyn.compressor",
          params: { threshold: -22, ratio: 4, attack: 6, release: 140, makeup: 3 },
        },
      ],
    },
  },
  {
    id: "bass-heavy",
    label: "Bass heavy",
    group: "Bass",
    summary: "A lot of low end with harmonic colour so it survives small speakers.",
    chain: {
      effects: [
        { id: "filt.bass-boost", params: { gain: 10 } },
        { id: "dist.warm", params: { drive: 40, mix: 35, tone: 8000, output: -4 } },
        { id: "filt.treble-boost", params: { gain: -3 } },
      ],
    },
  },
  {
    id: "warm-bass",
    label: "Warm bass",
    group: "Bass",
    summary: "Tube saturation on the low lift.",
    chain: {
      effects: [
        { id: "filt.bass-boost", params: { gain: 6 } },
        { id: "dist.tube", params: { drive: 38, mix: 30, tone: 6000, output: -3 } },
      ],
    },
  },

  // --- styles --------------------------------------------------------------
  {
    id: "electronic",
    label: "Electronic",
    group: "Styles",
    summary: "Wide, bright, compressed. Built for synths.",
    chain: {
      effects: [
        { id: "filt.bass-boost", params: { gain: 6 } },
        { id: "stereo.width", params: { width: 135 } },
        { id: "filt.treble-boost", params: { gain: 4 } },
      ],
    },
  },
  {
    id: "edm",
    label: "EDM",
    group: "Styles",
    summary: "Sidechained feel from a fast compressor and a pumping tremolo.",
    chain: {
      effects: [
        { id: "filt.bass-boost", params: { gain: 8 } },
        {
          id: "dyn.compressor",
          params: { threshold: -28, ratio: 6, attack: 3, release: 120, makeup: 4 },
        },
        { id: "mod.tremolo", params: { rate: 4, depth: 12, mix: 100 } },
      ],
    },
  },
  {
    id: "house",
    label: "House",
    group: "Styles",
    summary: "Warm low end, gentle top, controlled dynamics.",
    chain: {
      effects: [
        { id: "filt.bass-boost", params: { gain: 5 } },
        { id: "dist.tape", params: { drive: 22, mix: 30, tone: 9000, output: -2 } },
        { id: "dyn.compressor", params: { threshold: -20, ratio: 3, attack: 12, release: 180, makeup: 2 } },
      ],
    },
  },
  {
    id: "techno",
    label: "Techno",
    group: "Styles",
    summary: "Hard low end and a long ping-pong delay for space.",
    chain: {
      effects: [
        { id: "filt.bass-boost", params: { gain: 7 } },
        { id: "time.ping-pong", params: { time: 260, feedback: 32, mix: 14, damping: 5000, width: 90 } },
        { id: "dyn.limiter", params: { threshold: -2, release: 60 } },
      ],
    },
  },
  {
    id: "hip-hop",
    label: "Hip-hop",
    group: "Styles",
    summary: "Sub lift, punch, and a touch of saturation on the low end.",
    chain: {
      effects: [
        { id: "filt.sub-bass", params: { gain: 7 } },
        { id: "dyn.transient", params: { attack: 45, release: -15 } },
        { id: "dist.warm", params: { drive: 28, mix: 25, tone: 7000, output: -3 } },
      ],
    },
  },
  {
    id: "rap",
    label: "Rap",
    group: "Styles",
    summary: "Vocals forward, bass controlled.",
    chain: {
      effects: [
        { id: "filt.mid-boost", params: { gain: 4, freq: 2400 } },
        { id: "filt.bass-boost", params: { gain: 4 } },
        { id: "dyn.compressor", params: { threshold: -24, ratio: 4, attack: 8, release: 160, makeup: 3 } },
      ],
    },
  },
  {
    id: "rock",
    label: "Rock",
    group: "Styles",
    summary: "Midrange push and tube drive.",
    chain: {
      effects: [
        { id: "dist.tube", params: { drive: 46, mix: 45, tone: 8000, output: -4 } },
        { id: "filt.mid-boost", params: { gain: 4, freq: 1400 } },
        { id: "filt.bass-boost", params: { gain: 3 } },
      ],
    },
  },
  {
    id: "metal",
    label: "Metal",
    group: "Styles",
    summary: "Heavy clipping with a scooped mid and a gated tail.",
    chain: {
      effects: [
        { id: "filt.high-pass", params: { freq: 90, q: 0.7 } },
        { id: "dist.heavy", params: { drive: 88, mix: 100, tone: 6000, output: -8 } },
        { id: "filt.mid-boost", params: { gain: -4, freq: 700 } },
        { id: "dyn.gate", params: { threshold: -54, attack: 2, release: 120 } },
      ],
    },
  },
  {
    id: "pop",
    label: "Pop",
    group: "Styles",
    summary: "Bright, even, and slightly wide.",
    chain: {
      effects: [
        { id: "filt.mid-boost", params: { gain: 2.5, freq: 2600 } },
        { id: "dyn.compressor", params: { threshold: -20, ratio: 3, attack: 10, release: 200, makeup: 2 } },
        { id: "stereo.width", params: { width: 120 } },
      ],
    },
  },
  {
    id: "classical",
    label: "Classical",
    group: "Styles",
    summary: "Hall reverb and a gentle top lift. No compression.",
    chain: {
      effects: [
        { id: "time.reverb-hall", params: { decay: 2.6, mix: 18, predelay: 30, damping: 7000, width: 80 } },
        { id: "filt.treble-boost", params: { gain: 1.5 } },
      ],
    },
  },
  {
    id: "jazz",
    label: "Jazz",
    group: "Styles",
    summary: "Room reverb, warm mids, almost no processing.",
    chain: {
      effects: [
        { id: "time.reverb-room", params: { decay: 1.2, mix: 15, predelay: 12, damping: 5000, width: 70 } },
        { id: "filt.mid-boost", params: { gain: 2, freq: 1200 } },
      ],
    },
  },
  {
    id: "acoustic",
    label: "Acoustic",
    group: "Styles",
    summary: "Light plate reverb and a touch of body.",
    chain: {
      effects: [
        { id: "filt.bass-boost", params: { gain: 2 } },
        { id: "time.reverb-plate", params: { decay: 1.4, mix: 16, predelay: 10, damping: 9000, width: 80 } },
      ],
    },
  },
  {
    id: "lo-fi",
    label: "Lo-fi",
    group: "Styles",
    summary: "Reduced bandwidth, tape wow, and a soft ceiling.",
    chain: {
      effects: [
        { id: "dist.lofi", params: { drive: 45, mix: 60, tone: 4200, output: -5, bits: 8 } },
        { id: "time.tape-delay", params: { time: 340, feedback: 22, mix: 12, damping: 3200, width: 55 } },
        { id: "filt.low-pass", params: { freq: 9000, q: 0.7 } },
      ],
    },
  },
  {
    id: "cinematic",
    label: "Cinematic",
    group: "Styles",
    summary: "Long hall, sub weight, and a wide image.",
    chain: {
      effects: [
        { id: "filt.sub-bass", params: { gain: 6 } },
        { id: "time.reverb-hall", params: { decay: 4.5, mix: 24, predelay: 55, damping: 5200, width: 100 } },
        { id: "stereo.enhancer", params: { width: 160, bass: 80 } },
      ],
    },
  },

  // --- experimental --------------------------------------------------------
  {
    id: "vintage-analog",
    label: "Vintage analog",
    group: "Experimental",
    summary: "Analog saturation with a warm shelf and a soft top.",
    chain: {
      effects: [
        { id: "dist.analog", params: { drive: 42, mix: 55, tone: 7500, output: -4 } },
        { id: "filt.bass-boost", params: { gain: 3 } },
      ],
    },
  },
  {
    id: "cassette",
    label: "Cassette",
    group: "Experimental",
    summary: "Tape saturation, wow, narrow band, low bit depth.",
    chain: {
      effects: [
        { id: "dist.tape", params: { drive: 55, mix: 70, tone: 5200, output: -5 } },
        { id: "dist.bitcrush", params: { drive: 20, bits: 10, downsample: 28, tone: 6000, mix: 45, output: -6 } },
        { id: "time.tape-delay", params: { time: 220, feedback: 18, mix: 10, damping: 3000, width: 40 } },
      ],
    },
  },
  {
    id: "retro-radio",
    label: "Retro radio",
    group: "Experimental",
    summary: "A narrow band-pass with drive, like an AM speaker.",
    chain: {
      effects: [
        { id: "filt.band-pass", params: { freq: 1500, q: 1.4, gain: 0 } },
        { id: "dist.overdrive", params: { drive: 45, mix: 65, tone: 4000, output: -4 } },
        { id: "dyn.compressor", params: { threshold: -30, ratio: 6, attack: 5, release: 120, makeup: 5 } },
      ],
    },
  },
  {
    id: "telephone",
    label: "Telephone",
    group: "Experimental",
    summary: "300 Hz to 3 kHz, nothing else.",
    chain: {
      effects: [
        { id: "filt.high-pass", params: { freq: 350, q: 1.1 } },
        { id: "filt.low-pass", params: { freq: 3200, q: 1.1 } },
        { id: "dist.overdrive", params: { drive: 20, mix: 30, tone: 3400, output: -3 } },
      ],
    },
  },
  {
    id: "underwater",
    label: "Underwater",
    group: "Experimental",
    summary: "Resonant low-pass sweeping under a long plate tail.",
    chain: {
      effects: [
        { id: "filt.resonant", params: { freq: 420, q: 9 } },
        { id: "mod.chorus", params: { rate: 0.22, depth: 70, mix: 55, stereo: 90 } },
        { id: "time.reverb-plate", params: { decay: 3.4, mix: 34, predelay: 25, damping: 3400, width: 100 } },
      ],
    },
  },
  {
    id: "dreamy",
    label: "Dreamy",
    group: "Experimental",
    summary: "Slow chorus and a long hall, top end softened.",
    chain: {
      effects: [
        { id: "mod.chorus", params: { rate: 0.35, depth: 65, mix: 60, stereo: 90 } },
        { id: "time.reverb-hall", params: { decay: 5, mix: 30, predelay: 40, damping: 4800, width: 100 } },
        { id: "filt.treble-boost", params: { gain: -3 } },
      ],
    },
  },
  {
    id: "psychedelic",
    label: "Psychedelic",
    group: "Experimental",
    summary: "Phaser into flanger, with an auto-pan on top.",
    chain: {
      effects: [
        { id: "mod.phaser", params: { rate: 0.28, depth: 80, mix: 60, stereo: 80, feedback: 45 } },
        { id: "mod.flanger", params: { rate: 0.18, depth: 70, mix: 40, stereo: 70, feedback: 55 } },
        { id: "mod.auto-pan", params: { rate: 0.22, depth: 70, mix: 100 } },
      ],
    },
  },
  {
    id: "glitch",
    label: "Glitch",
    group: "Experimental",
    summary: "Bitcrush with a fast tremolo gate and a short slapback.",
    chain: {
      effects: [
        { id: "dist.bitcrush", params: { drive: 60, bits: 4, downsample: 6, tone: 8000, mix: 80, output: -6 } },
        { id: "mod.tremolo", params: { rate: 9.5, depth: 80, mix: 100 } },
        { id: "time.slapback", params: { time: 90, feedback: 0, mix: 20, damping: 5000, width: 30 } },
      ],
    },
  },
  {
    id: "8-bit",
    label: "8-bit",
    group: "Experimental",
    summary: "Six-bit levels and a coarse sample rate.",
    chain: {
      effects: [
        {
          id: "dist.bitcrush",
          params: { drive: 35, bits: 6, downsample: 11, tone: 12000, mix: 100, output: -5 },
        },
        { id: "filt.high-pass", params: { freq: 120, q: 0.7 } },
      ],
    },
  },
  {
    id: "heavy-fuzz",
    label: "Heavy fuzz",
    group: "Experimental",
    summary: "Fuzz into a wavefolder, then a limiter to survive it.",
    chain: {
      effects: [
        { id: "filt.high-pass", params: { freq: 70, q: 0.7 } },
        { id: "dist.fuzz", params: { drive: 82, mix: 90, tone: 6500, output: -10 } },
        { id: "dist.wavefold", params: { drive: 55, mix: 60, tone: 7000, output: -6 } },
        { id: "dyn.limiter", params: { threshold: -2, release: 50 } },
      ],
    },
  },
  {
    id: "distorted-bass",
    label: "Distorted bass",
    group: "Experimental",
    summary: "Bass boost into fuzz, top end cut so it stays deep.",
    chain: {
      effects: [
        { id: "filt.bass-boost", params: { gain: 8 } },
        { id: "dist.fuzz", params: { drive: 70, mix: 55, tone: 3000, output: -8 } },
        { id: "filt.low-pass", params: { freq: 4200, q: 1.2 } },
      ],
    },
  },
  {
    id: "space-echo",
    label: "Space echo",
    group: "Experimental",
    summary: "Long tape delay with heavy feedback and a plate behind it.",
    chain: {
      effects: [
        { id: "time.tape-delay", params: { time: 420, feedback: 62, mix: 30, damping: 3600, width: 80 } },
        { id: "time.reverb-plate", params: { decay: 2.6, mix: 20, predelay: 30, damping: 6000, width: 90 } },
      ],
    },
  },
];

/** Groups in display order. */
export const FX_PRESET_GROUPS: FxPreset["group"][] = [
  "Listening",
  "Bass",
  "Styles",
  "Experimental",
];

export function presetById(id: string): FxPreset | undefined {
  return FX_PRESETS.find((preset) => preset.id === id);
}

/** Presets reduced to the fields a picker needs. */
export function presetIndex(): { id: string; label: string; group: string; summary: string }[] {
  return FX_PRESETS.map(({ id, label, group, summary }) => ({ id, label, group, summary }));
}
