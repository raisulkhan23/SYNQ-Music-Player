import { Link } from "react-router";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowRight, Download, Pause, Play, SkipBack, SkipForward } from "lucide-react";

import { Logo } from "@/components/brand/Logo";
import { InstallAppButton } from "@/components/pwa/InstallAppButton";
import { SiteFooter } from "@/components/landing/SiteFooter";
import { publicAsset } from "@/lib/publicAsset";

/**
 * The landing page.
 *
 * It leads with the thing SYNQ actually ships that other players do not: a
 * real audio engine in the browser, with a chain you build yourself. Every
 * number below is a fact about `src/lib/fx/catalog.ts`, so if the catalog
 * changes, this copy is wrong until it changes with it.
 *
 * The single illustration is a still of the studio, drawn from the same curve
 * maths the panel uses. It is marked decorative for assistive tech rather than
 * pretending to be an interactive widget, and it does not animate on its own.
 */

const WINDOWS_INSTALLER_URL =
  "https://github.com/raisulkhan23/synqmusic/releases/latest/download/synq-windows-setup.exe";

/** The ten EQ bands as the studio ships them, in Hz. */
const EQ_BANDS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

/** A shape for the illustration, from the same band maths the panel draws. */
function eqPath(bands: number[], width = 320, height = 88): string {
  const points: string[] = [];
  for (let px = 0; px <= width; px += 2) {
    const freq = 20 * Math.pow(1000, px / width);
    let db = 0;
    bands.forEach((gain, index) => {
      const centre = Math.log10(EQ_BANDS[index]);
      const distance = Math.log10(freq) - centre;
      db += gain * Math.exp(-(distance * distance) / 0.028);
    });
    const y = height / 2 - (db / 12) * (height / 2);
    points.push(`${px === 0 ? "M" : "L"}${px.toFixed(1)},${y.toFixed(1)}`);
  }
  return points.join(" ");
}

const studioPanels = [
  {
    title: "Ten bands, plus shelves",
    body: "Move a band and the response redraws from the values the filters receive. Bass and treble are shelves at 150 Hz and 6 kHz, and both bypass and reset sit next to the curve instead of in a menu.",
  },
  {
    title: "Fifteen distortion circuits",
    body: "Soft clip, hard clip, overdrive, fuzz, tube, tape, wavefold, bitcrush and the rest. Each one uses its own transfer curve, and the studio draws that curve as you push the drive.",
  },
  {
    title: "Time, movement, space",
    body: "Five reverbs with real impulse responses, five delays including ping-pong and slapback, chorus, flanger, phaser, tremolo, vibrato, eleven filters, a compressor, a gate, a transient shaper and two stereo stages.",
  },
  {
    title: "A chain that is yours",
    body: "Effects run in the order you put them. Turn one off and it leaves the graph entirely, so an unused effect costs nothing. Save a chain, name it, and it comes back on the next launch.",
  },
];

const chainRows = [
  { name: "Tape saturation", detail: "drive 32, mix 55", on: true },
  { name: "Plate reverb", detail: "decay 1.8 s, mix 22", on: true },
  { name: "Compressor", detail: "-20 dB, 3:1", on: true },
  { name: "Stereo width", detail: "140%", on: false },
];

const featureList = [
  {
    title: "A queue that holds your place",
    body: "Reorder what comes next, let autoplay continue, and keep the same song playing while you move between pages.",
  },
  {
    title: "Full-screen listening",
    body: "A visualizer drawn from the live analyser, with the audio panel one pill away when you want to change the sound.",
  },
  {
    title: "Playlists and lyrics",
    body: "Create, rename and reorder playlists, then edit or sync lyrics against the track you are hearing.",
  },
  {
    title: "Downloads with a real progress bar",
    body: "Resumable, range-based downloads with speed, ETA, cancel, retry and an integrity check. Only tracks a provider allows to be saved show the option.",
  },
  {
    title: "Installs like an app",
    body: "Windows installer, signed Android APK, or straight from the browser as a PWA. All three come from the same source.",
  },
  {
    title: "Keys for the basics",
    body: "Space, arrows, N, P and M cover play, seek, volume, next, previous and mute from anywhere in the app.",
  },
];

