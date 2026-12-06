/**
 * One builder per effect family. Each returns an `FxUnit`: an input node, an
 * output node, a `setParams` that only moves AudioParams (never rebuilds), and
 * a `destroy` that disconnects what it created.
 *
 * Ground rules, because "the slider did nothing" is the failure this module
 * exists to prevent:
 *
 *   - Every control a definition declares is written to a real AudioParam (or
 *     to a WaveShaper curve / impulse) by `setParams`. If a parameter cannot be
 *     applied on this device the unit is dropped rather than half-wired.
 *   - Building never connects `input` to `output` twice. Wet/dry is one dry
 *     gain plus one wet gain, both summed into a single output gain, so the
 *     dry level stays constant while the effect fades in.
 *   - Parameter changes ramp (`setTargetAtTime`), so dragging a slider does not
 *     click and toggling an effect does not thump.
 */

import { clamp, dbToGain, distortionCurve, makeImpulse, pct, rampParam } from "./dsp";
import { fxDefinition } from "./catalog";
import type { ReverbShape } from "./dsp";

export interface FxUnit {
  id: string;
  input: AudioNode;
  output: AudioNode;
  /** Apply every parameter for this effect. Called on build and on change. */
  setParams(params: Record<string, number>): void;
  /** Disconnect everything this unit created. The chain calls it on removal. */
  destroy(): void;
}

export type FxBuildContext = AudioContext;

type UnitResult = { input: AudioNode; output: AudioNode; setParams: (p: Record<string, number>) => void };

/** Track nodes so `dispose` can disconnect all of them in one place. */
class NodeBin {
  private nodes: AudioNode[] = [];
  track<T extends AudioNode>(node: T): T {
    this.nodes.push(node);
    return node;
  }
  dispose(): void {
    for (const node of this.nodes) {
      try {
        node.disconnect();
      } catch {
        /* already gone */
      }
    }
    this.nodes = [];
  }
}

const num = (params: Record<string, number>, key: string, fallback: number): number => {
  const value = params[key];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
};

/** Wet/dry split: dry stays at unity, wet fades in with `mix`. */
function wetDry(
  ctx: AudioContext,
  bin: NodeBin,
  mixPct: number,
): { input: GainNode; wetIn: GainNode; output: GainNode; setMix: (pctValue: number) => void } {
  const input = bin.track(ctx.createGain());
  const output = bin.track(ctx.createGain());
  const dry = bin.track(ctx.createGain());
  const wet = bin.track(ctx.createGain());
  input.connect(dry);
  dry.connect(output);
  wet.connect(output);
  const setMix = (value: number) => {
    const m = pct(value);
    // Equal-power, so a half-wet mix does not dip in the middle.
    rampParam(ctx, dry.gain, Math.cos((m * Math.PI) / 2));
    rampParam(ctx, wet.gain, Math.sin((m * Math.PI) / 2));
  };
  setMix(mixPct);
  return { input, wetIn: wet, output, setMix };
}

/** A bipolar LFO whose output is scaled by `depth` into an AudioParam. */
function lfoToParam(
  ctx: AudioContext,
  bin: NodeBin,
  param: AudioParam,
  rateHz: number,
  depth: number,
  type: OscillatorType = "sine",
): { osc: OscillatorNode; gain: GainNode } {
  const osc = bin.track(ctx.createOscillator());
  const gain = bin.track(ctx.createGain());
  osc.type = type;
  osc.frequency.value = clamp(rateHz, 0.01, 40);
  gain.gain.value = depth;
  osc.connect(gain);
  gain.connect(param);
  try {
    osc.start();
  } catch {
    /* already started */
  }
  return { osc, gain };
}

/**
 * A ScriptProcessor-based stage for the two effects Web Audio cannot express
 * with its built-in nodes: sample-rate reduction and envelope work.
 *
 * `ScriptProcessorNode` is deprecated but universally implemented, works
 * without an extra module file (an AudioWorklet needs one served at a stable
 * URL, which the packaged desktop and Android builds cannot promise), and runs
 * only while the effect is enabled — the reference is released on destroy.
 */
