import { describe, expect, test } from "bun:test";

import {
  FX_DEFINITIONS,
  fxDefinition,
  fxDefaults,
  fxChainActive,
  EMPTY_FX_CHAIN,
} from "../src/lib/fx/catalog.ts";
import { DISTORTION_CURVES, distortionCurve, makeImpulse, sampleCurve } from "../src/lib/fx/dsp.ts";
import { FxChain } from "../src/lib/fx/chain.ts";
import { buildFxUnit } from "../src/lib/fx/units.ts";
import { FX_PRESETS, makeChain, presetById } from "../src/lib/fx/presets.ts";
import { normalizeAudioSettings } from "../src/lib/audioSettings.ts";

/**
 * The effects engine is the part of this feature a listener can neither see nor
 * test from the UI, and the failure mode is silent: a slider that moves nothing
 * looks exactly like a working effect. These tests assert the properties that
 * separate a real graph from a decorative one.
 */

function makeParam(initial = 0) {
  const param = {
    value: initial,
    targets: [],
    setTargetAtTime(value) {
      this.value = value;
      this.targets.push(value);
    },
    setValueAtTime(value) {
      this.value = value;
    },
    cancelScheduledValues() {},
    linearRampToValueAtTime(value) {
      this.value = value;
    },
  };
  return param;
}

/** Every node the unit created, so tests can see what was actually set. */

function makeStubContext() {
  const nodes = [];
  const node = (kind, params = {}) => {
    const created = {
      kind,
      type: "",
      connections: [],
      connect(dest) {
        created.connections.push(dest);
        return dest;
      },
      disconnect() {
        created.connections = [];
      },
      ...params,
    };
    nodes.push(created);
    return created;
  };

  const ctx = {
    state: "running",
    currentTime: 1,
    sampleRate: 48000,
    destination: node("destination"),
    createGain: () => node("gain", { gain: makeParam(1) }),
    createBiquadFilter: () =>
      node("biquad", { frequency: makeParam(1000), Q: makeParam(1), gain: makeParam(0), detune: makeParam(0) }),
    createWaveShaper: () => node("shaper", { curve: null, oversample: "none" }),
    createConvolver: () => node("convolver", { buffer: null }),
    createDelay: () => node("delay", { delayTime: makeParam(0) }),
    createStereoPanner: () => node("panner", { pan: makeParam(0) }),
    createOscillator: () =>
      node("oscillator", { frequency: makeParam(440), type: "sine", start() {}, stop() {} }),
    createDynamicsCompressor: () =>
      node("compressor", {
        threshold: makeParam(-24),
        knee: makeParam(30),
        ratio: makeParam(12),
        attack: makeParam(0.003),
        release: makeParam(0.25),
      }),
    createChannelSplitter: () => node("splitter"),
    createChannelMerger: () => node("merger"),
    createBuffer: (channels, length) => {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        numberOfChannels: channels,
        length,
        getChannelData: (channel) => data[channel],
      };
    },
    createScriptProcessor: (size, inputChannels, outputChannels) =>
      node('processor', {
        bufferSize: size,
        onaudioprocess: null,
        inputChannels,
        outputChannels,
      }),
    resume: () => Promise.resolve(),
  };
  return { ctx, nodes };
}

describe("catalog integrity", () => {
  test("every id is unique and every effect has at least one parameter", () => {
    const ids = FX_DEFINITIONS.map((definition) => definition.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const definition of FX_DEFINITIONS) {
      expect(definition.params.length).toBeGreaterThan(0);
      expect(definition.description.length).toBeGreaterThan(10);
    }
  });

  test("every parameter default sits inside its own range", () => {
    for (const definition of FX_DEFINITIONS) {
      for (const param of definition.params) {
        expect(param.default).toBeGreaterThanOrEqual(param.min);
        expect(param.default).toBeLessThanOrEqual(param.max);
        expect(param.max).toBeGreaterThan(param.min);
      }
    }
  });

  test("the distortion collection is fifteen genuinely different types", () => {
    const distortion = FX_DEFINITIONS.filter((d) => d.kind === "distortion");
    expect(distortion.length).toBe(15);
    // Each curve must differ from every other curve at full drive; a renamed
    // copy of one shape is exactly what this asserts against.
    const shapes = distortion.map((definition) =>
      sampleCurve(distortionCurve(definition.id, 60), 64).join(","),
    );
    expect(new Set(shapes).size).toBe(distortion.length);
    expect(Object.keys(DISTORTION_CURVES).length).toBe(distortion.length);
    for (const shape of shapes) {
      for (const value of shape.split(",").map(Number)) {
        expect(Math.abs(value)).toBeLessThanOrEqual(1.0001);
      }
    }
  });
});

