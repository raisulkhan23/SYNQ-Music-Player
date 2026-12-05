import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import {
  PanelRight,
  Search,
  X,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Menu,
} from "lucide-react";
import { useAction } from "convex/react";
import { api } from "@/convex/_generated/api";
import { cn } from "@/lib/utils";
import { useShellStore, type SearchSource } from "@/lib/shell";
import { buildSuggestions } from "@/lib/searchRelevance";

/**
 * The reference layout's global search row: one search input plus the
 * music-source selector, spanning the top of the three-column workspace.
 *
 * ── One search, one query ─────────────────────────────────────────────────
 *
 * This input IS the search. The Search page no longer renders a second one:
 * both read `searchQuery` from the shell store, so typing here updates the
 * page live, submitting navigates to the results, and there is never a second
 * empty box competing with this one.
 *
 * The sources are REAL, not decorative: "YouTube Music" navigates to SYNQ's
 * music-only search (the InnerTube-backed pipeline the app has always used),
 * and "SoundCloud" flips the search page onto SYNQ's SoundCloud index. The
 * active source lives in the shell store (persisted), so the selector, the
 * search page and the results all agree without prop-drilling.
 *
 * There is deliberately no third "YouTube" pill: SYNQ's search is music-only
 * by design (video and creator results never enter discovery), so a second
 * button returning identical results would be decoration pretending to be a
 * feature. The desktop window keeps its NATIVE title bar, so this row is the
 * in-app equivalent of the reference's compact top area: search + source.
 */
const SOURCES: Array<{ id: SearchSource; label: string }> = [
  { id: "youtube", label: "YouTube" },
  { id: "soundcloud", label: "SoundCloud" },
];

const HISTORY_KEY = "ss.searchHistory";

function readHistory(): string[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === "string")
      : [];
  } catch {
    return [];
  }
}

