/**
 * Glass blur intensity control (Settings → Appearance).
 *
 * The slider stores a single 0–100 value. 100 is the shipped default (the
 * blur radii defined in glass.css); 0 removes the blur entirely. The derived
 * radii are written to CSS custom properties so every glass surface updates
 * instantly without a React re-render.
 */

export const GLASS_BLUR_KEY = "ss.glassBlur";
export const MIN_GLASS_BLUR = 0;
export const MAX_GLASS_BLUR = 100;
export const DEFAULT_GLASS_BLUR = 100;

const BASE_SUBTLE = 10;
const BASE_FROSTED = 18;
const BASE_LIQUID = 24;

export function clampGlassBlur(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_GLASS_BLUR;
  return Math.min(
    MAX_GLASS_BLUR,
    Math.max(MIN_GLASS_BLUR, Math.round(value)),
  );
}

export function readGlassBlur(): number {
  if (typeof localStorage === "undefined") return DEFAULT_GLASS_BLUR;
  const stored = localStorage.getItem(GLASS_BLUR_KEY);
  if (stored === null) return DEFAULT_GLASS_BLUR;
  return clampGlassBlur(Number(stored));
}

export function applyGlassBlur(intensity: number): number {
  const value = clampGlassBlur(intensity);
  if (typeof document !== "undefined") {
    const root = document.documentElement;
    const m = value / 100;
    root.style.setProperty(
      "--glass-blur-subtle",
      `${Math.round(BASE_SUBTLE * m)}px`,
    );
    root.style.setProperty(
      "--glass-blur-frosted",
      `${Math.round(BASE_FROSTED * m)}px`,
    );
    root.style.setProperty(
      "--glass-blur-liquid",
      `${Math.round(BASE_LIQUID * m)}px`,
    );
  }
  return value;
}
