import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { Window } from "happy-dom";

/**
 * The studio's contract: what the chain UI does must land in the engine and on
 * disk, and turning an effect on must be enough to move a YouTube track onto
 * the processed deck.
 *
 * The engine module is the real one, hydrating from an empty store, so these
 * tests exercise the same code path the panel does.
 */

const win = new Window({ url: "https://example.test/" });
globalThis.window = win;
globalThis.document = win.document;
globalThis.navigator = win.navigator;
globalThis.localStorage = win.localStorage;
globalThis.HTMLElement = win.HTMLElement;
globalThis.Element = win.Element;
globalThis.Node = win.Node;
globalThis.Event = win.Event;
globalThis.Audio = win.Audio;
globalThis.requestAnimationFrame = () => 0;
globalThis.cancelAnimationFrame = () => {};

const { useAudioSettingsStore } = await import("../src/store/audioSettings.ts");
const engine = await import("../src/lib/audio.ts");
const { fxDefinition } = await import("../src/lib/fx/catalog.ts");

const store = () => useAudioSettingsStore.getState();
const flushSave = () => new Promise((resolve) => setTimeout(resolve, 420));

function clearChain() {
  store().resetChain();
}

describe("the chain reaches the engine", () => {
  test("adding an effect puts it in the graph state and turns processing on", () => {
    clearChain();
    // Other settings in the shared module registry may already process audio.
    const idle = engine.hasAudioProcessing();

    const key = store().addFx("time.reverb");
    expect(key).toBeString();
    const state = engine.getFxState();
    expect(state.order).toEqual([key]);
    expect(state.instances[key].id).toBe("time.reverb");
    expect(engine.hasAudioProcessing()).toBe(true);
    clearChain();
    expect(engine.hasAudioProcessing()).toBe(idle);
  });

  test("a parameter change is clamped to the catalog range", () => {
    const key = store().addFx("time.delay");
    store().setFxParam(key, "time", 5000);
    const spec = fxDefinition("time.delay").params.find((entry) => entry.key === "time");
    expect(engine.getFxState().instances[key].params.time).toBe(spec.max);

    store().setFxParam(key, "time", -100);
    expect(engine.getFxState().instances[key].params.time).toBe(spec.min);

    // An unknown parameter is ignored rather than invented.
    store().setFxParam(key, "nonsense", 5);
    expect(engine.getFxState().instances[key].params.nonsense).toBeUndefined();
    clearChain();
  });

  test("disabling every effect turns processing back off", () => {
    const idle = engine.hasAudioProcessing();
    const key = store().addFx("filt.bass-boost");
    expect(engine.hasAudioProcessing()).toBe(true);
    store().toggleFx(key);
    expect(engine.getFxState().instances[key].enabled).toBe(false);
    expect(engine.hasAudioProcessing()).toBe(idle);
    clearChain();
  });

  test("reordering rewires the series order the engine holds", () => {
    const first = store().addFx("time.reverb");
    const second = store().addFx("time.delay");
    const third = store().addFx("dist.tape");
    store().moveFx(third, -1);
    expect(engine.getFxState().order).toEqual([first, third, second]);
    store().moveFx(first, -1); // already first, stays put
    expect(engine.getFxState().order).toEqual([first, third, second]);
    clearChain();
  });

  test("removing an effect takes it out of the graph, not just the list", () => {
    const key = store().addFx("mod.chorus");
    store().removeFx(key);
    expect(engine.getFxState().order).toEqual([]);
    expect(engine.getFxState().instances[key]).toBeUndefined();
  });
});

describe("presets and persistence", () => {
  test("a preset fills the chain and is remembered by id", () => {
    store().applyFxPreset("warm");
    expect(store().audio.fxPreset).toBe("warm");
    expect(engine.getFxState().order.length).toBeGreaterThan(0);
    const ids = engine
      .getFxState()
      .order.map((key) => engine.getFxState().instances[key].id);
    expect(ids).toContain("dist.tape");
    clearChain();
    expect(store().audio.fxPreset).toBe("flat");
  });

  test("the chain survives a save and reload of the settings blob", async () => {
    store().applyFxPreset("warm");
    const order = engine.getFxState().order;
    await flushSave();

    const blob = JSON.parse(win.localStorage.getItem("ss.audioSettings"));
    expect(blob.fx.order).toEqual(order);
    expect(blob.fx.instances[order[0]].id).toBe(engine.getFxState().instances[order[0]].id);

    clearChain();
    // Hydration is what runs on the next page load.
    const { hydrateAudioSettings } = await import("../src/store/audioSettings.ts");
    hydrateAudioSettings();
    expect(engine.getFxState().order.length).toBe(order.length);
    clearChain();
  });

  test("a saved chain can be restored after the chain is cleared", async () => {
    const key = store().addFx("dyn.compressor");
    const saved = store().saveCurrentChain("My compressor");
    expect(saved?.name).toBe("My compressor");

    clearChain();
    expect(engine.getFxState().order).toEqual([]);

    store().applySavedChain(saved.id);
    expect(engine.getFxState().order.length).toBe(1);
    expect(engine.getFxState().instances[engine.getFxState().order[0]].id).toBe("dyn.compressor");

    store().renameSavedChain(saved.id, "Renamed chain");
    expect(store().savedChains.find((entry) => entry.id === saved.id).name).toBe("Renamed chain");

    await flushSave();
    const savedBlob = JSON.parse(win.localStorage.getItem("ss.fxChains"));
    expect(savedBlob.some((entry) => entry.name === "Renamed chain")).toBe(true);

    store().deleteSavedChain(saved.id);
    expect(store().savedChains.some((entry) => entry.id === saved.id)).toBe(false);
    void key;
    clearChain();
  });
});

describe("routing", () => {
  test("processing state includes the chain, so YouTube re-routes onto the deck", () => {
    const audio = readFileSync("src/lib/audio.ts", "utf8");
    const body = audio.slice(
      audio.indexOf("export function hasAudioProcessing"),
      audio.indexOf("export function hasAudioProcessing") + 700,
    );
    expect(body).toContain("fxChainActive(fxState)");
  });

  test("the player asks the engine before choosing the IFrame", () => {
    const player = readFileSync("src/store/player.ts", "utf8");
    // Every place that decides between the embed and the processed deck.
    const decisions = player.match(
      /audioFilter !== "off" \|\| hasAudioProcessing\(\)/g,
    );
    expect(decisions?.length ?? 0).toBeGreaterThan(0);
  });

  test("the studio's own section exists in the panel", () => {
    const panel = readFileSync("src/components/player/AudioSettingsPanel.tsx", "utf8");
    expect(panel).toContain("<FxStudio disabled={graphFailed} />");
    expect(panel).toContain('{ id: "studio", label: "Studio"');
  });
});
