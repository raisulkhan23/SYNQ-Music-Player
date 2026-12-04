import { useState } from "react";
import { Pencil } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  MAX_TRACK_TITLE_LENGTH,
  useTrackTitles,
} from "@/lib/trackTitles";

/**
 * Rename a track in the library.
 *
 * SYNQ's catalogue is read-only, so this writes a device-local display name
 * (see `@/lib/trackTitles`) and every surface reads it back from the same
 * store. The Save button cannot be pressed with an empty field, and the store
 * refuses one as well: a rejected rename leaves the previous title in place.
 */
export function RenameTrackDialog({
  open,
  onOpenChange,
  trackId,
  initialTitle,
  onRenamed,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trackId: string;
  initialTitle: string;
  onRenamed?: (title: string) => void;
}) {
  const renameTrack = useTrackTitles((s) => s.renameTrack);
  // `null` means "no edit yet" — the field shows the title that is actually
  // showing now, so reopening for another track never starts on a stale draft.
  // Derived state instead of an effect, so no cascading render on open.
  const [draft, setDraft] = useState<string | null>(null);
  const name = draft ?? initialTitle;
  const trimmed = name.trim();

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setDraft(null);
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-display">
            <span className="flex size-8 items-center justify-center rounded-lg bg-[rgb(var(--tint-fill))] text-black">
              <Pencil className="size-4" />
            </span>
            Rename track
          </DialogTitle>
          <DialogDescription>
            Choose how this track appears in your library, the player and the
            queue. The catalogue entry itself is unchanged.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!trimmed) return;
            if (renameTrack(trackId, trimmed)) {
              onRenamed?.(trimmed);
              onOpenChange(false);
            }
          }}
        >
          <Input
            autoFocus
            value={name}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Track title"
            maxLength={MAX_TRACK_TITLE_LENGTH}
            aria-label="Track title"
            aria-invalid={!trimmed}
            className="mb-2"
          />
          <p
            className="mb-3 text-xs text-muted-foreground"
            aria-live="polite"
          >
            {trimmed
              ? "Saved on this device."
              : "A title cannot be empty. Cancel to keep the current one."}
          </p>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!trimmed}
              className="bg-[rgb(var(--tint-fill))] text-black hover:bg-[rgb(var(--tint-fill))]"
            >
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