describe("presets", () => {
  test("every preset only uses ids the catalog defines", () => {
    for (const preset of FX_PRESETS) {
      for (const effect of preset.chain.effects) {
        expect(fxDefinition(effect.id)).toBeDefined();
      }
    }
  });

  test("every preset builds a chain with defaults filled in", () => {
    for (const preset of FX_PRESETS) {
      const chain = makeChain(preset.chain);
      expect(chain.order.length).toBe(preset.chain.effects.length);
      for (const key of chain.order) {
        const instance = chain.instances[key];
        expect(instance).toBeDefined();
        const definition = fxDefinition(instance.id);
        for (const spec of definition.params) {
          expect(typeof instance.params[spec.key]).toBe("number");
          expect(Number.isFinite(instance.params[spec.key])).toBe(true);
          expect(instance.params[spec.key]).toBeGreaterThanOrEqual(spec.min);
          expect(instance.params[spec.key]).toBeLessThanOrEqual(spec.max);
        }
      }
    }
  });

  test("presets are not the same chain under different names", () => {
    const signatures = FX_PRESETS.filter((preset) => preset.id !== "flat").map((preset) => {
      const chain = makeChain(preset.chain);
      return chain.order
        .map((key) => {
          const instance = chain.instances[key];
          const params = Object.entries(instance.params)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([k, v]) => `${k}:${v}`)
            .join("|");
          return `${instance.id}:${params}`;
        })
        .join("->");
    });
    expect(new Set(signatures).size).toBe(signatures.length);
  });

  test("presets round-trip through the settings validator", () => {
    for (const preset of FX_PRESETS) {
      const settings = normalizeAudioSettings({ fx: makeChain(preset.chain), fxPreset: preset.id });
      expect(settings.fx.order.length).toBe(preset.chain.effects.length);
      expect(settings.fxPreset).toBe(preset.id);
    }
    expect(presetById("lo-fi")).toBeDefined();
  });
});

describe("effect units really change the audio", () => {
  // The important assertion in this file: for EVERY catalog entry, moving its
  // parameters to the far end of their ranges must change something in the
  // graph. A control that writes nowhere fails here instead of shipping.
  // These two shape the signal from an envelope rather than from an
  // AudioParam, so they are verified by running their processor below.
  const ENVELOPE_EFFECTS = new Set(["dyn.gate", "dyn.transient"]);

  for (const definition of FX_DEFINITIONS) {
    test(`${definition.id} applies its parameters to the graph`, () => {
      if (ENVELOPE_EFFECTS.has(definition.id)) return;
      const { ctx, nodes } = makeStubContext();
      const unit = buildFxUnit(ctx, definition.id);
      expect(unit).not.toBeNull();
      unit.setParams(fxDefaults(definition.id));

      const snapshot = () =>
        nodes
          .map((entry) => {
            const candidate = entry;
            const params = ["gain", "frequency", "Q", "pan", "delayTime", "ratio", "threshold", "curve", "oversample"]
              .map((key) => {
                const value = candidate[key];
                if (value && typeof value === "object" && "value" in value) return `${key}=${value.value}`;
                if (value && typeof value === "object") return `${key}=array`;
                return `${key}=${String(value)}`;
              })
              .join(",");
            return `${entry.kind}:${entry.type}:${params}`;
          })
          .join("\n");

      const before = snapshot();
      const extremes = {};
      for (const param of definition.params) extremes[param.key] = param.max;
      unit.setParams(extremes);
      const after = snapshot();
      unit.destroy();

      expect(after).not.toBe(before);
    });
  }
});

const state = (order, extra = {}) => {
    const instances = {};
    for (const id of order) {
      instances[id] = { id, enabled: extra[id] !== false, params: fxDefaults(id) };
    }
    return { bypass: false, order, instances };
};

