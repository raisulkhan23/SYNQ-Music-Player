import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Info, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";
import {
  FX_DEFINITIONS,
  FX_KIND_LABELS,
  fxDefinition,
  type FxDefinition,
  type FxKind,
  type FxParamSpec,
} from "@/lib/fx/catalog";
import { sampleCurve } from "@/lib/fx/dsp";
import { DISTORTION_CURVES } from "@/lib/fx/dsp";
import { FX_PRESETS, FX_PRESET_GROUPS } from "@/lib/fx/presets";
import { ensureAnalyser } from "@/lib/audio";
import { useAudioSettingsStore } from "@/store/audioSettings";

/**
 * The studio: preset browsing, the effect chain, per-effect parameters and the
 * graphs that show what the chain is doing.
 *
 * Every control writes through the settings store, which applies to the engine
 * before it renders. The drawings below read the same numbers the engine
 * received: the EQ curve is computed from the live band gains, the transfer
 * curve is the exact array the WaveShaper is fed, and the spectrum is the
 * analyser that sits in the output path.
 */

function formatValue(spec: FxParamSpec, value: number): string {
  switch (spec.unit) {
    case "db":
      return `${value > 0 ? "+" : ""}${value.toFixed(1)} dB`;
    case "ms":
      return `${Math.round(value)} ms`;
    case "hz":
      return value >= 1000 ? `${(value / 1000).toFixed(1)} kHz` : `${Math.round(value)} Hz`;
    case "khz":
      return `${value.toFixed(0)} kHz`;
    case "pct":
      return `${Math.round(value)}%`;
    case "bits":
      return `${Math.round(value)} bit`;
    case "x":
      return value < 10 ? `${value.toFixed(2)}x` : `${Math.round(value)}x`;
    default:
      return String(Math.round(value));
  }
}

// --- visualisations ---------------------------------------------------------

/** RBJ biquad coefficients, used only to draw the EQ response. */
function biquadMagnitude(
  type: "peaking" | "lowshelf" | "highshelf",
  freq: number,
  q: number,
  gainDb: number,
  at: number,
  sampleRate = 48000,
): number {
  const a = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * freq) / sampleRate;
  const alpha = Math.sin(w0) / (2 * Math.max(0.05, q));
  const cos = Math.cos(w0);
  let b0 = 1;
  let b1 = 0;
  let b2 = 0;
  let a0 = 1;
  let a1 = 0;
  let a2 = 0;
  if (type === "peaking") {
    b0 = 1 + alpha * a;
    b1 = -2 * cos;
    b2 = 1 - alpha * a;
    a0 = 1 + alpha / a;
    a1 = -2 * cos;
    a2 = 1 - alpha / a;
  } else {
    const s = 1;
    const beta = Math.sqrt(a) / Math.max(0.05, q);
    if (type === "lowshelf") {
      b0 = a * (a + 1 - (a - 1) * cos + beta * s);
      b1 = 2 * a * (a - 1 - (a + 1) * cos);
      b2 = a * (a + 1 - (a - 1) * cos - beta * s);
      a0 = a + 1 + (a - 1) * cos + beta * s;
      a1 = -2 * (a - 1 + (a + 1) * cos);
      a2 = a + 1 + (a - 1) * cos - beta * s;
    } else {
      b0 = a * (a + 1 + (a - 1) * cos + beta * s);
      b1 = -2 * a * (a - 1 + (a + 1) * cos);
      b2 = a * (a + 1 + (a - 1) * cos - beta * s);
      a0 = a + 1 - (a - 1) * cos + beta * s;
      a1 = 2 * (a - 1 - (a + 1) * cos);
      a2 = a + 1 - (a - 1) * cos - beta * s;
    }
  }
  const w = (2 * Math.PI * at) / sampleRate;
  const cosW = Math.cos(w);
  const sinW = Math.sin(w);
  const numerator =
    b0 * b0 +
    b1 * b1 +
    b2 * b2 +
    2 * (b0 * b1 + b1 * b2) * cosW +
    2 * b0 * b2 * Math.cos(2 * w);
  const denominator =
    a0 * a0 +
    a1 * a1 +
    a2 * a2 +
    2 * (a0 * a1 + a1 * a2) * cosW +
    2 * a0 * a2 * Math.cos(2 * w);
  void sinW;
  return Math.sqrt(Math.max(1e-9, numerator) / Math.max(1e-9, denominator));
}

