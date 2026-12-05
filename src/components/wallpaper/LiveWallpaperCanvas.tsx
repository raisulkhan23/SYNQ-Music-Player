import { useEffect, useMemo, useRef, useState } from "react";
import { ensureAnalyser, getAudio, readFrequencyData } from "@/lib/audio";
import type { RGB } from "@/lib/covers";
import { dominantColor } from "@/lib/covers";
import {
  LIVE_PRESET_BY_ID,
  mixRgb,
  parseRgb,
  shiftHue,
  withAlpha,
  type LiveWallpaperConfig,
  type LiveWallpaperParams,
  useLiveWallpaper,
} from "@/lib/liveWallpapers";
import { getWallpaperUrl } from "@/lib/wallpaperStorage";
import { cn } from "@/lib/utils";
import { usePlayerStore } from "@/store/player";

/**
 * The live wallpaper renderer.
 *
 * One canvas, one animation frame loop. It reads the shared Web Audio
 * analyser, the same node the playbar visualizer reads, so the wallpaper
 * follows the actual mix rather than a timer. When the source cannot be
 * analysed (the YouTube iframe engine owns playback) or playback is paused,
 * the effects fall back to a slow ambient drift. That is a different visual
 * state, not a pretend spectrum.
 *
 * Blur, brightness and opacity are CSS filters on the canvas, not per-pixel
 * work, so the cheap path stays cheap on a large surface.
 */

const SPECTRUM_BINS = 64;
const FPS: Record<LiveWallpaperParams["quality"], number> = {
  high: 60,
  balanced: 40,
  low: 24,
};
const DPR: Record<LiveWallpaperParams["quality"], number> = {
  high: 1.5,
  balanced: 1.25,
  low: 1,
};

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  phase: number;
  seed: number;
}

interface Frame {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  t: number;
  dt: number;
  bass: number;
  mid: number;
  treble: number;
  level: number;
  spectrum: Float32Array;
  primary: RGB;
  secondary: RGB;
  accent: RGB;
  params: LiveWallpaperParams;
  /** True when a user photo/video sits under the effect. */
  overlaid: boolean;
  particles: Particle[];
  state: { scroll: number; shoot: number };
}

const COVER_CACHE = new Map<string, RGB | null>();

function paletteFor(
  preset: LiveWallpaperConfig["preset"],
  params: LiveWallpaperParams,
  album: RGB | null,
): { primary: RGB; secondary: RGB; accent: RGB } {
  const meta = LIVE_PRESET_BY_ID[preset];
  if (params.colorSource === "custom") {
    return {
      primary: parseRgb(params.primary),
      secondary: parseRgb(params.secondary),
      accent: parseRgb(params.accent),
    };
  }
  if (params.colorSource === "album" && album) {
    return {
      primary: album,
      secondary: shiftHue(album, 34, -0.06),
      accent: shiftHue(album, -30, 0.2, 0.9),
    };
  }
  return {
    primary: parseRgb(meta.defaults.primary),
    secondary: parseRgb(meta.defaults.secondary),
    accent: parseRgb(meta.defaults.accent),
  };
}

function makeParticles(count: number, seed: number): Particle[] {
  const out: Particle[] = [];
  let s = seed || 1;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    out.push({
      x: rand(),
      y: rand(),
      vx: (rand() - 0.5) * 0.02,
      vy: -(0.01 + rand() * 0.05),
      r: 0.6 + rand() * 2.4,
      phase: rand() * Math.PI * 2,
      seed: rand(),
    });
  }
  return out;
}

function clearFrame(f: Frame, tint = "rgba(6,7,9,1)"): void {
  const { ctx, w, h } = f;
  ctx.fillStyle = f.overlaid ? "rgba(6,7,9,0.35)" : tint;
  ctx.fillRect(0, 0, w, h);
}

function radial(
  f: Frame,
  x: number,
  y: number,
  radius: number,
  rgb: RGB,
  alpha: number,
): void {
  if (radius <= 0 || alpha <= 0) return;
  const g = f.ctx.createRadialGradient(x, y, 0, x, y, radius);
  g.addColorStop(0, withAlpha(rgb, alpha));
  g.addColorStop(0.55, withAlpha(rgb, alpha * 0.35));
  g.addColorStop(1, withAlpha(rgb, 0));
  f.ctx.fillStyle = g;
  f.ctx.beginPath();
  f.ctx.arc(x, y, radius, 0, Math.PI * 2);
  f.ctx.fill();
}

