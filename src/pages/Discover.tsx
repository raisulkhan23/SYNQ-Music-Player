import { useEffect, useRef, useState } from "react";
import { useAction, useQuery } from "convex/react";
import { Loader2, Search } from "lucide-react";

import { api } from "@/convex/_generated/api";
import { toPlayableYoutube, type Playable } from "@/lib/playable";
import { cleanArtistName, type YtItem } from "@/lib/youtube";
import { usePlayerStore } from "@/store/player";
import { PageHeader, primaryActionClass } from "@/components/shell/PageHeader";

/**
 * Discover — natural-language search over the listener's OWN library.
 *
 * The rest of the app searches the wider music world through live sources.
 * This is the opposite and deliberately so: it searches the tracks this
 * listener has actually liked, played and saved, ranked by meaning rather than
 * by keyword. "Something quiet for the drive home" returns their own music.
 *
 * It is a separate surface on purpose. The existing recommendation and search
 * paths work from live provider data and are good at what they do; adding
 * vectors to them would make their results worse, not better. So this page
 * owns the vector path end to end and touches nothing else in the app.
 *
 * Everything here is read-only except the index button, and the index is
 * built from data the listener already has. No external service, no keys.
 */

type Result = {
  track_id: string;
  title: string;
  artist: string;
  album: string;
  cover_url: string;
  duration: number;
  youtube_id?: string;
  score: number;
  match_reasons: string[];
};

const EXAMPLES = [
  "something quiet for the drive home",
  "the songs I keep coming back to",
  "late night and a bit sad",
  "loud enough to wake up to",
];

