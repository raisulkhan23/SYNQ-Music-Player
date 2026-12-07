import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Download, Loader2, Store, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { PageHeader, primaryActionClass } from "@/components/shell/PageHeader";
import { useAudioSettingsStore } from "@/store/audioSettings";
import type { FxChainRecipe } from "@/lib/fx/presets";

/**
 * Effect chain marketplace.
 *
 * A chain is the listener's own studio setup: which effects, in what order,
 * with what parameters. Publishing shares that recipe; installing rebuilds it
 * through the same `makeChain()` the built-in presets use, so every value is
 * clamped before it reaches an AudioParam.
 */
type SharedChain = {
  _id: Id<"sharedChains">;
  authorName: string;
  name: string;
  description: string;
  chain: FxChainRecipe;
  tags: string[];
  uses: number;
};

export default function Marketplace() {
  const chains = useQuery(api.marketplace.list) as SharedChain[] | undefined;
  const publish = useMutation(api.marketplace.publish);
  const remove = useMutation(api.marketplace.remove);
  const markUsed = useMutation(api.marketplace.markUsed);

  const fx = useAudioSettingsStore((s) => s.audio.fx);
  const applyChainRecipe = useAudioSettingsStore((s) => s.applyChainRecipe);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);

  function currentRecipe(): FxChainRecipe {
    return {
      bypass: fx.bypass,
      effects: fx.order
        .map((key) => fx.instances[key])
        .filter(Boolean)
        .map((instance) => ({
          id: instance.id,
          params: { ...instance.params },
        })),
    };
  }

  async function publishChain() {
    if (!name.trim()) return;
    const recipe = currentRecipe();
    if (recipe.effects.length === 0) {
      toast.error("Build a chain first. The flat chain has nothing to share.");
      return;
    }
    setBusy(true);
    try {
      await publish({
        name: name.trim(),
        description: description.trim(),
        chain: recipe,
      });
      setName("");
      setDescription("");
      toast.success("Chain published");
    } catch {
      toast.error("Couldn't publish that chain");
    } finally {
      setBusy(false);
    }
  }

  function install(chain: SharedChain) {
    if (!chain.chain || !Array.isArray(chain.chain.effects)) {
      toast.error("This chain is malformed");
      return;
    }
    applyChainRecipe(chain.chain);
    void markUsed({ chainId: chain._id }).catch(() => undefined);
    toast.success(`Installed "${chain.name}"`);
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Chain marketplace"
        description="Publish the studio chain you built, or install one someone else shared."
      />

      <section className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-5">
        <h2 className="font-display text-base font-semibold">Publish your chain</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          {fx.order.length === 0
            ? "Your studio chain is empty right now."
            : `${fx.order.length} ${fx.order.length === 1 ? "effect" : "effects"}: ${fx.order
                .map((key) => fx.instances[key]?.id)
                .filter(Boolean)
                .join(" · ")}`}
        </p>
        <div className="mt-3 flex flex-col gap-2">
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={60}
            placeholder="Chain name"
            className="h-10 rounded-xl border border-white/10 bg-white/[0.03] px-3 text-sm outline-none placeholder:text-muted-foreground/60 focus:border-[rgb(var(--area)_/_0.5)]"
          />
          <input
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            maxLength={240}
            placeholder="What does it do to the sound?"
            className="h-10 rounded-xl border border-white/10 bg-white/[0.03] px-3 text-sm outline-none placeholder:text-muted-foreground/60 focus:border-[rgb(var(--area)_/_0.5)]"
          />
          <div>
            <button
              type="button"
              onClick={() => void publishChain()}
              disabled={busy || !name.trim()}
              className={primaryActionClass}
            >
              {busy ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Store className="size-4" />
              )}
              Publish
            </button>
          </div>
        </div>
      </section>

      {chains === undefined ? (
        <div className="h-32 animate-pulse rounded-2xl bg-white/[0.05]" />
      ) : chains.length === 0 ? (
        <div className="rounded-2xl border border-white/[0.07] p-10 text-center">
          <p className="font-display text-lg font-semibold">No shared chains yet</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Be the first to publish one.
          </p>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {chains.map((chain) => (
            <article
              key={chain._id}
              className="flex flex-col gap-2 rounded-2xl border border-white/[0.07] p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-semibold">{chain.name}</h3>
                  <p className="truncate text-xs text-muted-foreground">
                    by {chain.authorName} · {chain.uses} installs
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={`Delete ${chain.name}`}
                  onClick={() =>
                    void remove({ chainId: chain._id }).catch(() =>
                      toast.error("You can only delete your own chains"),
                    )
                  }
                  className="shrink-0 rounded p-1 text-muted-foreground/50 transition-colors hover:text-rose-400"
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
              {chain.description ? (
                <p className="text-sm leading-6 text-muted-foreground">
                  {chain.description}
                </p>
              ) : null}
              <p className="text-xs text-muted-foreground/70">
                {chain.chain?.effects?.length ?? 0} effects
              </p>
              <div className="mt-auto flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => install(chain)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[rgb(var(--area))] px-3 py-1.5 text-xs font-semibold text-[rgb(var(--area-ink))] transition-[filter] hover:brightness-105"
                >
                  <Download className="size-3.5" />
                  Install
                </button>
                <span className="truncate text-[11px] text-muted-foreground/70">
                  {chain.chain?.effects?.map((e) => e.id).slice(0, 3).join(" · ")}
                </span>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
