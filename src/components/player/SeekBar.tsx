import { useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { formatTime } from "@/lib/format";
import { usePlayerStore } from "@/store/player";

/**
 * melo's scrubber.
 *
 * A 4px rail that thickens to 6px on hover, the played span in the accent with
 * a 12px white thumb sitting on the playhead (the reference shows the thumb at
 * rest, unlike its volume slider), and the buffered span a step lighter than
 * the empty track. All the pointer work below is unchanged: the bar is only a
 * different drawing of the same control.
 */
export function SeekBar({ className }: { className?: string }) {
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  const bufferedEnd = usePlayerStore((s) => s.bufferedEnd);
  const seek = usePlayerStore((s) => s.seek);

  const trackRef = useRef<HTMLDivElement>(null);
  const [hoverPos, setHoverPos] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);

  // A NaN in either numerator would render as an invalid `NaN%` width and put
  // the progress fill and the thumb in the wrong place.
  const ratio =
    duration > 0 && Number.isFinite(currentTime) ? currentTime / duration : 0;
  const bufferedRatio =
    duration > 0 && Number.isFinite(bufferedEnd)
      ? Math.min(1, bufferedEnd / duration)
      : 0;

  const posFromEvent = (clientX: number): number => {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    // A zero-width track — not laid out yet, or hidden behind a panel that is
    // still animating in — divides by zero, and `Math.max(0, NaN)` is still
    // NaN. That NaN used to travel all the way into the media element and
    // throw, breaking the whole pointer handler.
    if (!(rect.width > 0)) return 0;
    return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  };

  const seekTo = (p: number) => seek(p * (duration || 0));

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = posFromEvent(e.clientX);
    setDragging(true);
    setHoverPos(p);
    seekTo(p);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = posFromEvent(e.clientX);
    setHoverPos(p);
    if (dragging) seekTo(p);
  };

  const handlePointerUp = () => setDragging(false);

  return (
    <div
      className={cn(
        "melo-seek group relative flex h-4 touch-none items-center select-none",
        className,
      )}
      data-dragging={dragging ? "true" : undefined}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => setDragging(false)}
      onPointerLeave={() => {
        if (!dragging) setHoverPos(null);
      }}
    >
      <div ref={trackRef} className="melo-seek-rail w-full">
        <div
          className="melo-seek-buffer"
          style={{ width: `${bufferedRatio * 100}%` }}
        />
        <div
          className="melo-seek-played"
          style={{ width: `${ratio * 100}%` }}
        />
        <div
          className="melo-seek-thumb"
          style={{ left: `${ratio * 100}%` }}
        />
      </div>
      {hoverPos !== null && duration > 0 && (
        <div
          className="melo-seek-tip pointer-events-none absolute -top-7 z-10 -translate-x-1/2 rounded-md bg-white px-1.5 py-0.5 text-[10px] font-semibold tracking-tight text-black shadow-lg"
          style={{ left: `${hoverPos * 100}%` }}
        >
          {formatTime(hoverPos * duration)}
        </div>
      )}
    </div>
  );
}