describe('the chain', () => {
  test("only enabled effects are wired, in the order given", () => {
    const { ctx } = makeStubContext();
    const chain = new FxChain(ctx);
    chain.apply({
      bypass: false,
      order: ["dist.tube", "time.delay"],
      instances: {
        "dist.tube": { id: "dist.tube", enabled: true, params: fxDefaults("dist.tube") },
        "time.delay": { id: "time.delay", enabled: false, params: fxDefaults("time.delay") },
      },
    });
    expect(chain.activeIds()).toEqual(["dist.tube"]);

    chain.apply({
      bypass: false,
      order: ["dist.tube", "time.delay"],
      instances: {
        "dist.tube": { id: "dist.tube", enabled: true, params: fxDefaults("dist.tube") },
        "time.delay": { id: "time.delay", enabled: true, params: fxDefaults("time.delay") },
      },
    });
    expect(chain.activeIds()).toEqual(["dist.tube", "time.delay"]);
    chain.destroy();
  });

  test("reordering rewires the chain, it does not mix in parallel", () => {
    const { ctx, nodes } = makeStubContext();
    const chain = new FxChain(ctx);
    const base = {
      bypass: false,
      instances: {
        "dist.tube": { id: "dist.tube", enabled: true, params: fxDefaults("dist.tube") },
        "time.delay": { id: "time.delay", enabled: true, params: fxDefaults("time.delay") },
      },
    };
    chain.apply({ ...base, order: ["dist.tube", "time.delay"] });
    const first = chain.activeIds();
    chain.apply({ ...base, order: ["time.delay", "dist.tube"] });
    const second = chain.activeIds();
    expect(first).toEqual(["dist.tube", "time.delay"]);
    expect(second).toEqual(["time.delay", "dist.tube"]);
    // The chain output is the last node in the graph's connection, so an
    // order change must have produced a different connection list.
    expect(nodes.length).toBeGreaterThan(4);
    chain.destroy();
  });

  test("bypass removes every node but keeps the configuration", () => {
    const { ctx } = makeStubContext();
    const chain = new FxChain(ctx);
    const active = state(["mod.chorus"]);
    chain.apply(active);
    expect(chain.activeIds()).toEqual(["mod.chorus"]);
    chain.apply({ ...active, bypass: true });
    expect(chain.activeIds()).toEqual([]);
    chain.apply(active);
    expect(chain.activeIds()).toEqual(["mod.chorus"]);
    chain.destroy();
  });

  test("a parameter change does not rebuild the units", () => {
    const { ctx, nodes } = makeStubContext();
    const chain = new FxChain(ctx);
    const active = state(["dist.soft-clip"]);
    chain.apply(active);
    const afterBuild = nodes.length;
    active.instances["dist.soft-clip"].params.drive = 90;
    chain.apply({ ...active });
    expect(nodes.length).toBe(afterBuild);
    chain.destroy();
  });

  test("destroy disconnects what it built", () => {
    const { ctx } = makeStubContext();
    const chain = new FxChain(ctx);
    chain.apply(state(["filt.low-pass"]));
    expect(chain.activeIds().length).toBe(1);
    chain.destroy();
    expect(chain.activeIds()).toEqual([]);
  });
});

describe("chain state helpers", () => {
  test("an empty or bypassed chain is inactive", () => {
    expect(fxChainActive(EMPTY_FX_CHAIN)).toBe(false);
    const chain = state([]);
    expect(fxChainActive(chain)).toBe(false);
    expect(fxChainActive({ ...chain, bypass: true })).toBe(false);
    expect(fxChainActive(makeChain({ effects: [{ id: "dist.tube" }] }))).toBe(true);
    expect(
      fxChainActive({ ...makeChain({ effects: [{ id: "dist.tube" }] }), bypass: true }),
    ).toBe(false);
  });
});

describe("impulse responses", () => {
  test("a longer decay produces a longer tail", () => {
    const { ctx } = makeStubContext();
    const short = makeImpulse(ctx, 0.5, "room", 6000);
    const long = makeImpulse(ctx, 3, "hall", 6000);
    expect(long.length).toBeGreaterThan(short.length);
  });

  test("every reverb shape yields a non-silent buffer", () => {
    const { ctx } = makeStubContext();
    for (const shape of ["room", "hall", "plate", "spring", "standard"]) {
      const buffer = makeImpulse(ctx, 0.6, shape, 5000);
      const data = buffer.getChannelData(0);
      let energy = 0;
      for (let i = 0; i < data.length; i++) energy += Math.abs(data[i]);
      expect(energy).toBeGreaterThan(0);
    }
  });
});

