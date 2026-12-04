import { cn } from "@/lib/utils";
import {
  shuffleLabelFor,
  shuffleStateOf,
  shuffleToastFor,
} from "@/lib/shuffleState";
import { usePlayerStore } from "@/store/player";
import { toast } from "sonner";
import {
  Loader2,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Zap,
} from "lucide-react";
import type { ReactNode } from "react";

function IconButton({
  active,
  disabled,
  onClick,
  label,
  children,
}: {
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  label: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      data-on={active ? "true" : undefined}
      onClick={onClick}
      className="mpb-btn relative touch-manipulation"
    >
      {children}
    </button>
  );
}

/**
 * melo's transport.
 *
 * Sizes come from the reference: 38px round icon buttons with a 10px gap and a
 * 48px accent play button between them that widens into a 70px pill while the
 * song plays (`.mpb-play[data-playing]`). The play glyph is melo's morphing
 * triangle/pause pair, driven by `.play-pause-morph` in index.css.
 */
export function TransportControls({
  className,
  compact = false,
}: {
  className?: string;
  /** Phone row: play/next only — prev, shuffle & repeat live in the player. */ compact?: boolean;
}) {
  const current = usePlayerStore((s) => s.current);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const isBuffering = usePlayerStore((s) => s.isBuffering);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const repeat = usePlayerStore((s) => s.repeat);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const next = usePlayerStore((s) => s.next);
  const prev = usePlayerStore((s) => s.prev);
  const cycleShuffle = usePlayerStore((s) => s.cycleShuffle);
  const smartShuffle = usePlayerStore((s) => s.smartShuffle);
  const cycleRepeat = usePlayerStore((s) => s.cycleRepeat);

  // The button's whole presentation comes from one place, so the toast, the
  // label and the badge can never describe different states.
  const shuffleState = shuffleStateOf(shuffle, smartShuffle);

  return (
    <div
      className={cn("melo-controls", compact && "gap-3", className)}
      role="group"
      aria-label="Playback controls"
    >
      {!compact && (
        // Three states, one control, exactly like Spotify's shuffle button:
        // off -> shuffle -> smart shuffle -> off. The next state is what the
        // label and the toast describe, so the button always says what the
        // press will do rather than only what the current mode is.
        <IconButton
          active={shuffleState !== "off"}
          onClick={() => {
            cycleShuffle();
            toast(shuffleToastFor(shuffleState));
          }}
          label={shuffleLabelFor(shuffleState)}
        >
          <Shuffle className="size-[18px] stroke-[1.9]" />
          {/* Smart shuffle has no icon of its own, so the badge is the only way
              to tell the second state from the third. Without it both looked
              identical and there was no way to know which mode was running. */}
          {shuffleState === "smart" && (
            <span className="absolute -top-0.5 -right-0.5 flex size-3 items-center justify-center rounded-full bg-[rgb(var(--tint-fill))] text-black ring-2 ring-[#101012]">
              <Zap className="size-2 fill-current" strokeWidth={2.5} />
              <span className="sr-only">Smart shuffle on</span>
            </span>
          )}
        </IconButton>
      )}
      {!compact && (
        <IconButton disabled={!current} onClick={prev} label="Previous">
          <SkipBack className="size-[19px] fill-current stroke-[1.6]" />
        </IconButton>
      )}
      <button
        type="button"
        aria-label={isPlaying ? "Pause" : "Play"}
        title={isPlaying ? "Pause" : "Play"}
        onClick={togglePlay}
        disabled={!current}
        data-playing={isPlaying ? "true" : undefined}
        className="mpb-play touch-manipulation"
      >
        {isBuffering && current ? (
          <Loader2 className="size-[18px] animate-spin" />
        ) : (
          /* melo's morphing glyph: one SVG whose two paths transition their
             `d` between the play triangle and the pause bars (pure CSS, see
             .play-pause-morph in index.css). The whole 24px viewBox shifts
             0.5px left when playing so the two bars stay optically centred. */
          <svg
            viewBox="0 0 24 24"
            className={cn(
              "play-pause-morph size-[19px]",
              isPlaying && "playing -ml-[1px]",
            )}
            fill="currentColor"
            aria-hidden="true"
          >
            <path className="morph-path-1" d="" />
            <path className="morph-path-2" d="" />
          </svg>
        )}
      </button>
      <IconButton disabled={!current} onClick={next} label="Next">
        <SkipForward className="size-[19px] fill-current stroke-[1.6]" />
      </IconButton>
      {!compact && (
        <IconButton
          active={repeat !== "off"}
          onClick={cycleRepeat}
          label={
            repeat === "one"
              ? "Repeat one"
              : repeat === "all"
                ? "Repeat all"
                : "Repeat off"
          }
        >
          {repeat === "one" ? (
            <Repeat1 className="size-[18px] stroke-[1.9]" />
          ) : (
            <Repeat className="size-[18px] stroke-[1.9]" />
          )}
        </IconButton>
      )}
    </div>
  );
}
