/**
 * The effect chain: an ordered list of enabled effects wired in series between
 * the player's bus and the master output.
 *
 * What this class guarantees:
 *
 *   - ONE unit per effect instance, reused across parameter changes. Moving a
 *     slider calls `setParams`; it never rebuilds a node.
 *   - Only enabled effects exist in the graph, so a chain of twelve effects
 *     with one switched on costs one effect's worth of processing.
 *   - Order changes actually change the sound, because the units are rewired
 *     in the state's order rather than mixed in parallel.
 *   - A rebuild never clicks: the chain fades its output for a few
 *     milliseconds while it rewires, then fades back.
 *   - `destroy()` disconnects every node it created. The engine calls it when
 *     the graph is torn down.
 */

import type { FxChainState } from "./catalog";
import { fxDefinition } from "./catalog";
import { buildFxUnit, type FxUnit } from "./units";

export class FxChain {
  readonly input: GainNode;
  readonly output: GainNode;
  private units = new Map<string, FxUnit>();
  /** Instance key -> catalog id, for labels and for the honest failure list. */
  private catalogIds = new Map<string, string>();
  /** Ids the device refused to build, so the UI can be honest about them. */
  private failed = new Set<string>();
  private wired: string[] = [];
  private disposed = false;
  private readonly ctx: AudioContext;

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    // The input starts connected straight through, so an empty chain is
    // transparent rather than silent.
    this.input.connect(this.output);
  }

  /** Ids currently in the graph, in processing order. */
  activeIds(): string[] {
    return [...this.wired];
  }

  /** Ids this device could not build (missing node support). */
  failedIds(): string[] {
    return [...this.failed];
  }

  /**
   * Reconcile the graph with a chain state. Cheap when nothing structural
   * changed: parameters are applied in place and the wiring is left alone.
   */
  apply(state: FxChainState): void {
    if (this.disposed) return;
    // `order` holds instance keys, not catalog ids: two echoes in one chain are
    // two different effects. Resolve each key to its definition before building.
    const desired = state.bypass
      ? []
      : state.order.filter((key) => state.instances[key]?.enabled);

    // Build what is missing before tearing anything down, so an effect that
    // fails to build leaves the existing chain intact.
    for (const key of desired) {
      const instance = state.instances[key];
      if (!instance) continue;
      this.catalogIds.set(key, instance.id);
      if (this.units.has(key)) continue;
      const unit = buildFxUnit(this.ctx, instance.id);
      if (unit) {
        this.units.set(key, unit);
        this.failed.delete(key);
      } else {
        this.failed.add(key);
      }
    }

    // Push every parameter in, enabled or not, so a disabled effect keeps its
    // configuration ready for the moment it is switched back on.
    for (const [id, unit] of this.units) {
      const instance = state.instances[id];
      if (instance) unit.setParams({ ...instance.params });
    }

    const nextWired = desired.filter((id) => this.units.has(id));
    const orderChanged =
      nextWired.length !== this.wired.length ||
      nextWired.some((id, index) => this.wired[index] !== id);

    if (!orderChanged) return;

    // Drop units that are no longer enabled.
    for (const [id, unit] of this.units) {
      if (nextWired.includes(id)) continue;
      unit.destroy();
      this.units.delete(id);
    }

    this.rewire(nextWired);
  }

  private rewire(order: string[]): void {
    const now = this.ctx.currentTime;
    // Fade through the rewire so a toggle does not thump.
    try {
      this.output.gain.cancelScheduledValues(now);
      this.output.gain.setTargetAtTime(0, now, 0.006);
    } catch {
      /* context not running */
    }

    try {
      this.input.disconnect();
    } catch {
      /* nothing connected */
    }
    for (const unit of this.units.values()) {
      try {
        unit.output.disconnect();
      } catch {
        /* not connected */
      }
    }

    let previous: AudioNode = this.input;
    for (const id of order) {
      const unit = this.units.get(id);
      if (!unit) continue;
      previous.connect(unit.input);
      previous = unit.output;
    }
    previous.connect(this.output);

    this.wired = order;

    try {
      this.output.gain.cancelScheduledValues(this.ctx.currentTime);
      this.output.gain.setTargetAtTime(1, this.ctx.currentTime, 0.012);
    } catch {
      /* context not running */
    }
  }

  /** Human-readable order, for the panel's chain diagram. */
  describe(): { id: string; label: string }[] {
    return this.wired.map((key) => {
      const id = this.catalogIds.get(key) ?? key;
      return { id, label: fxDefinition(id)?.label ?? id };
    });
  }

  destroy(): void {
    this.disposed = true;
    for (const unit of this.units.values()) unit.destroy();
    this.units.clear();
    this.catalogIds.clear();
    this.wired = [];
    try {
      this.input.disconnect();
      this.output.disconnect();
    } catch {
      /* already gone */
    }
  }
}