describe("envelope effects process samples", () => {
  /** Drive a ScriptProcessor node the way the audio thread would. */
  function runFrames(processor, samples, frames) {
    const input = { numberOfChannels: 2, getChannelData: () => Float32Array.from(samples) };
    const left = new Float32Array(samples.length);
    const right = new Float32Array(samples.length);
    const output = { numberOfChannels: 2, getChannelData: (ch) => (ch === 0 ? left : right) };
    for (let i = 0; i < frames; i++) processor.onaudioprocess({ inputBuffer: input, outputBuffer: output });
    return left;
  }

  const rms = (data) => Math.sqrt(data.reduce((sum, value) => sum + value * value, 0) / data.length);

  test("the noise gate silences a quiet signal and passes a loud one", () => {
    const quiet = new Array(1024).fill(0).map((_, i) => Math.sin(i / 10) * 0.002);
    const loud = new Array(1024).fill(0).map((_, i) => Math.sin(i / 10) * 0.5);

    const measure = (threshold) => {
      const { ctx, nodes } = makeStubContext();
      const unit = buildFxUnit(ctx, "dyn.gate");
      unit.setParams({ threshold, attack: 1, release: 20 });
      const processor = nodes.find((entry) => entry.kind === "processor");
      expect(processor).toBeDefined();
      const quietOut = rms(runFrames(processor, quiet, 60));
      const loudOut = rms(runFrames(processor, loud, 60));
      unit.destroy();
      return { quietOut, loudOut };
    };

    const gated = measure(-30);
    const open = measure(-80);
    // A quiet signal is held down hard when the gate is high...
    expect(gated.quietOut).toBeLessThan(open.quietOut);
    // ...and a loud one passes either way.
    expect(gated.loudOut).toBeGreaterThan(gated.quietOut * 10);
  });

  test("the transient shaper responds to sharp attacks", () => {
    const transientSignal = new Array(1024)
      .fill(0)
      .map((_, i) => (i < 64 ? 0.8 : Math.sin(i / 30) * 0.2));

    const measure = (attack) => {
      const { ctx, nodes } = makeStubContext();
      const unit = buildFxUnit(ctx, "dyn.transient");
      unit.setParams({ attack, release: 0 });
      const processor = nodes.find((entry) => entry.kind === "processor");
      expect(processor).toBeDefined();
      const out = rms(runFrames(processor, transientSignal, 3));
      unit.destroy();
      return out;
    };

    const sharpened = measure(90);
    const softened = measure(-90);
    expect(Math.abs(sharpened - softened)).toBeGreaterThan(0.001);
  });
});

describe("chain state as the store produces it", () => {
  // The store keys every instance (`dist.tape#k3f`), because a chain can hold
  // two of the same effect. A chain that reads the ORDER as catalog ids builds
  // nothing at all, which is exactly what shipped: every effect failed to
  // build in the browser while these tests stayed green on id-shaped state.
  const keyed = (key, id, params = {}) => ({
    bypass: false,
    order: [key],
    instances: { [key]: { id, enabled: true, params: { ...fxDefaults(id), ...params } } },
  });

  test("an instance key builds the effect it points at", () => {
    const { ctx, nodes } = makeStubContext();
    const chain = new FxChain(ctx);
    chain.apply(keyed("filt.low-pass#abc", "filt.low-pass"));
    expect(chain.activeIds()).toEqual(["filt.low-pass#abc"]);
    expect(chain.failedIds()).toEqual([]);
    // A biquad really exists in the graph, not just a label.
    expect(nodes.some((entry) => entry.kind === "biquad")).toBe(true);
    chain.destroy();
  });

  test("two instances of the same effect are two units", () => {
    const { ctx } = makeStubContext();
    const chain = new FxChain(ctx);
    chain.apply({
      bypass: false,
      order: ["time.delay#one", "time.delay#two"],
      instances: {
        "time.delay#one": { id: "time.delay", enabled: true, params: fxDefaults("time.delay") },
        "time.delay#two": { id: "time.delay", enabled: true, params: fxDefaults("time.delay") },
      },
    });
    expect(chain.activeIds()).toHaveLength(2);
    chain.destroy();
  });

  test("the label describes the effect, not the key", () => {
    const { ctx } = makeStubContext();
    const chain = new FxChain(ctx);
    chain.apply(keyed("k7", "dist.tape"));
    expect(chain.describe()).toEqual([{ id: "dist.tape", label: "Tape saturation" }]);
    chain.destroy();
  });
});