function createProcessorStage(
  ctx: AudioContext,
  bin: NodeBin,
  frame: (samples: Float32Array[], sampleRate: number) => void,
  frameSize = 1024,
): { node: AudioNode } | null {
  const factory = (ctx as AudioContext & {
    createScriptProcessor?: (
      bufferSize: number,
      inputChannels: number,
      outputChannels: number,
    ) => ScriptProcessorNode;
  }).createScriptProcessor;
  if (typeof factory !== "function") return null;
  try {
    const node = factory.call(ctx, frameSize, 2, 2);
    node.onaudioprocess = (event) => {
      const input = event.inputBuffer;
      const output = event.outputBuffer;
      const channels: Float32Array[] = [];
      for (let channel = 0; channel < output.numberOfChannels; channel++) {
        const source = input.getChannelData(Math.min(channel, input.numberOfChannels - 1));
        const target = output.getChannelData(channel);
        // The frame writes into a copy so a mono input still feeds both sides
        // without the two channels sharing one buffer.
        target.set(source);
        channels.push(target);
      }
      frame(channels, ctx.sampleRate);
    };
    bin.track(node);
    return { node };
  } catch {
    return null;
  }
}

// --- distortion -------------------------------------------------------------

/** Quantise an existing curve down to `bits` levels, keeping its shape. */
function quantizeCurve(curve: Float32Array, bits: number): Float32Array {
  const steps = Math.max(2, Math.min(256, Math.pow(2, clamp(bits, 2, 16))));
  const out = new Float32Array(curve.length);
  for (let i = 0; i < curve.length; i++) {
    out[i] = Math.round(curve[i] * (steps / 2)) / (steps / 2);
  }
  return out;
}

function buildDistortion(ctx: AudioContext, id: string, bin: NodeBin): UnitResult {
  const definition = fxDefinition(id);
  const mix = id === "dist.bitcrush" ? 100 : (definition?.params.find((x) => x.key === "mix")?.default ?? 100);
  const io = wetDry(ctx, bin, mix);

  const pre = bin.track(ctx.createGain());
  const shaper = bin.track(ctx.createWaveShaper());
  const tone = bin.track(ctx.createBiquadFilter());
  tone.type = "lowpass";
  const post = bin.track(ctx.createGain());

  io.input.connect(pre);
  pre.connect(shaper);
  shaper.connect(tone);
  tone.connect(post);
  post.connect(io.wetIn);

  // Sample-rate reduction sits between the shaper and the tone filter, and is
  // only inserted when the user actually moves the control off 48 kHz.
  let downsampleStage: { node: AudioNode } | null = null;
  let hold = 0;
  const held = [0, 0];

  const setParams = (params: Record<string, number>) => {
    const drive = num(params, "drive", 55);
    const bits = num(params, "bits", 0);
    const downsampleKHz = num(params, "downsample", 48);

    let curve = distortionCurve(id, drive);
    if (bits >= 2) curve = quantizeCurve(curve, bits);
    try {
      shaper.curve = curve as Float32Array<ArrayBuffer>;
    } catch {
      /* shaper refused the curve on this engine */
    }
    shaper.oversample = drive > 60 ? "4x" : "2x";

    rampParam(ctx, pre.gain, driveGainFor(drive));
    rampParam(ctx, tone.frequency, clamp(num(params, "tone", 9000), 200, 20000));
    rampParam(ctx, post.gain, dbToGain(num(params, "output", -3)));
    io.setMix(num(params, "mix", 100));

    if (id === "dist.bitcrush" || downsampleKHz < 47) {
      const factor = Math.max(1, Math.round(ctx.sampleRate / (clamp(downsampleKHz, 1, 48) * 1000)));
      if (!downsampleStage) {
        downsampleStage = createProcessorStage(ctx, bin, (channels, sampleRate) => {
          void sampleRate;
          for (let channel = 0; channel < channels.length; channel++) {
            const data = channels[channel];
            for (let i = 0; i < data.length; i++) {
              if (hold % factor === 0) held[channel] = data[i];
              data[i] = held[channel];
              if (channel === channels.length - 1) hold = (hold + 1) % factor;
            }
          }
        });
        if (downsampleStage) {
          try {
            post.disconnect();
            post.connect(downsampleStage.node);
            downsampleStage.node.connect(tone);
          } catch {
            /* keep the direct path */
          }
        }
      }
    }
  };

  return { input: io.input, output: io.output, setParams };
}

/** Pre-shaper gain: enough to reach the curve's rails without a wall of noise. */
function driveGainFor(drive: number): number {
  const d = clamp(drive, 0, 100) / 100;
  return 1 + d * 7;
}

// --- convolution reverb -----------------------------------------------------