/** The studio, as a still. Decorative: the real panel is behind the sign-in. */
function StudioStill() {
  const bands = [-1, 2.5, 3.5, 1.5, 0, -1.5, 0.5, 1.5, 2.5, 1];
  return (
    <div
      role="img"
      aria-label="The SYNQ studio panel: an EQ curve, a four-effect chain and a preset row"
      className="flex w-full max-w-md flex-col gap-4 rounded-3xl border border-white/10 bg-[#0b0c11]/85 p-5 shadow-[0_30px_80px_rgba(0,0,0,0.55)]"
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold tracking-[-0.01em]">Studio</span>
        <span className="rounded-full border border-white/10 px-2 py-0.5 text-[10px] text-muted-foreground">
          39 presets
        </span>
      </div>

      <svg viewBox="0 0 320 88" className="w-full" aria-hidden="true">
        <line
          x1="0"
          y1="44"
          x2="320"
          y2="44"
          stroke="rgba(255,255,255,0.14)"
          strokeWidth="1"
        />
        <path
          d={eqPath(bands)}
          fill="none"
          stroke="rgb(203,244,143)"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>

      <div className="flex flex-wrap gap-1.5">
        {["Warm", "Tape", "Wide", "Night"].map((name, index) => (
          <span
            key={name}
            className={
              index === 0
                ? "rounded-full bg-[rgb(203,244,143)]/15 px-2.5 py-1 text-[10px] font-semibold text-[rgb(203,244,143)]"
                : "rounded-full border border-white/10 px-2.5 py-1 text-[10px] text-muted-foreground"
            }
          >
            {name}
          </span>
        ))}
      </div>

      <ul className="space-y-1">
        {chainRows.map((row) => (
          <li
            key={row.name}
            className="flex items-center gap-2 rounded-lg border border-white/[0.07] bg-white/[0.025] px-2.5 py-2"
          >
            <span
              className={
                row.on
                  ? "h-3.5 w-6 shrink-0 rounded-full bg-[rgb(203,244,143)]/80"
                  : "h-3.5 w-6 shrink-0 rounded-full bg-white/12"
              }
            />
            <span className="text-[11px] font-medium">{row.name}</span>
            <span className="ml-auto text-[10px] tabular-nums text-muted-foreground">
              {row.detail}
            </span>
          </li>
        ))}
      </ul>

      <p className="text-[10px] leading-snug text-muted-foreground">
        Four of 51 effects, in the order the chain runs them.
      </p>
    </div>
  );
}

function PlayerStill() {
  return (
    <div
      role="img"
      aria-label="The SYNQ player bar: cover art, title, progress and transport"
      className="w-full max-w-xs rounded-3xl border border-white/10 bg-[#11131a]/85 p-5 shadow-2xl"
    >
      <div className="flex items-center gap-3">
        <img
          src={publicAsset("show-me-love-cover.svg")}
          alt=""
          className="size-12 rounded-xl object-cover"
        />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">Show Me Love</p>
          <p className="text-xs text-muted-foreground">WizTheMc</p>
        </div>
      </div>
      <div className="mt-5 flex items-center justify-center gap-5 text-muted-foreground">
        <SkipBack className="size-4 fill-current" aria-hidden="true" />
        <span className="flex size-11 items-center justify-center rounded-full bg-white text-black">
          <Pause className="size-4 fill-current" aria-hidden="true" />
        </span>
        <SkipForward className="size-4 fill-current" aria-hidden="true" />
      </div>
      <div className="mt-5 flex items-center gap-2 text-[10px] text-muted-foreground">
        <span>1:24</span>
        <div className="h-1 flex-1 rounded-full bg-white/10">
          <div className="h-full w-[38%] rounded-full bg-brand" />
        </div>
        <span>3:32</span>
      </div>
    </div>
  );
}