const EQ_FREQS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const EQ_Q = 1.1;

/** The response of the user EQ, drawn from the live settings. */
function EqCurve({
  bands,
  bass,
  treble,
  bypass,
}: {
  bands: number[];
  bass: number;
  treble: number;
  bypass: boolean;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.max(1, Math.floor(height * dpr));
    const g = canvas.getContext("2d");
    if (!g) return;
    g.scale(dpr, dpr);
    g.clearRect(0, 0, width, height);

    // grid: one line per band, plus the 0 dB axis
    g.strokeStyle = "rgba(255,255,255,0.07)";
    g.lineWidth = 1;
    for (const freq of EQ_FREQS) {
      const x = (Math.log10(freq / 20) / Math.log10(20000 / 20)) * width;
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, height);
      g.stroke();
    }
    g.strokeStyle = "rgba(255,255,255,0.14)";
    g.beginPath();
    g.moveTo(0, height / 2);
    g.lineTo(width, height / 2);
    g.stroke();

    g.beginPath();
    g.strokeStyle = bypass ? "rgba(255,255,255,0.3)" : "rgb(190, 242, 100)";
    g.lineWidth = 2;
    for (let px = 0; px <= width; px += 2) {
      const freq = 20 * Math.pow(1000, px / width);
      let db = 0;
      if (!bypass) {
        db += 20 * Math.log10(biquadMagnitude("lowshelf", 150, 0.7, bass, freq));
        db += 20 * Math.log10(biquadMagnitude("highshelf", 6000, 0.7, treble, freq));
        for (let i = 0; i < EQ_FREQS.length; i++) {
          const band = bands[i] ?? 0;
          if (band === 0) continue;
          db += 20 * Math.log10(biquadMagnitude("peaking", EQ_FREQS[i], EQ_Q, band, freq));
        }
      }
      const y = height / 2 - (db / 18) * (height / 2);
      if (px === 0) g.moveTo(px, y);
      else g.lineTo(px, y);
    }
    g.stroke();
  }, [bands, bass, treble, bypass]);
  return (
    <canvas
      ref={ref}
      className="h-24 w-full"
      role="img"
      aria-label="Equalizer frequency response"
    />
  );
}

/** The transfer curve of the selected distortion, from the real curve array. */
function TransferCurve({ effectId, drive }: { effectId: string; drive: number }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const build = DISTORTION_CURVES[effectId];
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.max(1, Math.floor(height * dpr));
    const g = canvas.getContext("2d");
    if (!g) return;
    g.scale(dpr, dpr);
    g.clearRect(0, 0, width, height);
    g.strokeStyle = "rgba(255,255,255,0.12)";
    g.beginPath();
    g.moveTo(0, height / 2);
    g.lineTo(width, height / 2);
    g.stroke();
    if (!build) return;
    const points = sampleCurve(build(drive), 96);
    g.beginPath();
    g.strokeStyle = "rgb(190, 242, 100)";
    g.lineWidth = 2;
    points.forEach((value, index) => {
      const x = (index / (points.length - 1)) * width;
      const y = height / 2 - (value * height) / 2;
      if (index === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    });
    g.stroke();
  }, [effectId, drive]);
  return (
    <canvas
      ref={ref}
      className="h-20 w-full"
      role="img"
      aria-label="Transfer curve of the selected distortion"
    />
  );
}