export function TopBar() {
  // Below lg the source pills share the search row, so the field can be only
  // ~100px wide. The placeholder follows the field's real width instead of a
  // viewport breakpoint, so it cannot be left long after a layout change.
  const [compactSearch, setCompactSearch] = useState(
    () => typeof window !== "undefined" && window.innerWidth < 480,
  );
  const navigate = useNavigate();
  const location = useLocation();
  const searchSource = useShellStore((s) => s.searchSource);
  const setSearchSource = useShellStore((s) => s.setSearchSource);
  const query = useShellStore((s) => s.searchQuery);
  const setQuery = useShellStore((s) => s.setSearchQuery);
  const pageSuggestions = useShellStore((s) => s.searchSuggestions);
  const rightPanelOpen = useShellStore((s) => s.rightPanelOpen);
  const setRightPanelOpen = useShellStore((s) => s.setRightPanelOpen);
  const sidebarCollapsed = useShellStore((s) => s.sidebarCollapsed);
  const setSidebarCollapsed = useShellStore((s) => s.setSidebarCollapsed);
  const setMobileNavOpen = useShellStore((s) => s.setMobileNavOpen);
  const mobileNavOpen = useShellStore((s) => s.mobileNavOpen);

  const inputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [history, setHistory] = useState<string[]>(readHistory);
  const [remote, setRemote] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const searchYt = useAction(api.youtube.searchYoutube);

  // The Search page is mounted while this route is active: it publishes the
  // suggestions it already computed from its own results, so the bar never
  // fires a second search for the same query.
  const onSearchRoute = location.pathname.startsWith("/search");

  // Off the search route there are no in-memory results to draw from, so the
  // bar asks for a short list itself — debounced, one request per pause in
  // typing, and every in-flight answer is discarded if the query moved on.
  useEffect(() => {
    if (onSearchRoute) return;
    const term = query.trim();
    // Nothing worth asking for. Stale rows are dropped at render instead of
    // being cleared here, so this effect never writes state synchronously.
    if (term.length < 2) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      setPending(true);
      searchYt({ query: term })
        .then((result) => {
          if (cancelled) return;
          const candidates: string[] = [];
          for (const item of result.items ?? []) {
            candidates.push(item.title);
            if (item.artist) candidates.push(item.artist);
          }
          setRemote(buildSuggestions(term, candidates, 6));
        })
        .catch(() => {
          if (!cancelled) setRemote([]);
        })
        .finally(() => {
          if (!cancelled) setPending(false);
        });
    }, 320);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, onSearchRoute, searchYt]);

  const suggestions = useMemo(() => {
    const term = query.trim();
    if (term.length < 2) return [] as string[];
    // On the search route the page already built this list from its own
    // results AND its history, so it is used as-is; rebuilding it here would
    // only rank the same candidates twice. Off the route there are no results
    // in memory, which is what the local request above is for.
    if (onSearchRoute) return pageSuggestions;
    return buildSuggestions(term, [...remote, ...history], 6);
  }, [query, onSearchRoute, pageSuggestions, remote, history]);

  // Click-outside closes the dropdown. Pointer events on the list itself are
  // inside the form, so this only fires for genuinely unrelated clicks.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (formRef.current?.contains(event.target as Node)) return;
      setOpen(false);
      setActive(-1);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  // The field's own width decides the placeholder: at narrow widths the source
  // pills sit beside it and the long prompt would be clipped. A ResizeObserver
  // follows the layout, so no separate viewport event can leave it stale.
  useEffect(() => {
    const el = formRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      setCompactSearch(entry.contentRect.width < 260);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Ctrl/⌘+K focuses search — the shortcut Spotify and the reference app use.
  // It is ignored while the user is typing in some other field, so it can never
  // steal a keystroke from a rename box or the lyrics editor.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key?.toLowerCase() !== "k") return;
      if (!event.metaKey && !event.ctrlKey) return;
      if (event.shiftKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        target !== inputRef.current &&
        (target.isContentEditable ||
          ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
      ) {
        return;
      }
      event.preventDefault();
      inputRef.current?.focus();
      inputRef.current?.select();
      setOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /** The URL is the record of a committed search, and the only thing Back reads. */
  const goToSearch = (term: string) => {
    const next = term.trim();
    const current = new URLSearchParams(location.search).get("q") ?? "";
    // Re-navigating to the query already in the URL would push a SECOND history
    // entry for one search, so Back would then appear to do nothing.
    if (onSearchRoute && current === next) return;
    navigate(next ? `/search?q=${encodeURIComponent(next)}` : "/search");
  };

  const submit = (term?: string) => {
    const next = (term ?? query).trim();
    if (term !== undefined) setQuery(next);
    setOpen(false);
    setActive(-1);
    goToSearch(next);
    // Keep the caret in the one search field: after submitting, the user is
    // still "in search" and typing should refine the same query.
    inputRef.current?.focus();
  };

  const pickSuggestion = (term: string) => submit(term);

  const clear = () => {
    setQuery("");
    setRemote([]);
    setPending(false);
    setActive(-1);
    setOpen(false);
    if (onSearchRoute) navigate("/search", { replace: true });
    inputRef.current?.focus();
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      if (open) {
        event.preventDefault();
        setOpen(false);
        setActive(-1);
      }
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!suggestions.length) return;
      event.preventDefault();
      setOpen(true);
      setActive((current) => {
        const size = suggestions.length;
        if (event.key === "ArrowDown") return (current + 1) % size;
        return current <= 0 ? size - 1 : current - 1;
      });
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (open && active >= 0 && suggestions[active]) {
        pickSuggestion(suggestions[active]);
        return;
      }
      submit();
    }
  };

  const showList = open && suggestions.length > 0;

  return (
    /*
      A THREE-COLUMN GRID, not `justify-between`: equal `1fr` outer columns pin
      the middle column at the row's true centre no matter what either side
      contains. The centre is deliberately narrow (26rem) — a search field that
      spans half the window is the thing that squeezed the source pills into a
      single cycling button. Both pills now always fit, side by side.
    */
    <div className="grid shrink-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)_minmax(0,1fr)] lg:gap-3 lg:px-6 lg:py-2">
      {/* Below lg the sidebar is a drawer, so this is its handle. Same nav, same
          labels, same account block: the drawer IS the desktop rail. */}
      <button
        type="button"
        aria-label="Open navigation"
        aria-controls="synq-navigation"
        aria-expanded={mobileNavOpen}
        title="Open navigation"
        onClick={() => setMobileNavOpen(true)}
        // The 32px square is the visual; the pseudo-element widens the touch
        // target to 44px without adding height to the bar. It stays inside
        // the 8px gaps, so it never covers the search field beside it.
        className="relative flex size-8 shrink-0 items-center justify-center justify-self-start rounded-lg border border-white/[0.08] text-muted-foreground transition-colors after:absolute after:-inset-1.5 after:rounded-lg after:content-[''] hover:border-white/25 hover:text-foreground lg:hidden"
      >
        <Menu className="size-4" />
      </button>

      {/* Sidebar collapse/expand toggle — desktop only, where the rail docks */}
      <button
        type="button"
        aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
        title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
        onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
        className="hidden size-8 shrink-0 items-center justify-center justify-self-start rounded-lg border border-white/[0.08] text-muted-foreground transition-colors hover:border-white/25 hover:text-foreground lg:flex"
      >
        {sidebarCollapsed ? (
          <ChevronRight className="size-4" />
        ) : (
          <ChevronLeft className="size-4" />
        )}
      </button>

      {/* The one search field in the app. */}
      <form
        ref={formRef}
        role="search"
        className="relative w-full"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
                  <Search
          className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground sm:left-3"
          aria-hidden="true"
        />
        {/* The pill stays `h-8` so the top bar keeps its height; the label's
            own 6px of padding above and below is a 44px touch target that
            focuses the field, and its negative margin keeps the layout at 32px. */}
        <label className="-my-1.5 block py-1.5">
          <input
            ref={inputRef}
            type="search"
            value={query}
            role="combobox"
            aria-expanded={showList}
            aria-controls="synq-global-search-suggestions"
            aria-autocomplete="list"
            aria-label="Search songs, artists, or albums"
            placeholder={compactSearch ? "Search" : "What do you want to play?"}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(-1);
              setOpen(true);
            }}
            onFocus={() => {
              // A search made on the page a moment ago should be offered here
              // next time, so history is re-read whenever the field is focused.
              setHistory(readHistory());
              setOpen(true);
            }}
            onKeyDown={onKeyDown}
            className="shell-search h-8 w-full rounded-full pr-7 pl-6 text-[13px] text-foreground outline-none placeholder:text-muted-foreground sm:pr-16 sm:pl-8 [&::-webkit-search-cancel-button]:hidden"
          />
        </label>
        <div className="absolute top-1/2 right-2.5 flex -translate-y-1/2 items-center gap-1">
          {pending && query.trim().length >= 2 ? (
            <Loader2
              className="size-3.5 animate-spin text-muted-foreground"
              aria-label="Looking for suggestions"
            />
          ) : null}
          {query ? (
            <button
              type="button"
              aria-label="Clear search"
              title="Clear search"
              className="tap-target text-muted-foreground transition-colors hover:text-foreground"
              onClick={clear}
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </div>

        {showList ? (
          <ul
            id="synq-global-search-suggestions"
            role="listbox"
            aria-label="Search suggestions"
            className="glass-frosted absolute top-full right-0 left-0 z-50 mt-1.5 isolate max-h-[min(60vh,22rem)] overflow-y-auto rounded-xl py-1"
          >
            {suggestions.map((suggestion, index) => (
              <li
                key={suggestion}
                role="option"
                aria-selected={index === active}
              >
                <button
                  type="button"
                  // `onMouseDown` is prevented so the input does not blur and
                  // close the list before the click lands.
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => pickSuggestion(suggestion)}
                  onMouseEnter={() => setActive(index)}
                  className={cn(
                    "flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] transition-colors",
                    index === active
                      ? "bg-white/[0.09] text-foreground"
                      : "text-muted-foreground hover:bg-white/[0.05]",
                  )}
                >
                  <Search className="size-3 shrink-0 opacity-60" />
                  <span className="truncate">{suggestion}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </form>

      {/* Right controls group: lyrics panel toggle + source selector */}
      <div className="flex shrink-0 items-center justify-self-end gap-2">
        {/* Lyrics panel toggle — on the RIGHT side, near the right panel it controls */}
        <button
          type="button"
          aria-label={rightPanelOpen ? "Hide lyrics panel" : "Show lyrics panel"}
          title={rightPanelOpen ? "Hide lyrics panel" : "Show lyrics panel"}
          onClick={() => setRightPanelOpen(!rightPanelOpen)}
          className="hidden size-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] text-muted-foreground transition-colors hover:border-white/25 hover:text-foreground lg:flex"
        >
          {rightPanelOpen ? (
            <X className="size-4" />
          ) : (
            <PanelRight className="size-4" />
          )}
        </button>

        {/* Source selector — two pills, always side by side. The active one
            writes the shell store; the search page reads the same value. */}
        <div
          className="glass-subtle flex shrink-0 items-center gap-1 rounded-full p-0.5"
          role="group"
          aria-label="Music source"
        >
          {SOURCES.map((source) => {
            const isActive = searchSource === source.id;
            return (
              <button
                key={source.id}
                type="button"
                aria-pressed={isActive}
                title={`Search ${source.label}`}
                onClick={() => {
                  setSearchSource(source.id);
                  // Switching sources keeps the current query so the change is
                  // never silent: the same search re-runs against the other
                  // index instead of dumping the user on an empty page.
                  goToSearch(query);
                }}
                className={cn(
                  "tap-target rounded-full px-1.5 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors sm:px-2.5",
                  isActive
                    ? "bg-[color-mix(in_oklab,var(--primary)_16%,transparent)] text-primary"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {source.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