// ---------------------------------------------------------------------------
// presets
// ---------------------------------------------------------------------------

function drawVisualizer(f: Frame): void {
  clearFrame(f);
  const { ctx, w, h, spectrum } = f;
  const gain = f.params.sensitivity / 100;
  const energy = 0.25 + f.level * 0.75;
  const bars = spectrum.length;
  const gap = Math.max(2, w / (bars * 2.2));
  const bw = Math.max(2, (w - gap * (bars - 1)) / bars);
  const baseline = h * 0.94;

  for (let i = 0; i < bars; i++) {
    const raw = Math.min(1, (spectrum[i] / 255) * gain * (0.7 + energy));
    const shape = Math.pow(raw, 1.4);
    const bh = Math.max(2, shape * h * 0.42 * (f.params.intensity / 70));
    const x = i * (bw + gap);
    const rgb = i % 5 === 0 ? f.accent : f.primary;
    ctx.fillStyle = withAlpha(rgb, 0.18 + shape * 0.7);
    ctx.beginPath();
    ctx.roundRect(x, baseline - bh, bw, bh, bw / 2);
    ctx.fill();
    // A short mirrored reflection keeps the bar grounded without doubling the
    // work of drawing the whole spectrum twice.
    ctx.fillStyle = withAlpha(rgb, 0.05 + shape * 0.12);
    ctx.fillRect(x, baseline + 4, bw, Math.min(18, bh * 0.18));
  }

  const count = Math.round(18 + (f.params.density / 100) * 46);
  for (let i = 0; i < count; i++) {
    const pt = f.particles[i];
    if (!pt) continue;
    pt.y += pt.vy * (0.4 + f.level * 2.2) * f.dt * 60;
    pt.x += pt.vx * f.dt * 60;
    if (pt.y < -0.05) pt.y = 1.05;
    if (pt.x < -0.05) pt.x = 1.05;
    if (pt.x > 1.05) pt.x = -0.05;
    const alpha = (0.15 + f.treble * 0.55) * (0.4 + 0.6 * Math.sin(pt.phase + f.t));
    radial(f, pt.x * w, pt.y * h, pt.r * 6, f.accent, Math.max(0, alpha));
  }

  const glow = f.ctx.createLinearGradient(0, h * 0.6, 0, h);
  glow.addColorStop(0, withAlpha(f.primary, 0));
  glow.addColorStop(1, withAlpha(f.primary, 0.16 * (f.params.glow / 100) + f.bass * 0.1));
  ctx.fillStyle = glow;
  ctx.fillRect(0, h * 0.6, w, h * 0.4);
}