/** The live spectrum of the output, read from the graph's own analyser. */
function Spectrum() {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let frame = 0;
    let data: Uint8Array | null = null;
    const draw = () => {
      const analyser = ensureAnalyser();
      const g = canvas.getContext("2d");
      if (!g) return;
      const dpr = window.devicePixelRatio || 1;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (canvas.width !== Math.floor(width * dpr)) {
        canvas.width = Math.max(1, Math.floor(width * dpr));
        canvas.height = Math.max(1, Math.floor(height * dpr));
      }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, width, height);
      // A baseline first: silence, a hidden tab or a paused track must still
      // look like a spectrum at rest instead of an empty rectangle.
      g.fillStyle = "rgba(255,255,255,0.12)";
      g.fillRect(0, height - 1, width, 1);
      if (analyser) {
        if (!data || data.length !== analyser.frequencyBinCount) {
          data = new Uint8Array(analyser.frequencyBinCount);
        }
        analyser.getByteFrequencyData(data as Uint8Array<ArrayBuffer>);
        const bars = 48;
        const step = Math.floor(data.length / bars);
        for (let i = 0; i < bars; i++) {
          let value = 0;
          for (let j = 0; j < step; j++) value = Math.max(value, data[i * step + j]);
          const barHeight = (value / 255) * height;
          g.fillStyle = `rgba(190, 242, 100, ${0.25 + (value / 255) * 0.6})`;
          g.fillRect((i / bars) * width, height - barHeight, width / bars - 1.5, barHeight);
        }
      } else {
        g.fillStyle = "rgba(255,255,255,0.35)";
        g.font = "11px system-ui";
        g.fillText("No audio graph yet", 8, height / 2);
      }
      frame = requestAnimationFrame(draw);
    };
    // Draw once now, so the canvas is correct even when rAF is throttled (a
    // background tab, a minimised window) and the panel is opened in that state.
    draw();
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <canvas
      ref={ref}
      className="h-16 w-full"
      role="img"
      aria-label="Live output spectrum"
    />
  );
}

// --- controls ---------------------------------------------------------------

function Toggle({
  on,
  onChange,
  label,
}: {
  on: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={cn(
        "relative h-5 w-9 shrink-0 rounded-full border transition-colors",
        on
          ? "border-transparent bg-[rgb(var(--tint-fill))]"
          : "border-white/15 bg-white/[0.06]",
      )}
    >
      <span
        className={cn(
          "absolute top-0.5 size-3.5 rounded-full bg-white transition-transform",
          on ? "translate-x-[18px]" : "translate-x-0.5",
        )}
      />
    </button>
  );
}

function ParamRow({
  spec,
  value,
  onChange,
  disabled,
}: {
  spec: FxParamSpec;
  value: number;
  onChange: (next: number) => void;
  disabled?: boolean;
}) {
  return (
    <div className={cn("py-1.5", disabled && "opacity-50")}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-xs font-medium">{spec.label}</span>
        <span className="text-[11px] tabular-nums text-muted-foreground">
          {formatValue(spec, value)}
        </span>
      </div>
      <Slider
        value={[value]}
        min={spec.min}
        max={spec.max}
        step={spec.step}
        disabled={disabled}
        onValueChange={([next]) => onChange(next)}
        aria-label={spec.label}
        aria-valuetext={formatValue(spec, value)}
        className="mt-1.5"
      />
      {spec.hint && (
        <p className="mt-1 text-[10px] leading-snug text-muted-foreground/70">
          {spec.hint}
        </p>
      )}
    </div>
  );
}

function EffectEditor({ instanceKey, disabled }: { instanceKey: string; disabled: boolean }) {
  const audio = useAudioSettingsStore((s) => s.audio);
  const setFxParam = useAudioSettingsStore((s) => s.setFxParam);
  const resetFxInstance = useAudioSettingsStore((s) => s.resetFxInstance);
  const instance = audio.fx.instances[instanceKey];
  if (!instance) return null;
  const definition = fxDefinition(instance.id);
  if (!definition) return null;
  return (
    <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold">{definition.label}</h4>
          <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
            {definition.description}
          </p>
        </div>
        <button
          type="button"
          onClick={() => resetFxInstance(instanceKey)}
          className="flex shrink-0 items-center gap-1 rounded-full border border-white/10 px-2 py-1 text-[10px] text-muted-foreground transition-colors hover:text-foreground"
        >
          <RotateCcw className="size-3" aria-hidden="true" />
          Reset
        </button>
      </div>
      {definition.kind === "distortion" && (
        <div className="mt-2 rounded-lg bg-black/30 p-1">
          <TransferCurve
            effectId={instance.id}
            drive={instance.params.drive ?? 50}
          />
        </div>
      )}
      <div className="mt-1">
        {definition.params.map((spec) => (
          <ParamRow
            key={spec.key}
            spec={spec}
            value={instance.params[spec.key] ?? spec.default}
            disabled={disabled}
            onChange={(next) => setFxParam(instanceKey, spec.key, next)}
          />
        ))}
      </div>
    </div>
  );
}

