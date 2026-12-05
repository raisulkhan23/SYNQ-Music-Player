/**
 * Every keyboard binding the app actually implements.
 *
 * Kept in its own module so both the SYNQ dialog and the Melo redesign render
 * the same list. A cheat sheet that lies is worse than none, so an entry may
 * only be added here when a handler exists.
 */
export const SHORTCUTS: { keys: string[]; label: string }[] = [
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