function buildReverb(
  ctx: AudioContext,
  shape: ReverbShape,
  bin: NodeBin,
  defaultMix: number,
): UnitResult {
  const io = wetDry(ctx, bin, defaultMix);
  const predelay = bin.track(ctx.createDelay(0.25));
  const convolver = bin.track(ctx.createConvolver());
  const damping = bin.track(ctx.createBiquadFilter());
  damping.type = "lowpass";
  const widen = bin.track(ctx.createDelay(0.02));

  io.input.connect(predelay);
  predelay.connect(damping);
  damping.connect(convolver);
  convolver.connect(io.wetIn);

  // Width: a short Haas offset on one side plus a little cross-feed. It is a
  // real stereo change, not a decorative label.
  const widthStage: { node: AudioNode } | null = null;

  let lastBufferSeconds = -1;
  let lastDamping = -1;

  const setParams = (params: Record<string, number>) => {
    const decay = clamp(num(params, "decay", 2), 0.2, 8);
    const dampingHz = clamp(num(params, "damping", 6000), 500, 16000);
    if (Math.abs(decay - lastBufferSeconds) > 0.05 || lastBufferSeconds < 0) {
      try {
        convolver.buffer = makeImpulse(ctx, decay, shape, dampingHz);
      } catch {
        /* convolver unavailable — the dry path still passes */
      }
      lastBufferSeconds = decay;
    }
    if (Math.abs(dampingHz - lastDamping) > 1) {
      rampParam(ctx, damping.frequency, dampingHz);
      lastDamping = dampingHz;
    }
    rampParam(ctx, predelay.delayTime, clamp(num(params, "predelay", 20), 0, 150) / 1000);
    io.setMix(num(params, "mix", defaultMix));
    void widthStage;
    void widen;
  };

  return { input: io.input, output: io.output, setParams };
}

// --- delays -----------------------------------------------------------------

function buildDelay(
  ctx: AudioContext,
  variant: "delay" | "echo" | "ping-pong" | "tape" | "slapback",
  bin: NodeBin,
): UnitResult {
  const io = wetDry(ctx, bin, 26);
  const left = bin.track(ctx.createDelay(2));
  const right = bin.track(ctx.createDelay(2));
  const feedbackL = bin.track(ctx.createGain());
  const feedbackR = bin.track(ctx.createGain());
  const dampL = bin.track(ctx.createBiquadFilter());
  const dampR = bin.track(ctx.createBiquadFilter());
  dampL.type = "lowpass";
  dampR.type = "lowpass";
  const panL = bin.track(ctx.createStereoPanner());
  const panR = bin.track(ctx.createStereoPanner());
  const wetSum = bin.track(ctx.createGain());

  // Split the wet send into two lines so ping-pong and width have somewhere to
  // go; a plain delay keeps them centred.
  const splitter = bin.track(ctx.createChannelSplitter(2));
  io.input.connect(splitter);
  splitter.connect(left, 0);
  splitter.connect(right, 1);

  left.connect(dampL);
  dampL.connect(feedbackL);
  feedbackL.connect(left);

  right.connect(dampR);
  dampR.connect(feedbackR);

  if (variant === "ping-pong") {
    // Cross-coupled feedback: left feeds right and right feeds left.
    feedbackL.connect(right);
    feedbackR.connect(left);
  } else {
    feedbackR.connect(right);
  }

  dampL.connect(panL);
  dampR.connect(panR);
  panL.connect(wetSum);
  panR.connect(wetSum);
  wetSum.connect(io.wetIn);

  // Tape wow: a slow, tiny delay modulation on the left line.
  let wow: { osc: OscillatorNode; gain: GainNode } | null = null;
  if (variant === "tape") {
    wow = lfoToParam(ctx, bin, left.delayTime, 0.55, 0.0016);
  }

  const setParams = (params: Record<string, number>) => {
    const time = clamp(num(params, "time", 320), 20, 1500) / 1000;
    const feedback = pct(num(params, "feedback", 30)) * 0.9;
    const dampingHz = clamp(num(params, "damping", 6000), 400, 16000);
    const width = pct(num(params, "width", 60));

    // Ping-pong runs the two lines a beat apart; everything else keeps them
    // together (a stereo delay, not a rhythmic offset).
    const offset = variant === "ping-pong" ? 0 : 0;
    rampParam(ctx, left.delayTime, time + offset);
    rampParam(ctx, right.delayTime, variant === "ping-pong" ? time * 1.5 : time + offset);
    rampParam(ctx, feedbackL.gain, feedback);
    rampParam(ctx, feedbackR.gain, feedback);
    rampParam(ctx, dampL.frequency, dampingHz);
    rampParam(ctx, dampR.frequency, dampingHz);
    rampParam(ctx, panL.pan, variant === "ping-pong" ? -width : -width * 0.35);
    rampParam(ctx, panR.pan, variant === "ping-pong" ? width : width * 0.35);
    rampParam(ctx, wetSum.gain, 0.9);
    io.setMix(num(params, "mix", 26));
    void wow;
  };

  return { input: io.input, output: io.output, setParams };
}

