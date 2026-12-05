import { beforeEach, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";

/**
 * Reverb, distortion and echo are only "working" if they are actually wired
 * into the graph that reaches the speakers.
 *
 * happy-dom has no Web Audio, so this file drives `ensureGraph` against a stub
 * AudioContext that records every connection. That makes the three taps
 * checkable exactly where they failed before:
 *
 * - echo's delay was connected to the feedback loop and to nothing else, so
 *   the slider moved a gain that received no signal (silent echo);
 * - the distortion curve multiplied melo's 20 DEGREES by 20π instead of
 *   20π/180, making the shaper a ~57× gain bomb rather than a soft clip;
 * - reverb was wired correctly, and this file keeps it that way.
 */

let win;
let audio;
let graph;

/** Every node the stub hands out, in creation order. */
let nodes = [];

function makeParam(value = 0) {
  return { value, setValueAtTime() {}, cancelScheduledValues() {} };
}

function makeNode(kind, index) {
  const node = {
    kind,
    index,
    type: "",
    frequency: makeParam(),
    gain: makeParam(),
    Q: makeParam(),
    pan: makeParam(),
    delayTime: makeParam(),
    threshold: makeParam(),
    knee: makeParam(),
    ratio: makeParam(),
    attack: makeParam(),
    release: makeParam(),
    fftSize: 0,
    curve: null,
    oversample: "none",
    buffer: null,
    outputs: [],
    connect(dest) {
      this.outputs.push(dest);
      return dest;
    },
    disconnect() {},
    getByteTimeDomainData() {},
    getByteFrequencyData() {},
  };
  nodes.push(node);
  return node;
}

function installAudioContext() {
  nodes = [];
  const ctx = {
    state: "running",
    currentTime: 0,
    sampleRate: 48000,
    destination: { kind: "destination", index: -1 },
    resume: () => Promise.resolve(),
    close: () => Promise.resolve(),
    createMediaElementSource: () => makeNode("media-source", nodes.length),
    createBiquadFilter: () => makeNode("biquad", nodes.length),
    createStereoPanner: () => makeNode("panner", nodes.length),
    createGain: () => makeNode("gain", nodes.length),
    createConvolver: () => makeNode("convolver", nodes.length),
    createWaveShaper: () => makeNode("waveshaper", nodes.length),
    createDelay: () => makeNode("delay", nodes.length),
    createDynamicsCompressor: () =>
      makeNode("compressor", nodes.length),
    createAnalyser: () => makeNode("analyser", nodes.length),
    createBuffer: (channels, length) => ({
      numberOfChannels: channels,
      length,
      getChannelData: () => new Float32Array(length),
    }),
  };

  win.AudioContext = function AudioContext() {
    return ctx;
  };
  globalThis.AudioContext = win.AudioContext;
}

/** Nodes of one kind that receive a connection from `source`. */
function receiving(source, kind) {
  return source.outputs.filter((node) => node.kind === kind);
}

beforeEach(async () => {
  win = new Window({ url: "https://example.test/" });
  globalThis.window = win;
  globalThis.document = win.document;
  globalThis.navigator = win.navigator;
  globalThis.HTMLElement = win.HTMLElement;
  globalThis.requestAnimationFrame = () => 0;
  globalThis.cancelAnimationFrame = () => {};
  globalThis.Audio = win.Audio;
  installAudioContext();
  audio = await import(`../src/lib/audio.ts?fresh=${Math.random()}`);
});

/** Build the graph with all three effects already configured. */
function buildWithEffects() {
  audio.setReverbMix(0.6);
  audio.setDistortion(70);
  audio.setEcho(45);
  expect(audio.ensureGraph()).toBe(true);
  graph = {
    source: nodes.find((node) => node.kind === "media-source"),
    delay: nodes.find((node) => node.kind === "delay"),
    convolver: nodes.find((node) => node.kind === "convolver"),
    shaper: nodes.find((node) => node.kind === "waveshaper"),
  };
  // gainOut is the single gain every tap hangs off; find it through the
  // delay, whose only input is that output gain.
  graph.tapsIn = nodes.find(
    (node) => node.kind === "gain" && node.outputs.includes(graph.delay),
  );
  // The dry gain is the one whose gain value the distortion blend ducks.
  graph.dry = nodes.find(
    (node) =>
      node.kind === "gain" &&
      node !== graph.tapsIn &&
      Math.abs(node.gain.value - 0.72) < 1e-6,
  );
  // Everything sums at the user gain, which the dry path feeds.
  graph.master = graph.dry.outputs[0];
}

describe("the post-effect stage is connected end to end", () => {
  test("echo leaves the delay through its wet gain", () => {
    buildWithEffects();
    expect(graph.delay).toBeDefined();

    const wet = graph.delay.outputs.find(
      (node) => node.kind === "gain" && node !== graph.delay,
    );
    // Before the fix the delay's only output was the feedback gain, so no
    // delayed signal ever reached the master.
    const toMaster = graph.delay.outputs.find((node) =>
      node.outputs.includes(graph.master),
    );
    expect(toMaster).toBeDefined();
    expect(toMaster.gain.value).toBeCloseTo(0.45, 5);
    expect(wet).toBeDefined();

    // And the loop is still intact: 300 ms, 35 % regeneration.
    const feedback = graph.delay.outputs.find((node) =>
      node.outputs.includes(graph.delay),
    );
    expect(feedback).toBeDefined();
    expect(feedback.gain.value).toBeCloseTo(0.35, 5);
    expect(graph.delay.delayTime.value).toBeCloseTo(0.3, 5);
  });

  test("reverb runs bus → convolver → wet gain → master", () => {
    buildWithEffects();
    expect(graph.convolver).toBeDefined();
    expect(graph.convolver.buffer).not.toBeNull();
    expect(graph.tapsIn.outputs).toContain(graph.convolver);

    const wet = graph.convolver.outputs[0];
    expect(wet.kind).toBe("gain");
    expect(wet.gain.value).toBeCloseTo(0.6, 5);
    expect(wet.outputs).toContain(graph.master);
  });

  test("distortion runs bus → shaper → wet gain → master, dry ducked", () => {
    buildWithEffects();
    expect(graph.shaper).toBeDefined();
    expect(graph.shaper.oversample).toBe("2x");
    expect(graph.tapsIn.outputs).toContain(graph.shaper);

    const wet = graph.shaper.outputs[0];
    expect(wet.kind).toBe("gain");
    expect(wet.gain.value).toBeCloseTo(0.7 * 0.75, 5);
    expect(wet.outputs).toContain(graph.master);
    expect(graph.dry.gain.value).toBeCloseTo(1 - 0.7 * 0.4, 5);
  });

  test("all three taps and the dry path meet at one master gain", () => {
    buildWithEffects();
    expect(graph.master).toBeDefined();
    expect(graph.master.kind).toBe("gain");
    expect(graph.dry.outputs).toContain(graph.master);
    for (const tap of [
      graph.convolver.outputs[0],
      graph.shaper.outputs[0],
      graph.delay.outputs.find((node) =>
        node.outputs.includes(graph.master),
      ),
    ]) {
      expect(tap).toBeDefined();
      expect(tap.outputs[0]).toBe(graph.master);
    }
  });
});

describe("the effect controls reach the nodes", () => {
  test("a level set before the graph exists is painted onto it", () => {
    buildWithEffects();
    const reverbWet = graph.convolver.outputs[0];
    const echoWet = graph.delay.outputs.find((node) =>
      node.outputs.includes(graph.master),
    );
    expect(reverbWet.gain.value).toBeCloseTo(0.6, 5);
    expect(echoWet.gain.value).toBeCloseTo(0.45, 5);
  });

  test("reverb, echo and distortion update their nodes after the build", () => {
    buildWithEffects();
    audio.setReverbMix(0.25);
    audio.setEcho(90);
    audio.setDistortion(100);

    expect(graph.convolver.outputs[0].gain.value).toBeCloseTo(0.25, 5);
    const echoWet = graph.delay.outputs.find((node) =>
      node.outputs.includes(graph.master),
    );
    expect(echoWet.gain.value).toBeCloseTo(0.9, 5);
    expect(graph.shaper.outputs[0].gain.value).toBeCloseTo(0.75, 5);
    expect(graph.dry.gain.value).toBeCloseTo(0.6, 5);
  });
});

describe("the distortion curve is a curve, not a gain bomb", () => {
  test("drive stays inside ±1 and folds the wave", () => {
    audio.setDistortion(100);
    audio.ensureGraph();
    const shaper = nodes.find((node) => node.kind === "waveshaper");
    expect(shaper.curve).not.toBeNull();

    let peak = 0;
    for (const value of shaper.curve) peak = Math.max(peak, Math.abs(value));
    // 20π/180 instead of 20π: melo's full-drive curve peaks at ~0.35.
    expect(peak).toBeLessThanOrEqual(0.4);
    expect(peak).toBeGreaterThan(0.2);

    // Quiet material gets makeup (melo's curve is not a unity-gain shaper)
    // while full-scale peaks are held under 0.4 instead of blowing past 1.
    expect(shaper.curve[600]).toBeGreaterThan(0.171875);
    expect(Math.abs(shaper.curve[1023])).toBeLessThan(0.4);
  });

  test("zero drive is a straight line", () => {
    audio.setDistortion(0);
    audio.ensureGraph();
    const shaper = nodes.find((node) => node.kind === "waveshaper");
    for (let i = 0; i < shaper.curve.length; i += 97) {
      const x = (i * 2) / shaper.curve.length - 1;
      expect(shaper.curve[i]).toBeCloseTo(x, 5);
    }
  });

  test("turning drive down after a build writes the clean curve back", () => {
    buildWithEffects();
    audio.setDistortion(0);
    const x = (600 * 2) / graph.shaper.curve.length - 1;
    expect(graph.shaper.curve[600]).toBeCloseTo(x, 5);
    expect(graph.dry.gain.value).toBeCloseTo(1, 5);
  });
});