function drawWaves(f: Frame): void {
  clearFrame(f, "rgba(4,10,12,1)");
  const { ctx, w, h } = f;
  const layers = 5;
  for (let layer = 0; layer < layers; layer++) {
    const depth = layer / (layers - 1);
    const amp = h * (0.03 + f.bass * 0.12 + depth * 0.03) * (f.params.intensity / 70);
    const baseY = h * (0.55 + depth * 0.12);
    const freq = 1.2 + depth * 1.6;
    const phase = f.t * (0.25 + f.params.speed * 0.5) + depth * 2.4;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w; x += Math.max(6, w / 90)) {
      const u = x / w;
      const y =
        baseY +
        Math.sin(u * Math.PI * 2 * freq + phase) * amp +
        Math.sin(u * Math.PI * 4.7 - phase * 0.7) * amp * 0.35;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    const top = mixRgb(f.secondary, f.primary, depth);
    const g = ctx.createLinearGradient(0, baseY - amp, 0, h);
    g.addColorStop(0, withAlpha(top, 0.08 + depth * 0.14));
    g.addColorStop(1, withAlpha(f.secondary, 0.02 + depth * 0.06));
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = withAlpha(f.accent, 0.05 + depth * 0.12 + f.mid * 0.12);
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  radial(f, w * 0.5, h * 0.42, h * 0.5, f.primary, 0.08 + f.level * 0.1);
}

function drawSynthwave(f: Frame): void {
  const { ctx, w, h } = f;
  const horizon = h * (0.56 - f.bass * 0.03);
  const sky = ctx.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, f.overlaid ? withAlpha(f.secondary, 0.7) : "#120726");
  sky.addColorStop(0.65, withAlpha(f.secondary, 0.55));
  sky.addColorStop(1, withAlpha(f.primary, 0.55));
  ctx.fillStyle = f.overlaid ? withAlpha(f.secondary, 0.55) : sky;
  ctx.fillRect(0, 0, w, horizon + 1);

  // Sun: sliced disc so it reads as a drawn horizon rather than a blob.
  const sunR = h * 0.19 * (1 + f.bass * 0.05);
  const sunY = horizon - sunR * 0.35;
  const sun = ctx.createLinearGradient(0, sunY - sunR, 0, sunY + sunR);
  sun.addColorStop(0, withAlpha(f.accent, 0.95));
  sun.addColorStop(1, withAlpha(f.primary, 0.9));
  ctx.save();
  ctx.beginPath();
  ctx.arc(w * 0.5, sunY, sunR, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = sun;
  ctx.fillRect(w * 0.5 - sunR, sunY - sunR, sunR * 2, sunR * 2);
  ctx.fillStyle = withAlpha(f.secondary, 0.65);
  for (let i = 0; i < 7; i++) {
    const yy = sunY + sunR * 0.1 + i * (sunR * 0.13);
    ctx.fillRect(w * 0.5 - sunR, yy, sunR * 2, Math.max(1.5, h * 0.006));
  }
  ctx.restore();

  const ground = ctx.createLinearGradient(0, horizon, 0, h);
  ground.addColorStop(0, f.overlaid ? withAlpha(f.secondary, 0.2) : "#1b0a2a");
  ground.addColorStop(1, f.overlaid ? "rgba(4,3,8,0.4)" : "#04030a");
  ctx.fillStyle = ground;
  ctx.fillRect(0, horizon, w, h - horizon);

  const speed = f.params.speed * (1 + f.bass * 0.7);
  f.state.scroll = (f.state.scroll + f.dt * speed * 0.35) % 1;
  const vx = w * 0.5;
  ctx.strokeStyle = withAlpha(f.primary, 0.28 + f.level * 0.35);
  ctx.lineWidth = 1;
  for (let i = -12; i <= 12; i++) {
    const x = vx + i * (w * 0.055);
    ctx.beginPath();
    ctx.moveTo(vx + i * (w * 0.004), horizon);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let i = 0; i < 14; i++) {
    const k = (i + f.state.scroll) / 14;
    const y = horizon + Math.pow(k, 2.4) * (h - horizon);
    ctx.strokeStyle = withAlpha(f.primary, 0.06 + k * 0.3);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  radial(f, w * 0.5, horizon, w * 0.45, f.primary, 0.1 + f.bass * 0.18);
}

function drawAurora(f: Frame): void {
  clearFrame(f, "rgba(3,8,10,1)");
  const { ctx, w, h } = f;
  radial(f, w * 0.35, h * 0.15, h * 0.55, f.secondary, 0.08 + f.mid * 0.1);
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const ribbons = 4;
  for (let r = 0; r < ribbons; r++) {
    const shift = r * 1.7;
    const amp = h * (0.06 + f.mid * 0.1) * (1 + f.params.intensity / 160);
    const baseY = h * (0.22 + r * 0.08);
    const phase = f.t * (0.14 + f.params.speed * 0.22) + shift;
    ctx.beginPath();
    ctx.moveTo(-10, baseY);
    for (let x = -10; x <= w + 10; x += Math.max(10, w / 70)) {
      const u = x / w;
      const y =
        baseY +
        Math.sin(u * Math.PI * 2 + phase) * amp +
        Math.sin(u * Math.PI * 3.3 - phase * 1.4) * amp * 0.45;
      ctx.lineTo(x, y);
    }
    const thickness = h * (0.16 + r * 0.03);
    const g = ctx.createLinearGradient(0, baseY - amp, 0, baseY + thickness);
    const tint = r % 2 === 0 ? f.primary : f.secondary;
    g.addColorStop(0, withAlpha(tint, 0));
    g.addColorStop(0.35, withAlpha(tint, 0.12 + f.treble * 0.08));
    g.addColorStop(1, withAlpha(f.accent, 0));
    ctx.lineTo(w + 10, baseY + thickness);
    for (let x = w + 10; x >= -10; x -= Math.max(10, w / 70)) {
      const u = x / w;
      const y =
        baseY +
        thickness +
        Math.sin(u * Math.PI * 2 + phase) * amp;
      ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = g;
    ctx.fill();
  }
  ctx.restore();
}

function drawFireflies(f: Frame): void {
  const { ctx, w, h } = f;
  // Trail: a translucent fill instead of clearing, so each mote leaves a soft
  // streak without keeping any pixel history of its own.
  ctx.fillStyle = f.overlaid ? "rgba(5,7,5,0.18)" : "rgba(4,6,4,0.22)";
  ctx.fillRect(0, 0, w, h);
  const count = Math.round(12 + (f.params.density / 100) * 70);
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < count; i++) {
    const pt = f.particles[i];
    if (!pt) continue;
    const pulse = 0.45 + 0.55 * Math.sin(pt.phase + f.t * (0.7 + pt.seed));
    pt.x += pt.vx * (0.5 + f.level * 1.6) * f.dt * 60;
    pt.y += pt.vy * (0.3 + f.level * 1.2) * f.dt * 60;
    if (pt.y < -0.06) {
      pt.y = 1.06;
      pt.x = pt.seed;
    }
    if (pt.x < -0.06) pt.x = 1.06;
    if (pt.x > 1.06) pt.x = -0.06;
    const alpha = 0.18 + pulse * 0.5 + f.treble * 0.25;
    radial(
      f,
      pt.x * w,
      pt.y * h,
      pt.r * (5 + pulse * 6),
      i % 4 === 0 ? f.accent : f.primary,
      Math.min(0.8, alpha) * (f.params.glow / 70),
    );
  }
  ctx.restore();
}

function drawHolographic(f: Frame): void {
  clearFrame(f, "rgba(6,7,12,1)");
  const { ctx, w, h } = f;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const bands = 9;
  for (let i = 0; i < bands; i++) {
    const y = (i / bands) * h;
    const hh = h / bands;
    const g = ctx.createLinearGradient(0, y, w, y + hh);
    const tint = i % 3 === 0 ? f.primary : i % 3 === 1 ? f.secondary : f.accent;
    const phase = f.t * (0.2 + f.params.speed * 0.4) + i * 0.7;
    const alpha = 0.05 + 0.05 * Math.sin(phase) + f.mid * 0.08;
    g.addColorStop(0, withAlpha(tint, Math.max(0, alpha)));
    g.addColorStop(0.5, withAlpha(f.accent, Math.max(0, alpha * 0.5)));
    g.addColorStop(1, withAlpha(tint, 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, y + Math.sin(phase) * hh * 0.15, w, hh * 0.9);
  }
  // Interference lines: the iridescent read comes from thin offset highlights.
  for (let i = 0; i < 26; i++) {
    const y = (i / 26) * h;
    const wobble = Math.sin(y * 0.02 + f.t * 0.6) * w * 0.06;
    ctx.strokeStyle = withAlpha(
      i % 2 ? f.primary : f.accent,
      0.02 + 0.04 * Math.abs(Math.sin(f.t * 0.5 + i)),
    );
    ctx.beginPath();
    ctx.moveTo(wobble, y);
    ctx.lineTo(w - wobble, y + h * 0.01);
    ctx.stroke();
  }
  ctx.restore();
  radial(f, w * 0.5, h * 0.5, Math.max(w, h) * 0.5, f.primary, 0.05 + f.level * 0.08);
}

function drawTopographic(f: Frame): void {
  clearFrame(f, "rgba(6,9,5,1)");
  const { ctx, w, h } = f;
  const cx = w * (0.45 + Math.sin(f.t * 0.06) * 0.08);
  const cy = h * (0.55 + Math.cos(f.t * 0.05) * 0.06);
  const rings = 18;
  const spread = Math.max(w, h) * 0.62;
  for (let ring = 0; ring < rings; ring++) {
    const depth = ring / rings;
    const base = spread * (0.08 + depth * 0.95) * (1 + f.bass * 0.06);
    const amp = base * (0.06 + f.params.intensity / 900);
    ctx.beginPath();
    const steps = 96;
    for (let i = 0; i <= steps; i++) {
      const ang = (i / steps) * Math.PI * 2;
      const wobble =
        Math.sin(ang * 3 + f.t * 0.4 + ring * 0.35) * amp +
        Math.sin(ang * 5 - f.t * 0.3 + ring * 0.2) * amp * 0.45;
      const rx = base * 1.25 + wobble;
      const ry = base * 0.85 + wobble * 0.8;
      const x = cx + Math.cos(ang) * rx;
      const y = cy + Math.sin(ang) * ry;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    const tint = ring % 4 === 0 ? f.accent : f.primary;
    ctx.strokeStyle = withAlpha(tint, 0.03 + (1 - depth) * 0.12 + f.level * 0.05);
    ctx.lineWidth = ring % 4 === 0 ? 1.4 : 0.9;
    ctx.stroke();
  }
  radial(f, cx, cy, spread * 0.7, f.secondary, 0.07 + f.level * 0.07);
}

function drawNightSky(f: Frame): void {
  const { ctx, w, h } = f;
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, f.overlaid ? "rgba(3,5,12,0.35)" : "#03050c");
  bg.addColorStop(0.6, f.overlaid ? "rgba(2,4,9,0.3)" : "#02030a");
  bg.addColorStop(1, f.overlaid ? "rgba(1,2,5,0.35)" : "#010104");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  radial(f, w * 0.72, h * 0.28, Math.max(w, h) * 0.35, f.secondary, 0.07 + f.mid * 0.06);
  radial(f, w * 0.28, h * 0.68, Math.max(w, h) * 0.3, f.primary, 0.05 + f.mid * 0.05);

  const count = Math.round(70 + (f.params.density / 100) * 120);
  for (let i = 0; i < count; i++) {
    const seed = i * 12.9898;
    const x = ((Math.sin(seed) * 43758.5453) % 1 + 1) % 1;
    const y = ((Math.sin(seed * 1.7) * 24634.6345) % 1 + 1) % 1;
    const twinkle = 0.25 + 0.75 * Math.abs(Math.sin(f.t * (0.3 + (i % 7) * 0.08) + seed));
    const size = 0.6 + ((i % 5) / 5) * 1.6;
    ctx.fillStyle = withAlpha(f.accent, twinkle * (0.25 + f.treble * 0.4));
    ctx.beginPath();
    ctx.arc(x * w, y * h * 0.92, size, 0, Math.PI * 2);
    ctx.fill();
  }

  // A shooting star survives a beat, then fades. One sprite, no particle churn.
  if (f.state.shoot > 0) {
    const p = 1 - f.state.shoot;
    const sx = w * (0.1 + p * 0.9);
    const sy = h * (0.12 + p * 0.35);
    const g = ctx.createLinearGradient(sx - 90, sy - 30, sx, sy);
    g.addColorStop(0, withAlpha(f.accent, 0));
    g.addColorStop(1, withAlpha(f.accent, 0.75 * f.state.shoot));
    ctx.strokeStyle = g;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(sx - 90, sy - 30);
    ctx.lineTo(sx, sy);
    ctx.stroke();
    f.state.shoot -= f.dt * 0.9;
  }
}

function drawAmbient(f: Frame): void {
  clearFrame(f, "rgba(8,8,9,1)");
  const { ctx, w, h } = f;
  const blobs = 4;
  for (let i = 0; i < blobs; i++) {
    const phase = f.t * (0.04 + i * 0.012) * (0.5 + f.params.speed) + i * 1.9;
    const x = w * (0.3 + 0.35 * Math.sin(phase));
    const y = h * (0.4 + 0.3 * Math.cos(phase * 0.8));
    const radius = Math.max(w, h) * (0.35 + 0.12 * Math.sin(phase * 0.6));
    const tint = i % 2 === 0 ? f.primary : f.secondary;
    radial(f, x, y, radius, tint, 0.05 + f.level * 0.06 + i * 0.006);
  }
  const vignette = ctx.createRadialGradient(
    w * 0.5,
    h * 0.5,
    Math.min(w, h) * 0.2,
    w * 0.5,
    h * 0.5,
    Math.max(w, h) * 0.75,
  );
  vignette.addColorStop(0, "rgba(0,0,0,0)");
  vignette.addColorStop(1, "rgba(0,0,0,0.55)");
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, w, h);
}

const DRAW: Record<
  LiveWallpaperConfig["preset"],
  (frame: Frame) => void
> = {
  visualizer: drawVisualizer,
  waves: drawWaves,
  synthwave: drawSynthwave,
  aurora: drawAurora,
  fireflies: drawFireflies,
  holographic: drawHolographic,
  topographic: drawTopographic,
  nightsky: drawNightSky,
  ambient: drawAmbient,
};

// ---------------------------------------------------------------------------
// component
// ---------------------------------------------------------------------------

function useAlbumPalette(): RGB | null {
  const cover = usePlayerStore((s) => s.current?.coverUrl ?? null);
  const [resolved, setResolved] = useState<{ cover: string; color: RGB | null } | null>(
    null,
  );

  useEffect(() => {
    if (!cover || COVER_CACHE.has(cover)) return;
    let alive = true;
    void dominantColor(cover).then((color) => {
      if (!alive) return;
      if (COVER_CACHE.size > 40) COVER_CACHE.clear();
      COVER_CACHE.set(cover, color);
      setResolved({ cover, color });
    });
    return () => {
      alive = false;
    };
  }, [cover]);

  // Reading the cache while rendering keeps the common case synchronous, so
  // the hook never has to setState just to report "no artwork yet".
  if (!cover) return null;
  if (COVER_CACHE.has(cover)) return COVER_CACHE.get(cover) ?? null;
  return resolved?.cover === cover ? resolved.color : null;
}

function LiveWallpaperCanvas({
  config,
  className,
  analyser,
  still = false,
}: {
  config: LiveWallpaperConfig;
  className?: string;
  /** Optional analyser, for a surface that already resolved one. */
  analyser?: AnalyserNode | null;
  /** Draw one frame and stop: reduced motion, performance mode, studio open. */
  still?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const performanceMode = usePlayerStore((s) => s.performanceMode);
  const album = useAlbumPalette();
  const preset = config.preset;
  const params = config.params;
  // Memoised so a re-render for an unrelated bit of store state does not
  // restart the animation loop (the colours are lerped per frame, so the
  // object identity is what tells the loop to retarget).
  const palette = useMemo(
    () => paletteFor(preset, params, album),
    [preset, params, album],
  );
  const overlaid = config.background !== null;

  // The loop reads these every frame, so dragging a slider retargets the
  // animation instead of tearing it down and restarting from frame zero.
  const paramsRef = useRef(params);
  const paletteRef = useRef(palette);
  useEffect(() => {
    paramsRef.current = params;
  }, [params]);
  useEffect(() => {
    paletteRef.current = palette;
  }, [palette]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const frozen = reduced || performanceMode || still;
    const dpr = Math.min(window.devicePixelRatio || 1, DPR[params.quality]);
    const freq = new Uint8Array(analyser?.frequencyBinCount ?? 128);
    const spectrum = new Float32Array(SPECTRUM_BINS);
    const smoothed = new Float32Array(SPECTRUM_BINS);
    const particles = makeParticles(140, preset.length * 97 + 13);
    const state = { scroll: 0, shoot: 0 };
    let raf = 0;
    let last = performance.now();
    let lastDraw = 0;
    let w = 0;
    let h = 0;
    let level = 0;
    let bass = 0;
    let mid = 0;
    let treble = 0;
    let prevBass = 0;
    let current: { primary: RGB; secondary: RGB; accent: RGB } | null = null;
    let analyserNode: AnalyserNode | null = analyser ?? null;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      w = Math.max(1, rect.width);
      h = Math.max(1, rect.height);
      const nextW = Math.floor(w * dpr);
      const nextH = Math.floor(h * dpr);
      // Assigning width/height CLEARS the bitmap. The observer fires once just
      // after mounting, so an unconditional assign erased the single static
      // frame the reduced-motion path draws; only resize on a real change.
      if (canvas.width !== nextW || canvas.height !== nextH) {
        canvas.width = nextW;
        canvas.height = nextH;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const paintStatic = () => {
      const p = paramsRef.current;
      const colors = current ?? paletteRef.current;
      ctx.clearRect(0, 0, w, h);
      DRAW[preset]({
        ctx,
        w,
        h,
        t: 0,
        dt: 0,
        bass: 0.12,
        mid: 0.1,
        treble: 0.06,
        level: 0.14,
        spectrum: smoothed,
        primary: colors.primary,
        secondary: colors.secondary,
        accent: colors.accent,
        params: p,
        overlaid,
        particles,
        state,
      });
    };

    const observer = new ResizeObserver(() => {
      resize();
      if (frozen) paintStatic();
    });
    observer.observe(canvas);

    const interval = 1000 / FPS[params.quality];

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (document.hidden) {
        last = now;
        return;
      }
      if (now - lastDraw < interval) return;
      // A frame can carry a timestamp older than the loop's start (a frame
      // queued by the previous mount), and a background tab jumps forward.
      // Clamp both ends so the lerp below stays in [0, 1] instead of blowing
      // up the smoothed level and flattening every band.
      const dt = Math.max(0, Math.min(0.12, (now - last) / 1000));
      last = now;
      lastDraw = now;

      const p = paramsRef.current;
      const gain = p.sensitivity / 100;
      const smoothRate = 1.5 + (p.smoothness / 100) * 14;

      analyserNode ??= ensureAnalyser();
      const audio = getAudio();
      const real =
        !!analyserNode &&
        !!audio &&
        !audio.paused &&
        !audio.src.includes("youtu") &&
        audio.readyState >= 2;

      let targetLevel = 0;
      let targetBass = 0;
      let targetMid = 0;
      let targetTreble = 0;

      if (real && analyserNode) {
        readFrequencyData(analyserNode, freq);
        const bins = freq.length;
        const chunk = Math.max(1, Math.floor((bins * 0.8) / SPECTRUM_BINS));
        for (let i = 0; i < SPECTRUM_BINS; i++) {
          let peak = 0;
          const start = i * chunk;
          const end = Math.min(freq.length, start + chunk);
          for (let j = start; j < end; j++) if (freq[j] > peak) peak = freq[j];
          spectrum[i] = peak * gain;
        }
        const avg = (from: number, to: number) => {
          let sum = 0;
          let count = 0;
          for (let i = from; i < Math.min(to, freq.length); i++) {
            sum += freq[i];
            count += 1;
          }
          return count ? (sum / count / 255) * gain : 0;
        };
        targetBass = Math.min(1.4, avg(1, 9));
        targetMid = Math.min(1.4, avg(9, 40));
        targetTreble = Math.min(1.4, avg(40, 90));
        targetLevel = Math.min(
          1.4,
          (targetBass * 0.5 + targetMid * 0.35 + targetTreble * 0.15) * 1.6,
        );
      } else {
        // No spectrum: ambient drift only. It is intentionally slow and quiet
        // so it reads as "idle", never as a fake analyser.
        const idle = 0.5 + 0.5 * Math.sin(now / 4200);
        targetLevel = 0.06 + idle * 0.06;
        targetBass = 0.05 + idle * 0.05;
        targetMid = 0.04 + idle * 0.04;
        targetTreble = 0.03 + idle * 0.03;
        spectrum.fill(0);
      }

      const k = 1 - Math.exp(-dt * smoothRate);
      level += (targetLevel - level) * k;
      bass += (targetBass - bass) * k;
      mid += (targetMid - mid) * k;
      treble += (targetTreble - treble) * k;
      for (let i = 0; i < SPECTRUM_BINS; i++) {
        smoothed[i] += (spectrum[i] - smoothed[i]) * k;
      }

      // Colour transitions are per-frame lerps towards the live target, so a
      // track change crossfades instead of flashing and an edit lands smoothly.
      const target = paletteRef.current;
      current ??= target;
      const colorK = 1 - Math.exp(-dt * 1.6);
      current = {
        primary: mixRgb(current.primary, target.primary, colorK),
        secondary: mixRgb(current.secondary, target.secondary, colorK),
        accent: mixRgb(current.accent, target.accent, colorK),
      };

      const frame: Frame = {
        ctx,
        w,
        h,
        t: now / 1000,
        dt,
        bass,
        mid,
        treble,
        level,
        spectrum: smoothed,
        primary: current.primary,
        secondary: current.secondary,
        accent: current.accent,
        params: p,
        overlaid,
        particles,
        state,
      };

      // A beat is a sharp rise in the low end, not a high absolute level.
      // The sky needs the transient, not loudness.
      if (bass - prevBass > 0.1 && state.shoot <= 0) state.shoot = 1;
      prevBass = bass;
      DRAW[preset](frame);
    };

    if (frozen) {
      // One static frame: the wallpaper is still there, it just does not move.
      paintStatic();
    } else {
      // Paint once before the first animation frame so the wallpaper is on
      // screen at the first paint, not a frame later on a cold start.
      paintStatic();
      raf = requestAnimationFrame(draw);
    }

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
    // Quality changes the pixel budget and frame rate, and `still` switches
    // between a loop and a single frame, so both rebuild. Everything else is
    // read through the refs above.
  }, [analyser, performanceMode, preset, params.quality, overlaid, still]);

  return (
    <canvas
      ref={canvasRef}
      className={cn("block size-full", className)}
      aria-hidden="true"
    />
  );
}

/** Custom photo/video, the effect canvas and the dark wash, as one block. */
export function LiveWallpaperSurface({
  config,
  className,
  still = false,
}: {
  config: LiveWallpaperConfig;
  className?: string;
  still?: boolean;
}) {
  const [resolved, setResolved] = useState<{ key: string; url: string } | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const background = config.background;
  const params = config.params;
  const backgroundKey = background?.key ?? null;

  useEffect(() => {
    if (!backgroundKey) return;
    let alive = true;
    let url: string | null = null;
    void getWallpaperUrl(backgroundKey)
      .then((next) => {
        if (!alive) {
          if (next) URL.revokeObjectURL(next);
          return;
        }
        url = next;
        if (next) setResolved({ key: backgroundKey, url: next });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      // The object URL belongs to this key only; removing the background or
      // switching files releases it here rather than leaking per apply.
      if (url) URL.revokeObjectURL(url);
    };
  }, [backgroundKey]);

  const backgroundUrl =
    resolved !== null && backgroundKey !== null && resolved.key === backgroundKey
      ? resolved.url
      : null;

  const fit =
    background?.fit === "contain"
      ? "object-contain"
      : background?.fit === "fill"
        ? "object-fill"
        : "object-cover";
  const mediaStyle = { filter: `blur(${Math.min(params.blur, 12)}px)` };
  const loopingVideo = !!backgroundUrl && background?.type === "video";

  // A still surface must be still all the way down. The canvas already paints
  // one frame and stops; a looped background video would keep decoding behind
  // it, so it pauses on its current frame instead of being removed (the frame
  // stays visible behind a non-modal page).
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !loopingVideo) return;
    if (still) video.pause();
    else void video.play().catch(() => undefined);
  }, [still, loopingVideo, backgroundUrl]);

  return (
    <div
      className={cn("overflow-hidden", className)}
      style={{ opacity: params.opacity / 100 }}
      aria-hidden="true"
    >
      {background && backgroundUrl ? (
        background.type === "video" ? (
          <video
            ref={videoRef}
            src={backgroundUrl}
            autoPlay={!still}
            muted
            loop
            playsInline
            className={cn("absolute inset-0 size-full", fit)}
            style={mediaStyle}
          />
        ) : (
          <img
            src={backgroundUrl}
            alt=""
            className={cn("absolute inset-0 size-full", fit)}
            style={mediaStyle}
          />
        )
      ) : null}
      <div
        className="absolute inset-0"
        style={{
          filter: `blur(${params.blur}px) brightness(${params.brightness}%)`,
          transform: "scale(1.06)",
        }}
      >
        <LiveWallpaperCanvas config={config} still={still} />
      </div>
      <div
        className="absolute inset-0"
        style={{ backgroundColor: `rgba(0,0,0,${params.darkness / 100})` }}
      />
    </div>
  );
}

/**
 * What AppShell renders: sits behind the app, never takes a pointer event, and
 * holds still whenever the shell says so.
 */
export function LiveWallpaperHost({ still }: { still: boolean }) {
  const { active } = useLiveWallpaper();
  if (!active) return null;
  return (
    <LiveWallpaperSurface
      config={active}
      still={still}
      className="pointer-events-none absolute inset-0 -z-10"
    />
  );
}