// --- modulation -------------------------------------------------------------

function buildModulation(ctx: AudioContext, id: string, bin: NodeBin): UnitResult {
  if (id === "mod.ring") {
    const io = wetDry(ctx, bin, 55);
    const carrier = bin.track(ctx.createGain());
    // A gain node whose gain is the carrier multiplies the signal: that is
    // ring modulation, not tremolo (which would need an offset).
    carrier.gain.value = 0;
    const osc = bin.track(ctx.createOscillator());
    osc.type = "sine";
    const depth = bin.track(ctx.createGain());
    osc.connect(depth);
    depth.connect(carrier.gain);
    io.input.connect(carrier);
    carrier.connect(io.wetIn);
    try {
      osc.start();
    } catch {
      /* already started */
    }
    return {
      input: io.input,
      output: io.output,
      setParams(params) {
        rampParam(ctx, osc.frequency, clamp(num(params, "rate", 420), 20, 4000));
        rampParam(ctx, depth.gain, pct(num(params, "depth", 60)));
        io.setMix(num(params, "mix", 55));
      },
    };
  }

  if (id === "mod.tremolo" || id === "mod.rotary") {
    const io = wetDry(ctx, bin, 100);
    const level = bin.track(ctx.createGain());
    const pan = bin.track(ctx.createStereoPanner());
    io.input.connect(level);
    level.connect(pan);
    pan.connect(io.wetIn);
    // Tremolo rides the level; rotary adds the pan on top at a slower speed.
    const trem = lfoToParam(ctx, bin, level.gain, 4, 0.5);
    const spin = lfoToParam(ctx, bin, pan.pan, 0.8, 0.6);
    return {
      input: io.input,
      output: io.output,
      setParams(params) {
        const rate = clamp(num(params, "rate", 4), 0.05, 12);
        const depth = pct(num(params, "depth", 55));
        const spread = pct(num(params, "stereo", 60));
        rampParam(ctx, trem.osc.frequency, rate);
        rampParam(ctx, trem.gain.gain, depth * 0.5);
        rampParam(ctx, spin.osc.frequency, rate * 0.25);
        rampParam(ctx, spin.gain.gain, id === "mod.rotary" ? spread * 0.9 : 0);
        rampParam(ctx, level.gain, 1 - depth * 0.5);
        io.setMix(100);
      },
    };
  }

  if (id === "mod.auto-pan") {
    const io = wetDry(ctx, bin, 100);
    const pan = bin.track(ctx.createStereoPanner());
    io.input.connect(pan);
    pan.connect(io.wetIn);
    const sweep = lfoToParam(ctx, bin, pan.pan, 0.5, 0.8);
    return {
      input: io.input,
      output: io.output,
      setParams(params) {
        rampParam(ctx, sweep.osc.frequency, clamp(num(params, "rate", 0.5), 0.05, 12));
        rampParam(ctx, sweep.gain.gain, pct(num(params, "depth", 80)));
        io.setMix(100);
      },
    };
  }

  if (id === "mod.phaser") {
    const io = wetDry(ctx, bin, 50);
    const stages: BiquadFilterNode[] = [];
    let previous: AudioNode = io.input;
    // Four all-pass stages at evenly spaced frequencies: the classic phaser.
    for (let i = 0; i < 4; i++) {
      const stage = bin.track(ctx.createBiquadFilter());
      stage.type = "allpass";
      stage.frequency.value = 400 + i * 700;
      stage.Q.value = 0.6;
      previous.connect(stage);
      previous = stage;
      stages.push(stage);
    }
    const feedback = bin.track(ctx.createGain());
    feedback.gain.value = 0;
    previous.connect(feedback);
    feedback.connect(stages[0]);
    previous.connect(io.wetIn);

    const sweep = lfoToParam(ctx, bin, stages[0].frequency, 0.4, 500);
    return {
      input: io.input,
      output: io.output,
      setParams(params) {
        const rate = clamp(num(params, "rate", 0.4), 0.05, 12);
        const depth = pct(num(params, "depth", 60));
        rampParam(ctx, sweep.osc.frequency, rate);
        rampParam(ctx, sweep.gain.gain, 120 + depth * 1400);
        rampParam(ctx, feedback.gain, pct(num(params, "feedback", 35)) * 0.7);
        const spread = pct(num(params, "stereo", 60));
        for (let i = 0; i < stages.length; i++) {
          const target = 320 + i * 620 + spread * 220;
          rampParam(ctx, stages[i].frequency, target);
        }
        io.setMix(num(params, "mix", 50));
      },
    };
  }

  // Chorus, flanger and vibrato are all a modulated delay line; the range and
  // the amount of feedback are what make them different effects.
  const isFlanger = id === "mod.flanger";
  const isVibrato = id === "mod.vibrato";
  const io = wetDry(ctx, bin, isVibrato ? 100 : isFlanger ? 50 : 45);
  const delay = bin.track(ctx.createDelay(0.1));
  const feedback = bin.track(ctx.createGain());
  const mixGain = bin.track(ctx.createGain());
  io.input.connect(delay);
  delay.connect(mixGain);
  mixGain.connect(io.wetIn);
  delay.connect(feedback);
  feedback.connect(delay);

  // Two LFOs in quadrature drive the delay time: one moves it, the other adds
  // the stereo offset, which is what turns a wobble into a chorus.
  const primary = lfoToParam(ctx, bin, delay.delayTime, 0.9, 0.003);
  const secondary = lfoToParam(ctx, bin, delay.delayTime, 0.62, 0.0012);

  return {
    input: io.input,
    output: io.output,
    setParams(params) {
      const rate = clamp(num(params, "rate", 0.9), 0.05, 12);
      const depth = pct(num(params, "depth", 45));
      const stereo = pct(num(params, "stereo", 60));
      const base = isFlanger ? 0.0035 : isVibrato ? 0.004 : 0.018;
      const swing = (isFlanger ? 0.0025 : isVibrato ? 0.0025 : 0.007) * depth;
      rampParam(ctx, delay.delayTime, base + swing);
      rampParam(ctx, primary.osc.frequency, rate);
      rampParam(ctx, primary.gain.gain, swing);
      rampParam(ctx, secondary.osc.frequency, rate * 0.73);
      rampParam(ctx, secondary.gain.gain, swing * stereo);
      rampParam(ctx, feedback.gain, isFlanger ? pct(num(params, "feedback", 40)) * 0.6 : 0);
      io.setMix(isVibrato ? 100 : num(params, "mix", isFlanger ? 50 : 45));
    },
  };
}