function AddEffect({ onAdd }: { onAdd: (id: string) => void }) {
  const [kind, setKind] = useState<FxKind>("distortion");
  const options = FX_DEFINITIONS.filter((definition) => definition.kind === kind);
  const kinds = Object.keys(FX_KIND_LABELS) as FxKind[];
  return (
    <div className="rounded-xl border border-dashed border-white/10 px-3 py-2">
      <div className="flex flex-wrap gap-1">
        {kinds.map((entry) => (
          <button
            key={entry}
            type="button"
            onClick={() => setKind(entry)}
            aria-pressed={kind === entry}
            className={cn(
              "rounded-full px-2 py-1 text-[10px] font-medium transition-colors",
              kind === entry
                ? "bg-white/12 text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {FX_KIND_LABELS[entry].split(" and ")[0]}
          </button>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {options.map((definition: FxDefinition) => (
          <button
            key={definition.id}
            type="button"
            onClick={() => onAdd(definition.id)}
            className="rounded-full border border-white/12 px-2.5 py-1 text-[11px] transition-colors hover:border-[rgb(var(--tint-fill))] hover:text-foreground"
          >
            {definition.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function ChainList({
  selected,
  onSelect,
  disabled,
}: {
  selected: string | null;
  onSelect: (key: string) => void;
  disabled: boolean;
}) {
  const fx = useAudioSettingsStore((s) => s.audio.fx);
  const toggleFx = useAudioSettingsStore((s) => s.toggleFx);
  const moveFx = useAudioSettingsStore((s) => s.moveFx);
  const removeFx = useAudioSettingsStore((s) => s.removeFx);

  if (fx.order.length === 0) {
    return (
      <p className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-4 text-center text-[11px] text-muted-foreground">
        No effects yet. Add one below, or start from a preset.
      </p>
    );
  }

  return (
    <ul className="space-y-1">
      {fx.order.map((key, index) => {
        const instance = fx.instances[key];
        const definition = fxDefinition(instance?.id ?? "");
        if (!instance || !definition) return null;
        return (
          <li
            key={key}
            className={cn(
              "flex items-center gap-2 rounded-lg border px-2 py-1.5 transition-colors",
              selected === key
                ? "border-[rgb(var(--tint-fill))]/60 bg-white/[0.05]"
                : "border-white/[0.06] bg-white/[0.02]",
            )}
          >
            <Toggle
              on={instance.enabled}
              label={`${definition.label} enabled`}
              onChange={() => toggleFx(key)}
            />
            <button
              type="button"
              onClick={() => onSelect(key)}
              className="flex min-w-0 flex-1 items-baseline gap-2 text-left"
            >
              <span className="text-[11px] tabular-nums text-muted-foreground">
                {index + 1}
              </span>
              <span
                className={cn(
                  "truncate text-xs font-medium",
                  !instance.enabled && "text-muted-foreground line-through",
                )}
              >
                {definition.label}
              </span>
            </button>
            <button
              type="button"
              aria-label={`Move ${definition.label} earlier`}
              disabled={disabled || index === 0}
              onClick={() => moveFx(key, -1)}
              className="rounded p-1 text-muted-foreground transition-colors hover:text-foreground disabled:opacity-30"
            >
              <ArrowUp className="size-3" />
            </button>
            <button
              type="button"
              aria-label={`Move ${definition.label} later`}
              disabled={disabled || index === fx.order.length - 1}
              onClick={() => moveFx(key, 1)}
              className="rounded p-1 text-muted-foreground transition-colors hover:text-foreground disabled:opacity-30"
            >
              <ArrowDown className="size-3" />
            </button>
            <button
              type="button"
              aria-label={`Remove ${definition.label}`}
              onClick={() => removeFx(key)}
              className="rounded p-1 text-muted-foreground transition-colors hover:text-red-300"
            >
              <Trash2 className="size-3" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function PresetPicker({ disabled }: { disabled: boolean }) {
  const preset = useAudioSettingsStore((s) => s.audio.fxPreset);
  const applyFxPreset = useAudioSettingsStore((s) => s.applyFxPreset);
  const [group, setGroup] = useState<(typeof FX_PRESET_GROUPS)[number]>("Listening");
  const visible = FX_PRESETS.filter((entry) => entry.group === group);
  const current = FX_PRESETS.find((entry) => entry.id === preset);

  return (
    <div>
      <div className="flex flex-wrap gap-1">
        {FX_PRESET_GROUPS.map((entry) => (
          <button
            key={entry}
            type="button"
            onClick={() => setGroup(entry)}
            aria-pressed={group === entry}
            className={cn(
              "rounded-full px-2 py-1 text-[10px] font-medium transition-colors",
              group === entry
                ? "bg-white/12 text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {entry}
          </button>
        ))}
      </div>
      <div className="mt-2 grid grid-cols-2 gap-1.5">
        {visible.map((entry) => (
          <button
            key={entry.id}
            type="button"
            disabled={disabled}
            onClick={() => applyFxPreset(entry.id)}
            aria-pressed={preset === entry.id}
            className={cn(
              "rounded-lg border px-2.5 py-1.5 text-left text-[11px] font-medium transition-colors",
              preset === entry.id
                ? "border-[rgb(var(--tint-fill))]/70 bg-[color-mix(in_oklab,var(--primary)_14%,transparent)] text-primary"
                : "border-white/[0.08] text-muted-foreground hover:border-white/25 hover:text-foreground",
            )}
          >
            {entry.label}
          </button>
        ))}
      </div>
      <p className="mt-2 min-h-8 text-[11px] leading-snug text-muted-foreground">
        {current
          ? current.summary
          : "Custom chain. Every change from here is yours to keep."}
      </p>
    </div>
  );
}

function SavedChains({ disabled }: { disabled: boolean }) {
  const savedChains = useAudioSettingsStore((s) => s.savedChains);
  const saveCurrentChain = useAudioSettingsStore((s) => s.saveCurrentChain);
  const applySavedChain = useAudioSettingsStore((s) => s.applySavedChain);
  const deleteSavedChain = useAudioSettingsStore((s) => s.deleteSavedChain);
  const renameSavedChain = useAudioSettingsStore((s) => s.renameSavedChain);
  const [name, setName] = useState("");

  return (
    <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2">
      <div className="flex items-center gap-2">
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Name this chain"
          aria-label="Chain name"
          className="min-w-0 flex-1 rounded-lg border border-white/10 bg-transparent px-2 py-1 text-xs outline-none focus-visible:border-[rgb(var(--tint-fill))]"
        />
        <button
          type="button"
          disabled={disabled || !name.trim()}
          onClick={() => {
            const saved = saveCurrentChain(name);
            if (saved) {
              setName("");
              toast.success(`Saved "${saved.name}"`);
            }
          }}
          className="shrink-0 rounded-full border border-white/12 px-3 py-1 text-[11px] font-semibold transition-colors hover:border-white/30 disabled:opacity-40"
        >
          Save
        </button>
      </div>
      {savedChains.length > 0 && (
        <ul className="mt-2 space-y-1">
          {savedChains.map((entry) => (
            <li key={entry.id} className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => applySavedChain(entry.id)}
                className="min-w-0 flex-1 truncate text-left text-[11px] text-muted-foreground transition-colors hover:text-foreground"
                title={`Load ${entry.name}`}
              >
                {entry.name}
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = window.prompt("Rename chain", entry.name);
                  if (next) renameSavedChain(entry.id, next);
                }}
                className="rounded px-1 py-0.5 text-[10px] text-muted-foreground hover:text-foreground"
              >
                Rename
              </button>
              <button
                type="button"
                aria-label={`Delete ${entry.name}`}
                onClick={() => deleteSavedChain(entry.id)}
                className="rounded p-1 text-muted-foreground transition-colors hover:text-red-300"
              >
                <Trash2 className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The chain as a left-to-right processing order, from the live state. */
function ChainDiagram() {
  const fx = useAudioSettingsStore((s) => s.audio.fx);
  const active = fx.order.filter((key) => fx.instances[key]?.enabled);
  return (
    <div className="flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground">
      <span className="rounded bg-white/[0.06] px-1.5 py-0.5">Deck</span>
      {active.map((key) => (
        <span key={key} className="flex items-center gap-1">
          <span aria-hidden="true">›</span>
          <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-foreground">
            {fxDefinition(fx.instances[key].id)?.label ?? "Effect"}
          </span>
        </span>
      ))}
      <span aria-hidden="true">›</span>
      <span className="rounded bg-white/[0.06] px-1.5 py-0.5">Output</span>
      {fx.bypass && <span className="ml-1 text-amber-300">Bypassed</span>}
    </div>
  );
}

export function FxStudio({ disabled }: { disabled: boolean }) {
  const audio = useAudioSettingsStore((s) => s.audio);
  const addFx = useAudioSettingsStore((s) => s.addFx);
  const resetChain = useAudioSettingsStore((s) => s.resetChain);
  const setFxBypass = useAudioSettingsStore((s) => s.setFxBypass);
  const setEqBypass = useAudioSettingsStore((s) => s.setEqBypass);
  const [picked, setPicked] = useState<string | null>(null);

  // Selection is derived, not synchronised: a removed effect cannot leave a
  // dangling key behind, and the first effect opens by default.
  const selected =
    picked && audio.fx.instances[picked] ? picked : (audio.fx.order[0] ?? null);

  const kindsInUse = useMemo(() => {
    const counts = new Map<FxKind, number>();
    for (const key of audio.fx.order) {
      const instance = audio.fx.instances[key];
      const definition = instance ? fxDefinition(instance.id) : undefined;
      if (!definition) continue;
      counts.set(definition.kind, (counts.get(definition.kind) ?? 0) + 1);
    }
    return counts;
  }, [audio.fx]);

  return (
    <div className="space-y-2 pb-2">
      <EqCurve
        bands={audio.eqBands}
        bass={audio.eqBass}
        treble={audio.eqTreble}
        bypass={audio.eqBypass}
      />
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-muted-foreground">
          EQ response, 20 Hz to 20 kHz
        </span>
        <button
          type="button"
          onClick={() => setEqBypass(!audio.eqBypass)}
          aria-pressed={audio.eqBypass}
          className={cn(
            "rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-colors",
            audio.eqBypass
              ? "border-amber-300/50 text-amber-300"
              : "border-white/12 text-muted-foreground hover:text-foreground",
          )}
        >
          {audio.eqBypass ? "EQ bypassed" : "Bypass EQ"}
        </button>
      </div>

      <Spectrum />
      <ChainDiagram />

      <section>
        <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          Presets
        </h3>
        <div className="mt-1">
          <PresetPicker disabled={disabled} />
        </div>
      </section>

      <section>
        <div className="flex items-center justify-between">
          <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Chain
          </h3>
          <div className="flex items-center gap-2">
            <Toggle
              on={!audio.fx.bypass}
              label="Effect chain active"
              onChange={(on) => setFxBypass(!on)}
            />
            <button
              type="button"
              onClick={() => {
                resetChain();
                toast.success("Chain cleared");
              }}
              className="rounded-full border border-white/10 px-2 py-0.5 text-[10px] text-muted-foreground transition-colors hover:text-foreground"
            >
              Clear
            </button>
          </div>
        </div>
        <div className="mt-1 space-y-1">
          <ChainList
            selected={selected}
            disabled={disabled}
            onSelect={(key) => setPicked(key)}
          />
          {selected && <EffectEditor instanceKey={selected} disabled={disabled} />}
          <AddEffect
            onAdd={(id) => {
              const key = addFx(id);
              if (key) setPicked(key);
            }}
          />
        </div>
        {kindsInUse.size > 0 && (
          <p className="mt-1 text-[10px] text-muted-foreground">
            {audio.fx.order.filter((key) => audio.fx.instances[key]?.enabled).length} of{" "}
            {audio.fx.order.length} effects processing.
          </p>
        )}
      </section>

      <section>
        <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          Your chains
        </h3>
        <div className="mt-1">
          <SavedChains disabled={disabled} />
        </div>
      </section>

      <p className="flex items-start gap-1.5 rounded-lg border border-white/[0.07] bg-white/[0.02] px-2.5 py-2 text-[10px] leading-snug text-muted-foreground">
        <Info className="mt-px size-3 shrink-0" aria-hidden="true" />
        <span>
          Effects run in the Web Audio graph. YouTube tracks move to a direct
          audio stream while any processing is on, because the YouTube embed
          plays in a cross-origin frame that cannot be processed. If a stream
          cannot be resolved, playback stays on the embed and these controls
          have no audible effect.
        </span>
      </p>
    </div>
  );
}
