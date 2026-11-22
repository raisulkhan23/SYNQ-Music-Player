import { useState } from "react";
import { Keyboard } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Every entry here must correspond to a real handler. The list is kept in sync
 * with `AppShell`'s global `keydown` listener, the sidebar's `Ctrl/Cmd+B`
 * handler, the command palette's `Ctrl/Cmd+K`, and the audio settings panel's
 * `Escape`. If a binding is removed from code, remove it here too — a cheat
 * sheet that lies is worse than none.
 */
const SHORTCUTS: { keys: string[]; label: string }[] = [
  { keys: ["Space"], label: "Play / pause" },
  { keys: ["←"], label: "Seek back 5 seconds" },
  { keys: ["→"], label: "Seek forward 5 seconds" },
  { keys: ["↑"], label: "Volume up (Shift for a bigger step)" },
  { keys: ["↓"], label: "Volume down (Shift for a bigger step)" },
  { keys: ["M"], label: "Mute / unmute" },
  { keys: ["N"], label: "Next track" },
  { keys: ["P"], label: "Previous track" },
  { keys: ["S"], label: "Cycle shuffle" },
  { keys: ["R"], label: "Cycle repeat" },
  { keys: ["Q"], label: "Toggle queue" },
  { keys: ["F"], label: "Toggle fullscreen" },
  { keys: ["L"], label: "Like the current track" },
  { keys: ["/"], label: "Go to search" },
  { keys: ["Ctrl", "B"], label: "Toggle sidebar (Cmd on macOS)" },
  { keys: ["Ctrl", "K"], label: "Open command palette (Cmd on macOS)" },
  { keys: ["Esc"], label: "Close an open panel or dialog" },
];

interface ShortcutsDialogProps {
  /** Render your own trigger; otherwise a default keyboard button is shown. */
  trigger?: React.ReactNode;
  /** Controlled mode. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
}

export function ShortcutsDialog({
  trigger,
  open,
  onOpenChange,
  className,
}: ShortcutsDialogProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = open !== undefined;
  const actualOpen = isControlled ? open : internalOpen;
  const setOpen = isControlled ? (onOpenChange ?? (() => {})) : setInternalOpen;

  return (
    <Dialog open={actualOpen} onOpenChange={setOpen}>
      {trigger !== null && (
        <DialogTrigger asChild>
          {trigger ?? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={cn("size-8", className)}
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts"
            >
              <Keyboard className="size-4" />
            </Button>
          )}
        </DialogTrigger>
      )}
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>
            Available when not typing in an input. Shortcuts are disabled for
            guests on some actions.
          </DialogDescription>
        </DialogHeader>
        <ul className="grid gap-1.5">
          {SHORTCUTS.map((s) => (
            <li
              key={s.label}
              className="flex items-center justify-between gap-3 rounded-md px-2 py-1.5 text-sm"
            >
              <span className="text-muted-foreground">{s.label}</span>
              <span className="flex items-center gap-1">
                {s.keys.map((k, i) => (
                  <kbd
                    key={i}
                    className="rounded border border-white/15 bg-white/[0.06] px-1.5 py-0.5 font-mono text-xs"
                  >
                    {k}
                  </kbd>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