export default function Discover() {
  const [term, setTerm] = useState("");
  const [results, setResults] = useState<Result[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [indexing, setIndexing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const status = useQuery(api.libraryVectors.indexStatus);
  const discover = useAction(api.libraryVectors.discover);
  const syncLibrary = useAction(api.libraryVectors.syncLibrary);
  const searchYt = useAction(api.youtube.searchYoutube);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const resolvingRef = useRef<string | null>(null);
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  // A guard against a slow action landing after the listener has typed
  // something else. Without it the results shown belong to the previous query,
  // which reads as "the search is broken" rather than "it was slow".
  const latestRequest = useRef(0);

  useEffect(() => {
    return () => {
      resolvingRef.current = null;
    };
  }, []);

  async function runSearch(query: string) {
    const text = query.trim();
    if (!text) return;
    const requestId = latestRequest.current + 1;
    latestRequest.current = requestId;
    setBusy(true);
    setNotice(null);
    try {
      const response = await discover({ query: text, limit: 25 });
      if (latestRequest.current !== requestId) return;
      setResults(response.results as Result[]);
      if (response.needs_sync) {
        setNotice("Index your library first to search it.");
      } else if (response.results.length === 0) {
        setNotice("Nothing in your library matched that.");
      }
    } catch {
      if (latestRequest.current !== requestId) return;
      setNotice("Search failed. Try again in a moment.");
    } finally {
      if (latestRequest.current === requestId) setBusy(false);
    }
  }

  async function indexLibrary() {
    setIndexing(true);
    setNotice(null);
    try {
      let cursor: number | null = 0;
      let indexed = 0;
      let considered = 0;
      let failed = 0;
      // Walk the cursor rather than indexing once, so a large library is
      // indexed progressively instead of timing out as a single request.
      do {
        const report = await syncLibrary({ cursor: cursor ?? undefined });
        indexed += report.indexed;
        considered = report.considered;
        failed += report.failed + report.rejected;
        cursor = report.cursor;
      } while (cursor !== null && cursor !== undefined);

      // "Zero indexed" has three different causes and they need three
      // different answers: nothing to index, everything already stored, or
      // writes that failed. Reporting all three as "already up to date" is how
      // a broken write path stayed invisible.
      setNotice(
        indexed > 0
          ? failed > 0
            ? `Indexed ${indexed} of ${considered} tracks. ${failed} could not be stored.`
            : `Indexed ${indexed} of ${considered} tracks from your library.`
          : failed > 0
            ? `Could not store ${failed} tracks. Nothing was indexed.`
            : considered === 0
              ? "Nothing to index yet. Like or play a song first."
              : "Your library is already indexed and up to date.",
      );
    } catch {
      setNotice("Could not index your library. Try again in a moment.");
    } finally {
      setIndexing(false);
    }
  }

  async function play(result: Result) {
    const item: YtItem = {
      id: result.track_id,
      title: result.title,
      artist: cleanArtistName(result.artist, result.title),
      thumbnail: result.cover_url,
      duration: result.duration,
    };

    if (result.youtube_id) {
      const playable: Playable = {
        ...toPlayableYoutube(item, `https://youtu.be/${result.youtube_id}`),
        youtubeId: result.youtube_id,
      };
      playTrack(playable, [playable]);
      return;
    }

    // No known stream, so resolve one the same way the rest of the app does.
    // One in-flight lookup at a time: two buttons resolving at once would race
    // and play whichever answer arrived last.
    if (resolvingRef.current) return;
    resolvingRef.current = result.track_id;
    setResolvingId(result.track_id);
    try {
      const response = await searchYt({
        query: `${result.title} ${cleanArtistName(result.artist, result.title)}`,
      });
      const found = response?.items?.[0];
      if (found) {
        const playable = toPlayableYoutube(
          found,
          `https://youtu.be/${found.id}`,
          [item],
        );
        playTrack(playable, [playable]);
      } else {
        setNotice(`No playable version of "${result.title}" was found.`);
      }
    } catch {
      setNotice(`Could not play "${result.title}".`);
    } finally {
      resolvingRef.current = null;
      setResolvingId(null);
    }
  }

  const indexed = status?.indexed ?? 0;

  return (
    <div className="mx-auto w-full max-w-3xl px-1 py-6">
      <PageHeader
        className="mb-6"
        title="Search your library by meaning"
        description="Describe what you want to hear. Results come only from tracks you liked, played or saved."
      />

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void runSearch(term);
        }}
        className="flex items-center gap-2"
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={term}
            onChange={(event) => setTerm(event.target.value)}
            placeholder="sad songs for a rainy night"
            aria-label="Describe the music you want"
            className="h-11 w-full rounded-full border border-white/10 bg-white/[0.03] pr-4 pl-9 text-sm outline-none placeholder:text-muted-foreground focus:border-[rgb(var(--area)_/_0.5)]"
          />
        </div>
        <button
          type="submit"
          disabled={busy || term.trim().length === 0}
          className={`h-11 ${primaryActionClass}`}
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : null}
          Search
        </button>
      </form>

      {indexed === 0 ? (
        <section className="mt-6 rounded-2xl border border-white/[0.07] bg-white/[0.02] px-6 py-10 text-center">
          <p className="font-display font-semibold">
            Your library isn't indexed yet
          </p>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
            Indexing reads the tracks you've liked, played and saved so you can
            search them by meaning.
          </p>
          <button
            type="button"
            onClick={() => void indexLibrary()}
            disabled={indexing}
            className={`mt-4 h-10 ${primaryActionClass}`}
          >
            {indexing ? <Loader2 className="size-4 animate-spin" /> : null}
            {indexing ? "Indexing…" : "Index my library"}
          </button>
        </section>
      ) : null}

      {indexed > 0 && results === null ? (
        <section className="mt-6">
          <p className="mb-3 text-sm font-medium text-muted-foreground">
            Try one of these
          </p>
          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map((example) => (
              <button
                key={example}
                type="button"
                onClick={() => {
                  setTerm(example);
                  void runSearch(example);
                }}
                className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-white/[0.08] hover:text-foreground"
              >
                {example}
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {notice ? (
        <p className="mt-6 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm text-muted-foreground">
          {notice}
        </p>
      ) : null}

      {results !== null && results.length > 0 ? (
        <section className="mt-6">
          <p className="mb-3 text-xs font-semibold text-muted-foreground">
            {results.length} {results.length === 1 ? "track" : "tracks"}
          </p>
          <ul className="flex flex-col gap-1">
            {results.map((result) => (
              <li key={result.track_id}>
                <div className="flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-white/[0.05]">
                  <img
                    src={result.cover_url}
                    alt=""
                    loading="lazy"
                    className="size-11 shrink-0 rounded-lg object-cover ring-1 ring-white/10"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {result.title}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {result.artist}
                      {result.album ? ` · ${result.album}` : ""}
                    </p>
                    {result.match_reasons.length > 0 ? (
                      <p className="mt-0.5 truncate text-[11px] text-muted-foreground/70">
                        {result.match_reasons.slice(0, 2).join(" · ")}
                      </p>
                    ) : null}
                  </div>
                  <span className="shrink-0 text-[11px] tabular-nums text-[rgb(var(--area))]">
                    {Math.round(result.score * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => void play(result)}
                    disabled={resolvingId === result.track_id}
                    aria-label={`Play ${result.title}`}
                    className="flex size-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-muted-foreground transition-colors hover:bg-white/[0.1] hover:text-foreground disabled:opacity-40"
                  >
                    {resolvingId === result.track_id ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <svg viewBox="0 0 24 24" className="size-4 fill-current">
                        <path d="M8 5v14l11-7z" />
                      </svg>
                    )}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
