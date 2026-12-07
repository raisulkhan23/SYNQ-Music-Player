import { useState } from "react";
import { useAction } from "convex/react";
import { Loader2, Play, Wand2 } from "lucide-react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import { PageHeader } from "@/components/shell/PageHeader";
import { usePlayerStore } from "@/store/player";
import { toPlayableYoutube } from "@/lib/playable";
import type { YtItem } from "@/lib/youtube";

/**
 * Vibe mixes.
 *
 * Each card is a curated query rather than a hand-built track list, so a mix
 * never goes stale: it asks the live source for what matches the mood now and
 * plays that queue back in order. Nothing here claims to know the listener.
 */
const VIBES: Array<{
  id: string;
  label: string;
  description: string;
  query: string;
}> = [
  {
    id: "focus",
    label: "Deep focus",
    description: "Instrumental and steady. Nothing that asks for attention.",
    query: "instrumental focus ambient electronic mix",
  },
  {
    id: "late-night",
    label: "Late night",
    description: "Slow, quiet and after-hours.",
    query: "late night chill r&b slow songs",
  },
  {
    id: "workout",
    label: "Workout",
    description: "High tempo and heavy on the low end.",
    query: "workout gym high energy hip hop mix",
  },
  {
    id: "rainy",
    label: "Rainy day",
    description: "Warm, soft and a little melancholy.",
    query: "rainy day acoustic soft indie playlist",
  },
  {
    id: "sunday",
    label: "Sunday morning",
    description: "Easy, bright and unhurried.",
    query: "sunday morning easy listening soul playlist",
  },
  {
    id: "drive",
    label: "Night drive",
    description: "Wide synths and a steady pulse.",
    query: "night drive synthwave electronic playlist",
  },
];

export default function Vibes() {
  const searchYt = useAction(api.youtube.searchYoutube);
  const playListOrdered = usePlayerStore((s) => s.playListOrdered);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function start(vibe: (typeof VIBES)[number]) {
    if (busyId) return;
    setBusyId(vibe.id);
    try {
      const response = await searchYt({ query: vibe.query });
      const items = response?.items ?? [];
      if (items.length === 0) {
        toast.error(`Nothing came back for "${vibe.label}"`);
        return;
      }
      const playables = (items as YtItem[]).map((item) =>
        toPlayableYoutube(item, `https://youtu.be/${item.id}`, items as YtItem[]),
      );
      playListOrdered(playables[0], playables);
    } catch {
      toast.error("Couldn't start that mix. Try again in a moment.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Vibe mixes"
        description="Pick a mood and SYNQ builds the queue to match it."
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {VIBES.map((vibe) => (
          <button
            key={vibe.id}
            type="button"
            onClick={() => void start(vibe)}
            disabled={busyId !== null}
            className="group flex flex-col gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-5 text-left transition-colors hover:border-[rgb(var(--area)_/_0.4)] hover:bg-white/[0.05] disabled:pointer-events-none disabled:opacity-60"
          >
            <span className="flex size-10 items-center justify-center rounded-xl bg-[rgb(var(--area)_/_0.12)] text-[rgb(var(--area))]">
              <Wand2 className="size-5" />
            </span>
            <div>
              <h3 className="font-display text-base font-semibold">{vibe.label}</h3>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                {vibe.description}
              </p>
            </div>
            <span className="mt-auto inline-flex items-center gap-1.5 text-sm font-semibold text-[rgb(var(--area))]">
              {busyId === vibe.id ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Building the queue
                </>
              ) : (
                <>
                  <Play className="size-4 fill-current" />
                  Play mix
                </>
              )}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
