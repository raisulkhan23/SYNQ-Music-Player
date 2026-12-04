import { create } from "zustand";

/**
 * The desktop shell's layout state — the pieces the three-column workspace
 * needs that are NOT playback state:
 *
 *  - `searchSource` — which provider the global search bar queries. Persisted
 *    (`ss.searchSource`) so the selector survives reloads. "youtube" is
 *    SYNQ's music-only YouTube search; "soundcloud" queries SYNQ's own
 *    SoundCloud index. There is deliberately no separate "YouTube" vs
 *    "YouTube Music" pair: SYNQ's search is music-only by design, so a
 *    second button returning the same results would be a lie.
 *  - `rightPanelOpen` — the lyrics / now-playing column (desktop). Persisted.
 *  - `queueOpen` — the queue sheet.
 *  - `sidebarCollapsed` — whether the left sidebar is in collapsed (icon-only)
 *    or expanded (labeled) mode. Persisted (`ss.sidebarCollapsed`).
 *
 * A tiny dedicated store rather than player-store fields: the shell layout
 * is presentation state, not playback state, and mixing them would make the
 * player's persisted queue logic care about UI toggles.
 */

export type SearchSource = "youtube" | "soundcloud";

const SEARCH_SOURCE_KEY = "ss.searchSource";
const RIGHT_PANEL_KEY = "ss.rightPanel";
const SIDEBAR_COLLAPSED_KEY = "ss.sidebarCollapsed";

function readSearchSource(): SearchSource {
  try {
    return localStorage.getItem(SEARCH_SOURCE_KEY) === "soundcloud"
      ? "soundcloud"
      : "youtube";
  } catch {
    return "youtube";
  }
}

function readRightPanel(): boolean {
  try {
    // Default OPEN: the reference layout always shows the panel.
    return localStorage.getItem(RIGHT_PANEL_KEY) !== "0";
  } catch {
    return true;
  }
}

function readSidebarCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

interface ShellState {
  searchSource: SearchSource;
  setSearchSource: (source: SearchSource) => void;
  /**
   * THE canonical search query.
   *
   * Both the global search bar and the Search page read this one value, so
   * there is no second copy to drift out of sync and no chance of two visible
   * inputs holding different text. It is deliberately NOT persisted: a reload
   * of `/search?q=…` restores the query from the URL (the single durable
   * representation of a submitted search), while a reload of any other page
   * starts empty — which is what a fresh launch should do.
   */
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  /**
   * Suggestions published by the Search page while it is mounted.
   *
   * The page already has the metadata the suggestions are built from (its own
   * results), so the top bar reuses that instead of firing a second search for
   * the same query. Off the search route the page is unmounted and the bar
   * falls back to its own debounced lookup.
   */
  searchSuggestions: string[];
  setSearchSuggestions: (suggestions: string[]) => void;
  rightPanelOpen: boolean;
  setRightPanelOpen: (open: boolean) => void;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (collapsed: boolean) => void;
  /**
   * Below `lg` the same sidebar is an off-canvas drawer. This is transient
   * view state, not a preference, so it is never persisted: a reload should
   * always start with the content visible and the drawer closed.
   */
  mobileNavOpen: boolean;
  setMobileNavOpen: (open: boolean) => void;
}

export const useShellStore = create<ShellState>()((set) => ({
  searchSource: readSearchSource(),
  setSearchSource: (source) => {
    set({ searchSource: source });
    try {
      localStorage.setItem(SEARCH_SOURCE_KEY, source);
    } catch {
      /* storage unavailable */
    }
  },
  searchQuery: "",
  setSearchQuery: (query) => set({ searchQuery: query }),
  searchSuggestions: [],
  setSearchSuggestions: (suggestions) =>
    set({ searchSuggestions: suggestions }),
  rightPanelOpen: readRightPanel(),
  setRightPanelOpen: (open) => {
    set({ rightPanelOpen: open });
    try {
      localStorage.setItem(RIGHT_PANEL_KEY, open ? "1" : "0");
    } catch {
      /* storage unavailable */
    }
  },
  mobileNavOpen: false,
  setMobileNavOpen: (open) => set({ mobileNavOpen: open }),
  sidebarCollapsed: readSidebarCollapsed(),
  setSidebarCollapsed: (collapsed) => {
    set({ sidebarCollapsed: collapsed });
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? "1" : "0");
    } catch {
      /* storage unavailable */
    }
  },
}));
