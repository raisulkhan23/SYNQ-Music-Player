import { useState } from "react";
import {
  AudioLines,
  Gauge,
  Headphones,
  Moon,
  SlidersHorizontal,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import {
  ENHANCER_ENGINES,
  EQ_BAND_INDEX_MID,
  audioGraphFailed,
} from "@/lib/audio";
import {
  ENHANCER_MAX,
  ENHANCER_MIN,
  EQ_BAND_LABELS,
  EQ_MAX_DB,
  EQ_MIN_DB,
  FX_MAX,
  FX_MIN,
  PITCH_MAX,
  PITCH_MIN,
  SPEED_MAX,
  SPEED_MIN,
  SPEED_STEP,
  VOLUME_GAIN_MAX,
  VOLUME_GAIN_MIN,
  formatDb,
  formatPercent,
  formatPitch,
  formatSpeed,
} from "@/lib/audioSettings";
import { formatRemaining, useSleepCountdown } from "@/lib/sleepTimer";
import { useAudioSettingsStore } from "@/store/audioSettings";
import { usePlayerStore } from "@/store/player";

import { MeloModal } from "./MeloModal";

/**
 * Melo's Audio card: the sheet behind the playbar's Audio button.
 *
 * Melo opens this instead of navigating anywhere — a tabbed card (Enhancer /
 * Speed & Pitch / Audio FX / Equalizer / Sleep) that applies every change on
 * input, with no OK button. The shape, tab order, labels and per-control value
 * readouts are the reference's; the values are SYNQ's real audio engine, so
 * what the sheet shows is what is sounding.
 */

export type MeloAudioTab = "enhancer" | "speed" | "fx" | "eq" | "sleep";

const TABS: { id: MeloAudioTab; label: string; icon: LucideIcon }[] = [
  { id: "enhancer", label: "Enhancer", icon: Headphones },
  { id: "speed", label: "Speed & Pitch", icon: Gauge },
  { id: "fx", label: "Audio FX", icon: AudioLines },
  { id: "eq", label: "Equalizer", icon: SlidersHorizontal },
  { id: "sleep", label: "Sleep", icon: Moon },
];

function SliderRow({
  label,
  value,
  min,
  max,
  step,
  format,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  disabled?: boolean;
  onChange: (v: number) => void;
}) {
  return (
    <div className={`melo-audio-setting${disabled ? " disabled" : ""}`}>
      <div className="melo-audio-top">
        <span className="melo-audio-name">{label}</span>
        <span className="melo-audio-value">{format(value)}</span>
      </div>
      <input
        type="range"
        className="melo-audio-range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-label={label}
        aria-valuetext={format(value)}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  );
}

function SwitchRow({
  label,
  hint,
  checked,
  disabled,
  onToggle,
  badge,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onToggle: () => void;
  badge?: string;
}) {
  return (
    <div className={`melo-audio-setting${disabled ? " disabled" : ""}`}>
      <div className="melo-audio-top">
        <div className="melo-audio-copy">
          <span className="melo-audio-name">
            {label}
            {badge ? <span className="melo-badge">{badge}</span> : null}
          </span>
          {hint ? <span className="melo-audio-hint">{hint}</span> : null}
        </div>
        <button
          type="button"
          className={`melo-switch${checked ? " on" : ""}`}
          role="switch"
          aria-checked={checked}
          aria-label={label}
          disabled={disabled}
          onClick={onToggle}
        />
      </div>
    </div>
  );
}

export function MeloAudioSheet({
  onClose,
  initialTab = "speed",
  notify,
}: {
  onClose: () => void;
  initialTab?: MeloAudioTab;
  notify?: (text: string) => void;
}) {
  const [tab, setTab] = useState<MeloAudioTab>(initialTab);

  const audio = useAudioSettingsStore((s) => s.audio);
  const modified = useAudioSettingsStore((s) => s.modified);
  const setSpeed = useAudioSettingsStore((s) => s.setSpeed);
  const setSpeedPitch = useAudioSettingsStore((s) => s.setSpeedPitch);
  const setPitch = useAudioSettingsStore((s) => s.setPitch);
  const setVolumeGain = useAudioSettingsStore((s) => s.setVolumeGain);
  const setReverb = useAudioSettingsStore((s) => s.setReverb);
  const setDistortion = useAudioSettingsStore((s) => s.setDistortion);
  const setEcho = useAudioSettingsStore((s) => s.setEcho);
  const setEqBass = useAudioSettingsStore((s) => s.setEqBass);
  const setEqTreble = useAudioSettingsStore((s) => s.setEqTreble);
  const setEqBand = useAudioSettingsStore((s) => s.setEqBand);
  const resetEqBands = useAudioSettingsStore((s) => s.resetEqBands);
  const setEnhancerEnabled = useAudioSettingsStore((s) => s.setEnhancerEnabled);
  const setEnhancerEngine = useAudioSettingsStore((s) => s.setEnhancerEngine);
  const setEnhancerParam = useAudioSettingsStore((s) => s.setEnhancerParam);
  const setNormalize = useAudioSettingsStore((s) => s.setNormalize);
  const resetAll = useAudioSettingsStore((s) => s.resetAll);

  const setRate = usePlayerStore((s) => s.setRate);
  const sleepEndsAt = usePlayerStore((s) => s.sleepEndsAt);
  const sleepAtSongEnd = usePlayerStore((s) => s.sleepAtSongEnd);
  const setSleepTimer = usePlayerStore((s) => s.setSleepTimer);
  const now = useSleepCountdown(sleepEndsAt);

  // Sampled per mount: the graph-failure flag is sticky for the session, so a
  // fresh open re-reads it rather than trusting a value from a previous render.
  const [graphFailed] = useState(() => audioGraphFailed());
  const processingDisabled = graphFailed;

  const sleepStatus =
    sleepEndsAt !== null
      ? formatRemaining(sleepEndsAt - now)
      : sleepAtSongEnd
        ? "End of track"
        : "Off";

  return (
    <MeloModal
      open
      onClose={onClose}
      title="Audio"
      icon={SlidersHorizontal}
      wide
      footer={
        <button
          type="button"
          className="melo-pill"
          onClick={() => {
            resetAll();
            // The playback rate is mirrored in the player store, which owns
            // the HUD, the stored key and both decks' playbackRate.
            setRate(1);
            notify?.("Audio settings reset");
          }}
        >
          Reset audio settings
        </button>
      }
    >
      <div className="melo-audio">
        <nav className="melo-audio-tabs" aria-label="Audio sections">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={`melo-audio-tab${tab === id ? " on" : ""}`}
              aria-label={label}
              aria-pressed={tab === id}
              onClick={() => setTab(id)}
            >
              <Icon size={16} />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <div className="melo-audio-body">
          {graphFailed ? (
            <p className="melo-audio-note">
              Web Audio could not start on this device. Processing controls
              are unavailable. Playback still works.
            </p>
          ) : null}

          {tab === "enhancer" ? (
            <section className="melo-audio-panel" aria-label="Enhancer">
              <SwitchRow
                label="High Quality"
                badge="BETA"
                hint="A harmonic restorer over the whole mix"
                checked={audio.enhancerEnabled}
                disabled={processingDisabled}
                onToggle={() => setEnhancerEnabled(!audio.enhancerEnabled)}
              />

              <div
                className={`melo-audio-setting${processingDisabled ? " disabled" : ""}`}
              >
                <div className="melo-audio-top">
                  <span className="melo-audio-name">Enhancement engine</span>
                </div>
                <select
                  className="melo-select"
                  value={audio.enhancerEngine}
                  disabled={processingDisabled || !audio.enhancerEnabled}
                  aria-label="Enhancement engine"
                  onChange={(event) =>
                    setEnhancerEngine(
                      event.target.value as "harmonic" | "air" | "depth",
                    )
                  }
                >
                  {ENHANCER_ENGINES.map((engine) => (
                    <option key={engine.id} value={engine.id}>
                      {engine.label}: {engine.description}
                    </option>
                  ))}
                </select>
              </div>

              <SliderRow
                label="Vocal Clarity"
                value={audio.enhancerVocal}
                min={ENHANCER_MIN}
                max={ENHANCER_MAX}
                step={1}
                format={formatPercent}
                disabled={processingDisabled || !audio.enhancerEnabled}
                onChange={(v) => setEnhancerParam("vocal", v)}
              />
              <SliderRow
                label="High-End Air"
                value={audio.enhancerAir}
                min={ENHANCER_MIN}
                max={ENHANCER_MAX}
                step={1}
                format={formatPercent}
                disabled={processingDisabled || !audio.enhancerEnabled}
                onChange={(v) => setEnhancerParam("air", v)}
              />
              <SliderRow
                label="Bass Depth"
                value={audio.enhancerBass}
                min={ENHANCER_MIN}
                max={ENHANCER_MAX}
                step={1}
                format={formatPercent}
                disabled={processingDisabled || !audio.enhancerEnabled}
                onChange={(v) => setEnhancerParam("bass", v)}
              />

              <SwitchRow
                label="Normalize volume"
                hint="Keeps loudness similar between tracks, up to ±12 dB, adjusting as it plays"
                checked={audio.normalize}
                disabled={processingDisabled}
                onToggle={() => setNormalize(!audio.normalize)}
              />
            </section>
          ) : null}

          {tab === "speed" ? (
            <section className="melo-audio-panel" aria-label="Speed and pitch">
              <SliderRow
                label="Speed"
                value={audio.speed}
                min={SPEED_MIN}
                max={SPEED_MAX}
                step={SPEED_STEP}
                format={formatSpeed}
                disabled={processingDisabled}
                onChange={(v) => {
                  setSpeed(v);
                  setRate(v);
                }}
              />
              <SliderRow
                label="Speed (pitch)"
                value={audio.speedPitch}
                min={SPEED_MIN}
                max={SPEED_MAX}
                step={SPEED_STEP}
                format={formatSpeed}
                disabled={processingDisabled}
                onChange={(v) => {
                  setRate(v);
                  setSpeedPitch(v);
                }}
              />
              <SliderRow
                label="Pitch"
                value={audio.pitch}
                min={PITCH_MIN}
                max={PITCH_MAX}
                step={1}
                format={formatPitch}
                disabled={processingDisabled}
                onChange={setPitch}
              />
              <SliderRow
                label="Volume gain"
                value={audio.volumeGain}
                min={VOLUME_GAIN_MIN}
                max={VOLUME_GAIN_MAX}
                step={1}
                format={formatPercent}
                disabled={processingDisabled}
                onChange={setVolumeGain}
              />
              <p className="melo-audio-note">
                Speed keeps the original key. Speed (pitch) moves the key with
                the tempo, like a tape. Pitch applies on top of either one.
              </p>
            </section>
          ) : null}

          {tab === "fx" ? (
            <section className="melo-audio-panel" aria-label="Audio effects">
              <SliderRow
                label="Reverb"
                value={audio.reverb}
                min={FX_MIN}
                max={FX_MAX}
                step={1}
                format={formatPercent}
                disabled={processingDisabled}
                onChange={setReverb}
              />
              <SliderRow
                label="Distortion"
                value={audio.distortion}
                min={FX_MIN}
                max={FX_MAX}
                step={1}
                format={formatPercent}
                disabled={processingDisabled}
                onChange={setDistortion}
              />
              <SliderRow
                label="Echo"
                value={audio.echo}
                min={FX_MIN}
                max={FX_MAX}
                step={1}
                format={formatPercent}
                disabled={processingDisabled}
                onChange={setEcho}
              />
            </section>
          ) : null}

          {tab === "eq" ? (
            <section className="melo-audio-panel" aria-label="Equalizer">
              <SliderRow
                label="Low"
                value={audio.eqBass}
                min={EQ_MIN_DB}
                max={EQ_MAX_DB}
                step={1}
                format={formatDb}
                disabled={processingDisabled}
                onChange={setEqBass}
              />
              <SliderRow
                label="Mid"
                value={audio.eqBands[EQ_BAND_INDEX_MID] ?? 0}
                min={EQ_MIN_DB}
                max={EQ_MAX_DB}
                step={1}
                format={formatDb}
                disabled={processingDisabled}
                onChange={(v) => setEqBand(EQ_BAND_INDEX_MID, v)}
              />
              <SliderRow
                label="High"
                value={audio.eqTreble}
                min={EQ_MIN_DB}
                max={EQ_MAX_DB}
                step={1}
                format={formatDb}
                disabled={processingDisabled}
                onChange={setEqTreble}
              />

              <div className="melo-eq-block">
                <div className="melo-audio-top">
                  <span className="melo-audio-name">10-band equalizer</span>
                  <button
                    type="button"
                    className="melo-pill"
                    disabled={processingDisabled}
                    onClick={resetEqBands}
                  >
                    Reset
                  </button>
                </div>

                <div className="melo-eq-faders">
                  <div className="melo-eq-scale" aria-hidden="true">
                    <span>+12</span>
                    <span>0</span>
                    <span>−12</span>
                  </div>
                  <div className="melo-eq-bands">
                    {EQ_BAND_LABELS.map((label, index) => {
                      const gain = audio.eqBands[index] ?? 0;
                      return (
                        <label key={label} className="melo-eq-band">
                          <span className="melo-eq-gain">{formatDb(gain)}</span>
                          <input
                            type="range"
                            className="melo-eq-fader"
                            min={EQ_MIN_DB}
                            max={EQ_MAX_DB}
                            step={1}
                            value={gain}
                            disabled={processingDisabled}
                            aria-label={`${label} Hz`}
                            aria-valuetext={formatDb(gain)}
                            onChange={(event) =>
                              setEqBand(index, Number(event.target.value))
                            }
                          />
                          <span className="melo-eq-label">{label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>
            </section>
          ) : null}

          {tab === "sleep" ? (
            <section className="melo-audio-panel" aria-label="Sleep timer">
              <div className="melo-audio-setting">
                <div className="melo-audio-top">
                  <span className="melo-audio-name">Sleep timer</span>
                  <span className="melo-audio-value">{sleepStatus}</span>
                </div>
                <div className="melo-audio-chips">
                  {[15, 30, 45, 60].map((minutes) => (
                    <button
                      key={minutes}
                      type="button"
                      className="melo-pill"
                      aria-pressed={sleepEndsAt !== null}
                      onClick={() => setSleepTimer(minutes)}
                    >
                      {minutes} min
                    </button>
                  ))}
                  <button
                    type="button"
                    className={`melo-pill${sleepAtSongEnd ? " on" : ""}`}
                    onClick={() => setSleepTimer("end")}
                  >
                    End of track
                  </button>
                  <button
                    type="button"
                    className="melo-pill"
                    onClick={() => setSleepTimer(null)}
                  >
                    Turn off
                  </button>
                </div>
                <span className="melo-audio-hint">
                  Playback stops when the timer runs out.
                </span>
              </div>
            </section>
          ) : null}

          {modified && tab !== "sleep" ? (
            <p className="melo-audio-modified">
              <span aria-hidden="true" /> Audio settings modified
            </p>
          ) : null}
        </div>
      </div>
    </MeloModal>
  );
}