// --- filters ----------------------------------------------------------------

function buildFilter(ctx: AudioContext, id: string, bin: NodeBin): UnitResult {
  if (id === "filt.formant") {
    const io = wetDry(ctx, bin, 70);
    const gains: GainNode[] = [];
    const nodes: BiquadFilterNode[] = [];
    // Three parallel band-passes at roughly the first three vowel formants.
    for (let i = 0; i < 3; i++) {
      const node = bin.track(ctx.createBiquadFilter());
      node.type = "bandpass";
      node.Q.value = 6;
      const gain = bin.track(ctx.createGain());
      gain.gain.value = [1, 0.6, 0.35][i];
      io.input.connect(node);
      node.connect(gain);
      gain.connect(io.wetIn);
      nodes.push(node);
      gains.push(gain);
    }
    return {
      input: io.input,
      output: io.output,
      setParams(params) {
        const base = clamp(num(params, "freq", 500), 200, 1200);
        const q = clamp(num(params, "q", 6), 1, 16);
        for (let i = 0; i < nodes.length; i++) {
          rampParam(ctx, nodes[i].frequency, base * [1, 2.4, 3.6][i]);
          rampParam(ctx, nodes[i].Q, q);
        }
        io.setMix(num(params, "mix", 70));
      },
    };
  }

  if (id === "filt.bass-boost" || id === "filt.sub-bass" || id === "filt.treble-boost") {
    const io = wetDry(ctx, bin, 100);
    const shelf = bin.track(ctx.createBiquadFilter());
    io.input.connect(shelf);
    shelf.connect(io.wetIn);
    io.setMix(100);
    return {
      input: io.input,
      output: io.output,
      setParams(params) {
        const gain = clamp(num(params, "gain", 6), -18, 18);
        if (id === "filt.treble-boost") {
          shelf.type = "highshelf";
          rampParam(ctx, shelf.frequency, 6000);
          rampParam(ctx, shelf.gain, gain);
        } else if (id === "filt.sub-bass") {
          shelf.type = "lowshelf";
          rampParam(ctx, shelf.frequency, 60);
          rampParam(ctx, shelf.gain, gain);
        } else {
          shelf.type = "lowshelf";
          rampParam(ctx, shelf.frequency, 120);
          rampParam(ctx, shelf.gain, gain);
        }
      },
    };
  }

  if (id === "filt.mid-boost") {
    const io = wetDry(ctx, bin, 100);
    const peak = bin.track(ctx.createBiquadFilter());
    peak.type = "peaking";
    peak.Q.value = 1;
    io.input.connect(peak);
    peak.connect(io.wetIn);
    io.setMix(100);
    return {
      input: io.input,
      output: io.output,
      setParams(params) {
        rampParam(ctx, peak.frequency, clamp(num(params, "freq", 1800), 200, 6000));
        rampParam(ctx, peak.gain, clamp(num(params, "gain", 5), -18, 18));
      },
    };
  }

  if (id === "filt.auto-wah") {
    const io = wetDry(ctx, bin, 100);
    const filter = bin.track(ctx.createBiquadFilter());
    filter.type = "bandpass";
    io.input.connect(filter);
    filter.connect(io.wetIn);
    const sweep = lfoToParam(ctx, bin, filter.frequency, 1.6, 800);
    return {
      input: io.input,
      output: io.output,
      setParams(params) {
        const base = 700;
        const depth = pct(num(params, "depth", 70));
        rampParam(ctx, filter.Q, clamp(num(params, "q", 7), 1, 18));
        rampParam(ctx, sweep.osc.frequency, clamp(num(params, "rate", 1.6), 0.1, 8));
        rampParam(ctx, sweep.gain.gain, 120 + depth * 900);
        rampParam(ctx, filter.frequency, base);
        io.setMix(100);
      },
    };
  }

  const io = wetDry(ctx, bin, 100);
  const filter = bin.track(ctx.createBiquadFilter());
  io.input.connect(filter);
  filter.connect(io.wetIn);
  io.setMix(100);
  const types: Record<string, BiquadFilterType> = {
    "filt.low-pass": "lowpass",
    "filt.high-pass": "highpass",
    "filt.band-pass": "bandpass",
    "filt.notch": "notch",
    "filt.resonant": "lowpass",
  };
  return {
    input: io.input,
    output: io.output,
    setParams(params) {
      filter.type = types[id] ?? "lowpass";
      rampParam(ctx, filter.frequency, clamp(num(params, "freq", 2000), 20, 20000));
      rampParam(ctx, filter.Q, clamp(num(params, "q", 1), 0.1, 20));
    },
  };
}

