import { cn } from "@/lib/utils";
import { usePlayerStore } from "@/store/player";
import { Volume1, Volume2, VolumeX } from "lucide-react";
import type { CSSProperties } from "react";

/**
 * melo's volume group: a 36px mute pill and an 80px slider whose filled span
 * is the accent and whose 12px thumb only appears in the accent.
 *
 * This is a native range input rather than the app's Radix slider on purpose:
 * the reference's `.volume-range` is a native one, and the CSS that draws its
 * track/thumb (:hover growth, the accent fill) is written for those pseudo
 * elements. Behaviour is unchanged — the same store value, the same unmute
 * on drag.
 */
export function VolumeControl({ className }: { className?: string }) {
  const volume = usePlayerStore((s) => s.volume);
  const muted = usePlayerStore((s) => s.muted);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const toggleMute = usePlayerStore((s) => s.toggleMute);

  const Icon =
    muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;
  const shown = muted ? 0 : volume;

  return (
    <div className={cn("mpb-volume", className)}>
      <button
        type="button"
        onClick={toggleMute}
        aria-label={muted ? "Unmute" : "Mute"}
        title={muted ? "Unmute" : "Mute"}
        className="mpb-pill"
      >
        <Icon className="size-[18px]" />
      </button>
      <input
        type="range"
        aria-label="Volume"
        min={0}
        max={1}
        step={0.01}
        // `muted ? 0 : volume` was the reason the slider snapped back to zero
        // the moment it was muted: dragging while muted wrote 0 into the store
        // and the user could never turn the sound up without pressing the
        // button first. Keep the real value visible and let the mute icon carry
        // the muted state instead.
        value={volume}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (muted && v > 0) toggleMute();
          setVolume(v);
        }}
        className="mpb-range"
        style={{ "--melo-fill": `${Math.round(shown * 100)}%` } as CSSProperties}
      />
    </div>
  );
}
