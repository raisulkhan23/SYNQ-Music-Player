import { Slider } from "@/components/ui/slider";
import {
  DEFAULT_GLASS_BLUR,
  MAX_GLASS_BLUR,
  MIN_GLASS_BLUR,
  applyGlassBlur,
  readGlassBlur,
} from "@/lib/glassBlur";
import { useState } from "react";
import { Blend } from "lucide-react";

export function GlassBlurSection() {
  const [value, setValue] = useState(() => readGlassBlur());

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
            {value}%
          </span>
          <Blend className="size-4 text-[rgb(var(--tint))]" />
        </div>
      </div>
      <Slider
        value={[value]}
        min={MIN_GLASS_BLUR}
        max={MAX_GLASS_BLUR}
        step={5}
        onValueChange={([v]) => {
          const next = applyGlassBlur(v ?? DEFAULT_GLASS_BLUR);
          setValue(next);
          localStorage.setItem("ss.glassBlur", String(next));
        }}
        className="mt-2"
        aria-label="Glass blur intensity"
      />
      <div className="mt-1 flex justify-between text-[10px] text-muted-foreground">
        <span>Sharp</span>
        <span>Soft</span>
      </div>
    </div>
  );
}