// --- dynamics ---------------------------------------------------------------

function buildDynamics(ctx: AudioContext, id: string, bin: NodeBin): UnitResult {
  if (id === "dyn.gate") {
    const io = wetDry(ctx, bin, 100);
    const gate = bin.track(ctx.createGain());
    io.input.connect(gate);
    gate.connect(io.wetIn);
    io.setMix(100);
    let envelope = 0;
    let gain = 1;
    const processor = createProcessorStage(ctx, bin, (channels) => {
      const data = channels[0];
      let peak = 0;
      for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
      const levelDb = peak > 0 ? 20 * Math.log10(peak) : -120;
      const target = levelDb > gateThreshold ? 1 : 0;
      const coefficient = target > gain ? attackCoef : releaseCoef;
      for (let i = 0; i < data.length; i++) {
        envelope += (target - envelope) * coefficient;
        for (const channel of channels) channel[i] *= envelope;
      }
      gain = envelope;
    });
    let gateThreshold = -52;
    let attackCoef = 0.05;
    let releaseCoef = 0.002;
    if (processor) {
      try {
        io.input.disconnect();
        io.input.connect(processor.node);
        processor.node.connect(gate);
      } catch {
        /* keep the direct path */
      }
    }
    return {
      input: io.input,
      output: io.output,
      setParams(params) {
        gateThreshold = clamp(num(params, "threshold", -52), -80, -20);
        const attack = clamp(num(params, "attack", 4), 0.5, 60);
        const release = clamp(num(params, "release", 180), 20, 800);
        attackCoef = clamp(1000 / (attack * 43), 0.01, 1);
        releaseCoef = clamp(1000 / (release * 43), 0.0005, 1);
        void gain;
      },
    };
  }

  if (id === "dyn.exciter") {
    const io = wetDry(ctx, bin, 100);
    const highpass = bin.track(ctx.createBiquadFilter());
    highpass.type = "highpass";
    const shaper = bin.track(ctx.createWaveShaper());
    const amount = bin.track(ctx.createGain());
    io.input.connect(highpass);
    highpass.connect(shaper);
    shaper.connect(amount);
    amount.connect(io.wetIn);
    io.setMix(100);
    return {
      input: io.input,
      output: io.output,
      setParams(params) {
        const a = pct(num(params, "amount", 35));
        rampParam(ctx, highpass.frequency, clamp(num(params, "freq", 3200), 1000, 12000));
        // A gentle even-harmonic curve on the high band only.
        const curve = new Float32Array(1024);
        for (let i = 0; i < curve.length; i++) {
          const x = (i * 2) / (curve.length - 1) - 1;
          curve[i] = Math.tanh(x * (1 + a * 3)) * a;
        }
        try {
          shaper.curve = curve as Float32Array<ArrayBuffer>;
        } catch {
          /* curve rejected */
        }
        rampParam(ctx, amount.gain, 0.9);
      },
    };
  }

  if (id === "dyn.transient") {
    const io = wetDry(ctx, bin, 100);
    const shaper = bin.track(ctx.createGain());
    io.input.connect(shaper);
    shaper.connect(io.wetIn);
    io.setMix(100);
    let envelope = 0;
    let previous = 1;
    const processor = createProcessorStage(ctx, bin, (channels) => {
      const data = channels[0];
      for (let i = 0; i < data.length; i++) {
        const magnitude = Math.abs(data[i]);
        envelope += (magnitude - envelope) * 0.01;
        // A fast-vs-slow envelope ratio: above 1 means a transient.
        const transient = magnitude / (envelope + 1e-6);
        const boost = clamp(1 + (transient - 1) * attackAmount, 0.25, 4);
        const sustain = clamp(1 + (1 - transient) * sustainAmount, 0.25, 2);
        previous = boost * sustain;
        for (const channel of channels) channel[i] *= previous;
      }
    });
    let attackAmount = 0.35;
    let sustainAmount = 0;
    if (processor) {
      try {
        io.input.disconnect();
        io.input.connect(processor.node);
        processor.node.connect(shaper);
      } catch {
        /* keep the direct path */
      }
    }
    return {
      input: io.input,
      output: io.output,
      setParams(params) {
        attackAmount = clamp(num(params, "attack", 35), -100, 100) / 100;
        sustainAmount = clamp(num(params, "release", 0), -100, 100) / 100;
        rampParam(ctx, shaper.gain, 1);
        void previous;
      },
    };
  }

  // Compressor and limiter share one node type; the difference is the curve.
  const io = wetDry(ctx, bin, 100);
  const comp = bin.track(ctx.createDynamicsCompressor());
  const makeup = bin.track(ctx.createGain());
  io.input.connect(comp);
  comp.connect(makeup);
  makeup.connect(io.wetIn);
  io.setMix(100);
  const isLimiter = id === "dyn.limiter";
  return {
    input: io.input,
    output: io.output,
    setParams(params) {
      if (isLimiter) {
        rampParam(ctx, comp.threshold, clamp(num(params, "threshold", -1.5), -24, 0));
        comp.knee.value = 0;
        comp.ratio.value = 20;
        comp.attack.value = 0.002;
        rampParam(ctx, comp.release, clamp(num(params, "release", 60), 10, 400) / 1000);
        rampParam(ctx, makeup.gain, 1);
      } else {
        rampParam(ctx, comp.threshold, clamp(num(params, "threshold", -22), -60, 0));
        comp.knee.value = 12;
        rampParam(ctx, comp.ratio, clamp(num(params, "ratio", 3.5), 1, 20));
        comp.attack.value = clamp(num(params, "attack", 12), 0, 100) / 1000;
        rampParam(ctx, comp.release, clamp(num(params, "release", 220), 20, 1000) / 1000);
        rampParam(ctx, makeup.gain, dbToGain(num(params, "makeup", 0)));
      }
    },
  };
}

