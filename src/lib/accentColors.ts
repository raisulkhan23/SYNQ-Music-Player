export interface AccentChoice {
  id: string;
  label: string;
  /** Space-separated RGB triple for `--tint` and Melo's `--m-accent`. */
  rgb: string;
  /** Picker swatch. Defaults to the flat `rgb()` of `rgb`. */
  swatch?: string;
}

/**
 * The accent set shared by the main settings sheet and the Melo shell.
 *
 * These are deliberately low-chroma colours: porcelain, sand, sage, clay and
 * slate instead of neon primaries. The values are light enough to carry dark
 * ink on a filled control, which is how the play button and pills use them.
 */
export const ACCENT_CHOICES: AccentChoice[] = [
  {
    id: "auto",
    label: "Auto",
    rgb: "227 182 98",
    swatch:
      "linear-gradient(135deg,#cdbba3 0 33%,#a6b39a 33% 66%,#8fa0b5 66%)",
  },
  { id: "porcelain", label: "Porcelain", rgb: "236 232 223" },
  { id: "sand", label: "Sand", rgb: "205 187 163" },
  { id: "sage", label: "Sage", rgb: "166 179 154" },
  { id: "eucalyptus", label: "Eucalyptus", rgb: "143 169 161" },
  { id: "denim", label: "Denim", rgb: "143 160 181" },
  { id: "clay", label: "Clay", rgb: "192 140 121" },
  { id: "mauve", label: "Mauve", rgb: "183 163 177" },
  { id: "graphite", label: "Graphite", rgb: "154 154 159" },
];

/** The list is the only place an accent's colour is written down. */
export const ACCENT_TINTS: Record<string, string> = Object.fromEntries(
  ACCENT_CHOICES.map(({ id, rgb }) => [id, rgb]),
);

/**
 * Old stored ids from the lime/violet palette. Keeping the mapping means a
 * listener's saved accent survives the rename instead of silently reverting
 * to Auto on the next load. Values must be ids from ACCENT_CHOICES.
 */
const ACCENT_ALIASES: Record<string, string> = {
  lime: "porcelain",
  violet: "mauve",
  blue: "denim",
  rose: "clay",
  amber: "sand",
  teal: "eucalyptus",
  orange: "clay",
};

/**
 * Resolve a stored accent to an id that is actually in the palette. An alias
 * is followed once, then anything the palette does not know — a retired id
 * whose alias was dropped, or a hand-edited value — becomes Auto, so no stale
 * id can sit in the store or storage forever.
 */
export function normaliseAccentId(id: string): string {
  const mapped = ACCENT_ALIASES[id] ?? id;
  return ACCENT_TINTS[mapped] ? mapped : "auto";
}

/** The tint for any stored id; always defined, so callers need no fallback. */
export function accentTint(id: string): string {
  return ACCENT_TINTS[normaliseAccentId(id)];
}

/** Warm black that light-mode tinted text is mixed toward. */
const LIGHT_INK = [26, 18, 10];

/**
 * The accents are pale by design, which reads as near-invisible text on paper.
 * Mixing most of the way toward warm black keeps a hint of the hue at a weight
 * that holds contrast, while solid fills keep the raw `--tint-fill` and their
 * dark ink.
 */
export function lightThemeTint(tint: string, weight = 0.72): string {
  const channels = tint.trim().split(/\s+/).map(Number);
  if (channels.length !== 3 || channels.some((channel) => !Number.isFinite(channel))) {
    return tint;
  }
  return channels
    .map((channel, index) =>
      Math.round(channel * (1 - weight) + LIGHT_INK[index] * weight),
    )
    .join(" ");
}
