/**
 * Custom CSS for the Melo shell.
 *
 * Melo loads `.css` files from a themes folder; a browser tab has no themes
 * folder, so the same capability is a textarea whose contents live in one
 * `<style>` element. That element is created and removed by this module only —
 * nothing is evaluated, no HTML is parsed, and a literal `</style` in the
 * input is neutralised so the sheet cannot be closed from inside.
 *
 * Everything is best-effort: storage can be unavailable (private mode) and the
 * worst outcome is "the CSS was not remembered", never a crash.
 */

const KEY = "melo.customCss";
export const MAX_CUSTOM_CSS = 20000;
const STYLE_ID = "melo-custom-css";

/** Safe to inject: a `</style` sequence would end the sheet early. */
export function normalizeCustomCss(raw: string): string {
  return (raw ?? "")
    .replace(/<\/style/gi, "<\\/style")
    .slice(0, MAX_CUSTOM_CSS);
}

export function readCustomCss(): string {
  try {
    return normalizeCustomCss(localStorage.getItem(KEY) ?? "");
  } catch {
    return "";
  }
}

export function writeCustomCss(css: string): void {
  try {
    const value = normalizeCustomCss(css);
    if (value.trim()) localStorage.setItem(KEY, value);
    else localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable */
  }
}

/** Put `css` into the shell's stylesheet slot (empty string removes it). */
export function applyCustomCss(css: string): void {
  if (typeof document === "undefined") return;
  const value = normalizeCustomCss(css);
  let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!value.trim()) {
    style?.remove();
    return;
  }
  if (!style) {
    style = document.createElement("style");
    style.id = STYLE_ID;
    document.head.appendChild(style);
  }
  if (style.textContent !== value) style.textContent = value;
}

/** The id is part of the contract with the reset shortcut. */
export function customCssStyleId(): string {
  return STYLE_ID;
}