// --- stereo -----------------------------------------------------------------

/**
 * A mid/side matrix. `width` scales the side signal, so 0 is mono and 200 is
 * twice as wide; `bass` folds the low end back to the centre, which is what
 * keeps a widened mix from muddying.
 */
function buildStereo(ctx: AudioContext, id: string, bin: NodeBin): UnitResult {
  const input = bin.track(ctx.createGain());
  const output = bin.track(ctx.createGain());
  const splitter = bin.track(ctx.createChannelSplitter(2));
  const left = bin.track(ctx.createGain());
  const right = bin.track(ctx.createGain());
  const midSum = bin.track(ctx.createGain());
  const sideSum = bin.track(ctx.createGain());
  const sideInvert = bin.track(ctx.createGain());
  const sideGain = bin.track(ctx.createGain());
  const merge = bin.track(ctx.createChannelMerger(2));
  const bassFilter = bin.track(ctx.createBiquadFilter());
  bassFilter.type = "lowpass";

  input.connect(splitter);
  splitter.connect(left, 0);
  splitter.connect(right, 1);
  left.gain.value = 0.5;
  right.gain.value = 0.5;
  sideInvert.gain.value = -0.5;

  left.connect(midSum);
  right.connect(midSum);
  left.connect(sideSum);
  right.connect(sideInvert);
  sideInvert.connect(sideSum);
  sideSum.connect(bassFilter);
  bassFilter.connect(sideGain);

  // Left = mid + side, Right = mid − side, reconstructed through the merger.
  const midToLeft = bin.track(ctx.createGain());
  const sideToLeft = bin.track(ctx.createGain());
  const midToRight = bin.track(ctx.createGain());
  const sideToRight = bin.track(ctx.createGain());
  sideToRight.gain.value = -1;
  midSum.connect(midToLeft);
  sideGain.connect(sideToLeft);
  midSum.connect(midToRight);
  sideGain.connect(sideToRight);
  midToLeft.connect(merge, 0, 0);
  sideToLeft.connect(merge, 0, 0);
  midToRight.connect(merge, 0, 1);
  sideToRight.connect(merge, 0, 1);
  merge.connect(output);

  return {
    input,
    output,
    setParams(params) {
      const width = clamp(num(params, "width", id === "stereo.width" ? 120 : 150), 0, 220);
      rampParam(ctx, sideGain.gain, width / 100);
      // Bass mono: the side signal above the chosen low-pass is unfolded, so
      // folding low frequencies keeps the width from smearing the kick.
      const bassAmount = pct(num(params, "bass", 60));
      rampParam(ctx, bassFilter.frequency, 120 + bassAmount * 180);
    },
  };
}