export default function Landing() {
  const reduceMotion = useReducedMotion();
  const fadeUp = reduceMotion
    ? {}
    : {
        initial: { opacity: 0, y: 16 },
        whileInView: { opacity: 1, y: 0 },
        viewport: { once: true, margin: "-60px" },
        transition: { duration: 0.5, ease: "easeOut" as const },
      };

  return (
    <div className="relative min-h-dvh overflow-x-hidden bg-background pt-[env(safe-area-inset-top)] text-foreground">
      <header className="relative z-20 mx-auto flex h-20 w-full max-w-6xl items-center justify-between px-4 sm:px-6">
        <Logo />
        <nav className="hidden items-center gap-7 text-sm font-medium text-muted-foreground md:flex">
          <a href="#studio" className="transition-colors hover:text-foreground">
            Studio
          </a>
          <a href="#features" className="transition-colors hover:text-foreground">
            Features
          </a>
          <a href="#downloads" className="transition-colors hover:text-foreground">
            Downloads
          </a>
        </nav>
        <div className="flex items-center gap-2">
          <Link
            to="/auth"
            className="hidden rounded-full px-4 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground sm:block"
          >
            Sign in
          </Link>
          <Link
            to="/home"
            className="rounded-full bg-brand px-4 py-2 text-sm font-semibold text-brand-foreground transition-[filter] hover:brightness-105"
          >
            Start listening
          </Link>
        </div>
      </header>

      <section className="relative z-10 mx-auto grid w-full max-w-6xl items-center gap-14 px-4 pt-10 pb-20 sm:px-6 lg:grid-cols-[1.05fr_0.95fr] lg:gap-10 lg:pt-16 lg:pb-28">
        <div>
          <motion.h1
            initial={reduceMotion ? false : { opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
            className="max-w-xl font-display text-[2.75rem] leading-[0.96] font-semibold tracking-[-0.045em] sm:text-6xl"
          >
            Every song, yours to shape.
          </motion.h1>
          <p className="mt-6 max-w-xl text-base leading-7 text-muted-foreground sm:text-lg">
            SYNQ plays what you search for, then hands you the controls: a
            ten-band EQ, fifteen distortion circuits, five reverbs and a chain
            you put in any order. It all runs live in the browser&apos;s audio
            graph, so a change is audible while the track keeps playing.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              to="/home"
              className="rounded-full bg-brand px-6 py-3 text-sm font-semibold text-brand-foreground transition-[filter] hover:brightness-105"
            >
              Start listening free
            </Link>
            <a
              href="#downloads"
              className="inline-flex items-center gap-2 rounded-full border border-white/10 px-5 py-3 text-sm font-semibold text-muted-foreground transition-colors hover:border-white/20 hover:text-foreground"
            >
              <Download className="size-4" aria-hidden="true" />
              Download app
            </a>
            <a
              href="#studio"
              className="rounded-full border border-white/10 px-5 py-3 text-sm font-semibold text-muted-foreground transition-colors hover:border-white/20 hover:text-foreground"
            >
              See the studio
            </a>
          </div>
          <p className="mt-6 text-xs leading-5 text-muted-foreground">
            Browse first. No account needed until you press play.
          </p>
        </div>

        <motion.div
          initial={reduceMotion ? false : { opacity: 0, scale: 0.97, y: 18 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.55, delay: 0.1 }}
          className="flex justify-center lg:justify-end"
        >
          <StudioStill />
        </motion.div>
      </section>

      <section
        id="studio"
        className="relative z-10 mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 sm:py-24"
      >
        <motion.div {...fadeUp} className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16">
          <h2 className="max-w-md font-display text-3xl font-semibold tracking-[-0.03em] sm:text-5xl">
            Sound is a setting here, not a promise.
          </h2>
          <p className="max-w-xl text-base leading-7 text-muted-foreground lg:pt-2">
            Fifty-one effects, grouped by what they do to the signal and wired
            one after another in a chain you control. Thirty-nine presets cover
            the usual starting points; the rest is yours.
          </p>
        </motion.div>

        <div className="mt-12 grid gap-x-12 gap-y-8 sm:grid-cols-2">
          {studioPanels.map((panel, index) => (
            <motion.div
              key={panel.title}
              {...fadeUp}
              transition={{ duration: 0.45, delay: index * 0.05 }}
              className="border-t border-white/10 pt-5"
            >
              <h3 className="font-display text-lg font-semibold tracking-[-0.015em]">
                {panel.title}
              </h3>
              <p className="mt-2 max-w-md text-sm leading-6 text-muted-foreground">
                {panel.body}
              </p>
            </motion.div>
          ))}
        </div>

        {/* The honest paragraph. Every other player that shows a reverb slider
            on a YouTube track is either lying or has quietly swapped the audio
            source. Saying which one happens is the difference. */}
        <motion.div
          {...fadeUp}
          className="mt-12 rounded-2xl border border-white/[0.08] bg-white/[0.02] px-5 py-5 sm:px-7"
        >
          <h3 className="text-sm font-semibold">What happens to a YouTube track</h3>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
            YouTube plays inside a cross-origin frame, and the browser does not
            let any page read that audio. When you turn on an effect, SYNQ
            resolves a direct audio stream for the track and plays it through
            its own deck, which is where the processing happens. If no stream
            resolves, playback stays on the embed and the panel says the
            controls have nothing to act on rather than showing a slider that
            does nothing.
          </p>
        </motion.div>
      </section>

      <section
        id="features"
        className="relative z-10 mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 sm:py-24"
      >
        <motion.div {...fadeUp} className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16">
          <h2 className="max-w-md font-display text-3xl font-semibold tracking-[-0.03em] sm:text-5xl">
            The rest of the player.
          </h2>
          <p className="max-w-xl text-base leading-7 text-muted-foreground lg:pt-2">
            Search, queue, playlists, lyrics, downloads and the full-screen
            view. None of it interrupts the song that is already playing.
          </p>
        </motion.div>

        <div className="mt-12 grid gap-x-12 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
          {featureList.map((item, index) => (
            <motion.div
              key={item.title}
              {...fadeUp}
              transition={{ duration: 0.45, delay: index * 0.04 }}
              className="border-t border-white/10 pt-5"
            >
              <h3 className="font-display text-base font-semibold tracking-[-0.01em]">
                {item.title}
              </h3>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                {item.body}
              </p>
            </motion.div>
          ))}
        </div>
      </section>

      {/* Keyboard shortcuts are a desktop affordance, so the showcase is
          desktop-only too. Software keys stay as text; the player is a still. */}
      <section
        id="shortcuts"
        className="relative z-10 mx-auto hidden w-full max-w-6xl px-4 py-12 sm:px-6 sm:py-20 lg:block"
      >
        <div className="grid overflow-hidden rounded-[2rem] border border-white/10 bg-[#0b0c11]/80 lg:grid-cols-[1.05fr_0.95fr]">
          <div className="relative p-7 sm:p-12">
            <h2 className="max-w-md font-display text-3xl font-semibold tracking-[-0.03em] sm:text-4xl">
              Keep your hands on the music.
            </h2>
            <p className="mt-3 max-w-md text-sm leading-6 text-muted-foreground">
              The controls you reach for most are one key away, wherever you are
              in the app.
            </p>
            <div className="mt-8 grid max-w-md grid-cols-2 gap-2 sm:grid-cols-3">
              {[
                ["Space", "Play or pause"],
                ["Left / Right", "Seek"],
                ["Up / Down", "Volume"],
                ["N", "Next"],
                ["P", "Previous"],
                ["M", "Mute"],
              ].map(([key, action]) => (
                <div
                  key={key}
                  className="rounded-xl border border-white/[0.08] bg-white/[0.035] p-3"
                >
                  <kbd className="rounded-md border border-white/15 bg-white/[0.08] px-2 py-1 font-mono text-[10px] text-foreground">
                    {key}
                  </kbd>
                  <p className="mt-2 text-[10px] text-muted-foreground">{action}</p>
                </div>
              ))}
            </div>
          </div>
          <div className="relative flex min-h-[300px] items-center justify-center overflow-hidden border-t border-white/[0.08] bg-[radial-gradient(circle_at_50%_45%,rgba(139,232,255,0.1),transparent_45%)] p-8 lg:border-t-0 lg:border-l">
            <PlayerStill />
          </div>
        </div>
      </section>

      <section className="relative z-10 mx-auto w-full max-w-6xl px-4 py-16 sm:px-6">
        <motion.div
          {...fadeUp}
          className="relative overflow-hidden rounded-3xl border border-white/10 px-6 py-14 text-center sm:px-12"
        >
          <h2 className="font-display text-3xl font-semibold tracking-[-0.03em] sm:text-5xl">
            Press play, then change the sound.
          </h2>
          <p className="mx-auto mt-4 max-w-md text-base leading-7 text-muted-foreground">
            The whole player is free to use in the browser. Effects, presets and
            saved chains stay with your account.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link
              to="/home"
              className="flex items-center gap-2 rounded-full bg-brand px-7 py-3 text-sm font-semibold text-brand-foreground transition-[filter] hover:brightness-105"
            >
              <Play className="size-4 fill-current" aria-hidden="true" />
              Start listening
            </Link>
            <a
              href={WINDOWS_INSTALLER_URL}
              className="inline-flex items-center gap-2 rounded-full border border-white/10 px-5 py-3 text-sm font-semibold text-muted-foreground transition-colors hover:border-white/20 hover:text-foreground"
            >
              <Download className="size-4" aria-hidden="true" />
              Download for Windows
            </a>
          </div>
        </motion.div>
      </section>

      <section
        id="downloads"
        className="relative z-10 mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 sm:py-24"
      >
        <motion.div {...fadeUp} className="mx-auto max-w-2xl text-center">
          <h2 className="font-display text-3xl font-semibold tracking-[-0.03em] sm:text-5xl">
            Install SYNQ your way.
          </h2>
          <p className="mt-4 text-base leading-7 text-muted-foreground">
            The web app installs like a native app. Prefer a real installer?
            Windows and Android are built from the same source.
          </p>
        </motion.div>
        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <a
            href={WINDOWS_INSTALLER_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="group flex flex-col gap-4 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-6 transition-ui hover:-translate-y-1 hover:border-brand/30 hover:bg-white/[0.05]"
          >
            <span className="flex size-12 items-center justify-center rounded-xl bg-brand/12 text-brand ring-1 ring-brand/20">
              <Download className="size-6" aria-hidden="true" />
            </span>
            <div>
              <h3 className="font-display text-lg font-semibold">Windows</h3>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                NSIS installer, x64. About 110 MB. Unsigned, so SmartScreen may
                warn on first run.
              </p>
            </div>
            <span className="mt-auto flex items-center gap-1 text-sm font-semibold text-brand">
              Download .exe{" "}
              <ArrowRight className="size-4 transition-transform [@media(hover:hover)]:group-hover:translate-x-1" />
            </span>
          </a>
          <a
            href={publicAsset("installers/synq-android-1.0.3.apk")}
            target="_blank"
            rel="noopener noreferrer"
            className="group flex flex-col gap-4 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-6 transition-ui hover:-translate-y-1 hover:border-brand/30 hover:bg-white/[0.05]"
          >
            <span className="flex size-12 items-center justify-center rounded-xl bg-brand/12 text-brand ring-1 ring-brand/20">
              <Download className="size-6" aria-hidden="true" />
            </span>
            <div>
              <h3 className="font-display text-lg font-semibold">Android</h3>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                APK, about 5.5 MB. Signed release build; sideload it by allowing
                installs from your browser.
              </p>
            </div>
            <span className="mt-auto flex items-center gap-1 text-sm font-semibold text-brand">
              Download .apk{" "}
              <ArrowRight className="size-4 transition-transform [@media(hover:hover)]:group-hover:translate-x-1" />
            </span>
          </a>
          <div className="group flex flex-col gap-4 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-6">
            <span className="flex size-12 items-center justify-center rounded-xl bg-brand/12 text-brand ring-1 ring-brand/20">
              <Download className="size-6" aria-hidden="true" />
            </span>
            <div>
              <h3 className="font-display text-lg font-semibold">Web (PWA)</h3>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                Install straight from the browser. Works on desktop and mobile,
                and updates itself.
              </p>
            </div>
            <div className="mt-auto">
              <InstallAppButton variant="link" />
            </div>
          </div>
        </div>
        <p className="mt-8 text-center text-xs text-muted-foreground">
          All builds come from the same source on GitHub. See the{" "}
          <a
            href="https://github.com/raisulkhan23/synqmusic/releases/latest"
            className="text-brand underline-offset-4 hover:underline"
          >
            latest release
          </a>{" "}
          for checksums and notes.
        </p>
      </section>

      <SiteFooter />
    </div>
  );
}
