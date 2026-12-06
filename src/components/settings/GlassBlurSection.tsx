import { Slider } from "@/components/ui/slider";
import {
  DEFAULT_GLASS_BLUR,
  MAX_GLASS_BLUR,
  MIN_GLASS_BLUR,
} from "@/lib/glassBlur";
import { usePlayerStore } from "@/store/player";
import { Blend } from "lucide-react";

export function GlassBlurSection() {
  const glassBlur = usePlayerStore((s) => s.glassBlur);
  const setGlassBlur = usePlayerStore((s) => s.setGlassBlur);

  return (
    <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2.5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium">Glass blur</p>
          <p className="text-xs text-muted-foreground">
            Slide to make glass surfaces sharper or softer
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <span className="text-xs tabular-nums text-muted-foreground">
            {glassBlur}%
          </span>
          <Blend className="size-4 text-[rgb(var(--tint))]" />
        </div>
      </div>
      <Slider
        value={[glassBlur]}
        min={MIN_GLASS_BLUR}
        max={MAX_GLASS_BLUR}
        step={5}
        onValueChange={([v]) => setGlassBlur(v ?? DEFAULT_GLASS_BLUR)}
        className="mt-2"
        aria-label="Glass blur intensity"
        // Spoken as the percentage the row shows, not as a bare 0-100 value.
        aria-valuetext={`${glassBlur}% blur`}
      />
      <div className="mt-1 flex justify-between text-[10px] text-muted-foreground">
        <span>Sharp</span>
        <span>Soft</span>
      </div>
    </div>
  );
}
