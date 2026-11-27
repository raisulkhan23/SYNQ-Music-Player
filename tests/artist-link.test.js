import { describe, expect, test } from "bun:test";
import { readSource } from "./helpers/tailwind-css.js";
// youtube.ts is dependency-free, so the helper is tested for real.
import { artistSearchQuery } from "../src/lib/youtube.ts";

/**
 * Tapping the artist in the player bar.
 *
 * The button was wired correctly and still did nothing, because the search
 * page only ever read `?q=` inside a useState initialiser — which runs on
 * mount and never again — and then wiped the parameter from the URL in an
 * effect. So the artist link worked the first time and silently did nothing
 * from then on. These tests pin the query handling that made it work, plus
 * the guard that stops a track with no artist linking to an empty search.
 */

const search = readSource("src/pages/Search.tsx");
const playerBar = readSource("src/components/player/PlayerBar.tsx");
const fullscreen = readSource("src/components/player/FullscreenPlayer.tsx");

const flat = (s) => s.replace(/\s+/g, " ");
const tight = (s) => s.replace(/\s+/g, "");

describe("artistSearchQuery", () => {
  test("returns the artist name for a normal track", () => {
    expect(artistSearchQuery("Radiohead", "Creep")).toBe("Radiohead");
  });

  test("strips upload metadata from a dirty artist field", () => {
    expect(artistSearchQuery("Daft Punk - Topic", "Song")).toBe("Daft Punk");
    expect(artistSearchQuery("Daft Punk • Topic", "Song")).toBe("Daft Punk");
  });

  test("keeps the stored name when the cleaner rejects it as a placeholder", () => {
    // "Artist" is on the placeholder blacklist, so cleaning it yields
    // "Unknown artist" — but the stored value is still a real, searchable
    // name, and the fallback must not throw it away.
    expect(artistSearchQuery("Artist - Topic", "Song")).toBe("Artist - Topic");
  });

  test("returns null rather than linking to an empty search", () => {
    // Previously this produced /search?q=Unknown+artist — a dead end that
    // looked like a broken button.
    expect(artistSearchQuery("Unknown artist", "Song")).toBeNull();
    expect(artistSearchQuery("", "Song")).toBeNull();
    expect(artistSearchQuery(undefined, "Song")).toBeNull();
  });

  test("falls back to the stored name when cleaning it fails", () => {
    // Some tracks keep a name the cleaner rejects but that is still searchable.
    expect(artistSearchQuery("Official Artist Name", "Song")).toBe(
      "Official Artist Name",
    );
  });
});

describe("search page query handling", () => {
  test("the query comes from the one canonical shell store", () => {
    // One value, owned by the shell store and read by the global top-bar field
    // as well, so the page and the bar can never disagree about the query.
    expect(tight(search)).toContain(
      "constquery=useShellStore((s)=>s.searchQuery);",
    );
    expect(tight(search)).toContain(
      "constsetSearchQuery=useShellStore((s)=>s.setSearchQuery);",
    );
    expect(search).not.toContain('useState(() => sharedQuery ?? "")');
  });

  test("the page renders no search input of its own", () => {
    // A second field is the duplicate this redesign removed: typing in it
    // produced a second request and a second copy of the text.
    expect(search).not.toContain("role=\"combobox\"");
    expect(search).not.toContain("<form");
  });

  test("the URL is mirrored into the store and back out", () => {
    // URL -> store: a deep link, a reload and Back/forward all restore it.
    expect(tight(search)).toContain("if(sharedQuery!==null)setSearchQuery(sharedQuery);");
    // store -> URL happens on COMMIT only (Enter, a chip, a recent search).
    // Mirroring every keystroke with `replace` rewrote the previous search's
    // history entry, so Back skipped over it.
    expect(tight(search)).toContain(
      "setSearchParams(trimmed?{q:trimmed}:{});",
    );
    // No effect mirrors the store into the URL.
    expect(search).not.toContain("previousQueryRef");
    // The guard that stops a plain /search visit from wiping typed text.
    expect(search).toContain("lastParamRef");
  });

  test("the ?q= is not wiped before it has been read", () => {
    const bad = search.indexOf(
      "if (sharedQuery) setSearchParams({}, { replace: true })",
    );
    expect(bad).toBe(-1);
  });

  test("every way of changing the query goes through the one helper", () => {
    expect(search).toContain("const applyQuery = useCallback(");
    expect(search).toContain("<BrowseView onPick={applyQuery} />");
    expect(search).not.toContain("setQuery(");
  });
});

describe("player artist links", () => {
  test("the bar links the artist to a search", () => {
    expect(playerBar).toContain(
      "artistSearchQuery(current?.artistName, current?.title)",
    );
    expect(tight(playerBar)).toContain(
      "voidnavigate(`/search?q=${encodeURIComponent(artistQuery",
    );
  });

  test("the bar renders plain text when there is no usable artist", () => {
    // A link that always dead-ends is worse than no link.
    expect(playerBar).toContain("{artistQuery ? (");
    expect(tight(playerBar)).toContain("{current.artistName}</span>");
  });

  test("the fullscreen player agrees with the bar", () => {
    expect(fullscreen).toContain(
      "artistSearchQuery(current?.artistName, current?.title)",
    );
    expect(tight(fullscreen)).toContain(
      "voidnavigate(`/search?q=${encodeURIComponent(artistQuery",
    );
  });
});