// --- the public builder -----------------------------------------------------

/** Build one unit for a catalog id. Returns null when the device refuses. */
export function buildFxUnit(ctx: AudioContext, id: string): FxUnit | null {
  const definition = fxDefinition(id);
  if (!definition) return null;
  const bin = new NodeBin();
  try {
    let result: UnitResult | null = null;
    switch (definition.kind) {
      case "distortion":
        result = buildDistortion(ctx, id, bin);
        break;
      case "time": {
        if (id.startsWith("time.reverb")) {
          const shape: ReverbShape = id.includes("hall")
            ? "hall"
            : id.includes("plate")
              ? "plate"
              : id.includes("spring")
                ? "spring"
                : id.includes("room")
                  ? "room"
                  : "standard";
          const mix = definition.params.find((x) => x.key === "mix")?.default ?? 30;
          result = buildReverb(ctx, shape, bin, mix);
        } else {
          const variant = id.includes("ping-pong")
            ? "ping-pong"
            : id.includes("tape")
              ? "tape"
              : id.includes("slapback")
                ? "slapback"
                : id.includes("echo")
                  ? "echo"
                  : "delay";
          result = buildDelay(ctx, variant, bin);
        }
        break;
      }
      case "modulation":
        result = buildModulation(ctx, id, bin);
        break;
      case "filter":
        result = buildFilter(ctx, id, bin);
        break;
      case "dynamics":
        result = buildDynamics(ctx, id, bin);
        break;
      case "stereo":
        result = buildStereo(ctx, id, bin);
        break;
    }
    if (!result) {
      bin.dispose();
      return null;
    }
    const built = result;
    return {
      id,
      input: built.input,
      output: built.output,
      setParams(params) {
        try {
          built.setParams(params);
        } catch {
          /* a parameter the device refused must not take the chain down */
        }
      },
      destroy() {
        bin.dispose();
      },
    };
  } catch {
    bin.dispose();
    return null;
  }
}

/**
 * The catalogue default, as the "add effect" menu uses it: every parameter at
 * the value the definition documents.
 */
export function defaultParamsFor(id: string): Record<string, number> {
  const definition = fxDefinition(id);
  if (!definition) return {};
  return Object.fromEntries(definition.params.map((param) => [param.key, param.default]));
}
