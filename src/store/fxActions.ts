/**
 * The chain-editing actions, kept beside the settings store rather than inside
 * it: they are the one place that knows how to go from "the listener tapped
 * enable on a tube saturator" to a valid, persisted chain state.
 *
 * Every action funnels through `commitFx`, so the invariants hold once instead
 * of once per action:
 *   - the engine receives the new chain before React renders it,
 *   - the chain is persisted (debounced by the settings writer),
 *   - editing the chain marks the preset as "custom", because it no longer
 *     matches the preset it came from.
 */

import {
  EMPTY_FX_CHAIN,
  fxDefaults,
  fxDefinition,
  type FxChainState,
  type FxInstance,
} from "@/lib/fx/catalog";
import { makeChain, presetById, type FxChainRecipe } from "@/lib/fx/presets";
import {
  loadFxChains,
  saveFxChains,
  saveAudioSettings,
  MAX_SAVED_FX_CHAINS,
  type AudioSettings,
  type SavedFxChain,
} from "@/lib/audioSettings";
import { setFxState } from "@/lib/audio";

export interface FxStoreShape {
  savedChains: SavedFxChain[];
  toggleFx(key: string): void;
  addFx(id: string): string | null;
  removeFx(key: string): void;
  moveFx(key: string, direction: -1 | 1): void;
  setFxParam(key: string, param: string, value: number): void;
  resetFxInstance(key: string): void;
  resetChain(): void;
  setFxBypass(bypass: boolean): void;
  applyFxPreset(presetId: string): void;
  /** Install a recipe from the marketplace; clamped through makeChain. */
  applyChainRecipe(recipe: FxChainRecipe): void;
  saveCurrentChain(name: string): SavedFxChain | null;
  applySavedChain(id: string): void;
  deleteSavedChain(id: string): void;
  renameSavedChain(id: string, name: string): void;
  duplicateChain(): void;
}

type SetState = (
  partial: Partial<{ audio: AudioSettings; modified: boolean }> & {
    savedChains?: SavedFxChain[];
  },
) => void;
type GetState = () => {
  audio: AudioSettings;
  modified: boolean;
  savedChains?: SavedFxChain[];
};

let counter = 0;
function newKey(id: string): string {
  counter += 1;
  return `${id}#${Date.now().toString(36)}${counter}`;
}

/** A fresh instance for a catalog id, or null when the id is unknown. */
function instanceFor(id: string): FxInstance | null {
  if (!fxDefinition(id)) return null;
  return { id, enabled: true, params: fxDefaults(id) };
}

/**
 * Build the fx slice of the store. Called from the settings store's factory so
 * both live in one zustand store (the panel reads `audio`, `modified` and the
 * chain actions from the same hook).
 */
export function createFxActions(set: SetState, get: GetState): FxStoreShape {
  const commitFx = (nextFx: FxChainState, preset = "custom") => {
    const current = get().audio;
    const next: AudioSettings = {
      ...current,
      fx: nextFx,
      fxPreset: preset,
    };
    // The engine first: the UI must never show a chain the audio did not get.
    setFxState(next.fx);
    saveAudioSettings(next);
    set({ audio: next, modified: true });
  };

  const edit = (fn: (fx: FxChainState) => FxChainState): void => {
    commitFx(fn(get().audio.fx));
  };

  return {
    savedChains: loadFxChains(),

    toggleFx(key) {
      edit((fx) => {
        const instance = fx.instances[key];
        if (!instance) return fx;
        return {
          ...fx,
          instances: {
            ...fx.instances,
            [key]: { ...instance, enabled: !instance.enabled },
          },
        };
      });
    },

    addFx(id) {
      const instance = instanceFor(id);
      if (!instance) return null;
      const key = newKey(id);
      edit((fx) => ({
        ...fx,
        bypass: fx.bypass,
        order: [...fx.order, key],
        instances: { ...fx.instances, [key]: instance },
      }));
      return key;
    },

    removeFx(key) {
      edit((fx) => {
        if (!fx.instances[key]) return fx;
        const instances = { ...fx.instances };
        delete instances[key];
        return { ...fx, order: fx.order.filter((entry) => entry !== key), instances };
      });
    },

    moveFx(key, direction) {
      edit((fx) => {
        const index = fx.order.indexOf(key);
        if (index === -1) return fx;
        const target = index + direction;
        if (target < 0 || target >= fx.order.length) return fx;
        const order = [...fx.order];
        const [moved] = order.splice(index, 1);
        order.splice(target, 0, moved);
        return { ...fx, order };
      });
    },

    setFxParam(key, param, value) {
      edit((fx) => {
        const instance = fx.instances[key];
        if (!instance) return fx;
        const definition = fxDefinition(instance.id);
        const spec = definition?.params.find((entry) => entry.key === param);
        if (!spec) return fx;
        const clamped = Math.min(spec.max, Math.max(spec.min, value));
        return {
          ...fx,
          instances: {
            ...fx.instances,
            [key]: { ...instance, params: { ...instance.params, [param]: clamped } },
          },
        };
      });
    },

    resetFxInstance(key) {
      edit((fx) => {
        const instance = fx.instances[key];
        if (!instance) return fx;
        return {
          ...fx,
          instances: {
            ...fx.instances,
            [key]: { ...instance, params: fxDefaults(instance.id) },
          },
        };
      });
    },

    resetChain() {
      commitFx({ ...EMPTY_FX_CHAIN, order: [], instances: {} }, "flat");
    },

    setFxBypass(bypass) {
      edit((fx) => ({ ...fx, bypass }));
    },

    applyFxPreset(presetId) {
      const preset = presetById(presetId);
      if (!preset) return;
      commitFx(makeChain(preset.chain), preset.id);
    },

    applyChainRecipe(recipe) {
      if (!recipe || !Array.isArray(recipe.effects)) return;
      commitFx(makeChain(recipe), "shared");
    },

    saveCurrentChain(name) {
      const trimmed = name.trim().slice(0, 60) || "Untitled chain";
      const chain = get().audio.fx;
      const saved: SavedFxChain = {
        id: `chain-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        name: trimmed,
        chain,
        createdAt: Date.now(),
      };
      const next = [saved, ...(get().savedChains ?? [])].slice(0, MAX_SAVED_FX_CHAINS);
      saveFxChains(next);
      set({ savedChains: next });
      return saved;
    },

    applySavedChain(id) {
      const saved = (get().savedChains ?? []).find((entry) => entry.id === id);
      if (!saved) return;
      commitFx(saved.chain, `saved:${saved.id}`);
    },

    deleteSavedChain(id) {
      const next = (get().savedChains ?? []).filter((entry) => entry.id !== id);
      saveFxChains(next);
      set({ savedChains: next });
    },

    renameSavedChain(id, name) {
      const trimmed = name.trim().slice(0, 60);
      if (!trimmed) return;
      const next = (get().savedChains ?? []).map((entry) =>
        entry.id === id ? { ...entry, name: trimmed } : entry,
      );
      saveFxChains(next);
      set({ savedChains: next });
    },

    duplicateChain() {
      // A duplicate is the same chain under a new preset marker, so the
      // original preset stays selectable and the copy reads as custom.
      const current = get().audio.fx;
      commitFx({
        ...current,
        instances: Object.fromEntries(
          Object.entries(current.instances).map(([key, instance]) => [
            key,
            { ...instance, params: { ...instance.params } },
          ]),
        ),
        order: [...current.order],
      });
    },
  };
}
