import {
  BarChart3,
  Disc3,
  FolderClosed,
  Heart,
  History,
  House,
  Library,
  Mic,
  NotebookPen,
  Radio,
  Search,
  Sparkles,
  Store,
  UserRound,
  Wand2,
} from "lucide-react";

import { nativeDownloadsSupported } from "@/lib/nativeDownloads";

export type NavEntry = {
  to: string;
  label: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  icon: any;
};

/** Primary destinations in the sidebar's "Main" nav. */
export const PRIMARY_NAV: readonly NavEntry[] = [
  { to: "/home", label: "Home", icon: House },
  { to: "/liked", label: "Favorites", icon: Heart },
  { to: "/albums", label: "Albums", icon: Disc3 },
  ...(nativeDownloadsSupported()
    ? [{ to: "/downloads", label: "My files", icon: FolderClosed }]
    : []),
  { to: "/recent", label: "History", icon: History },
];

/** Secondary destinations in the sidebar's "More" nav. */
export const SECONDARY_NAV: readonly NavEntry[] = [
  { to: "/discover", label: "Discover", icon: Sparkles },
  { to: "/vibes", label: "Vibe mixes", icon: Wand2 },
  { to: "/podcasts", label: "Podcasts", icon: Mic },
  { to: "/social", label: "Listening rooms", icon: Radio },
  { to: "/marketplace", label: "Chain market", icon: Store },
  { to: "/journal", label: "Journal", icon: NotebookPen },
  { to: "/stats", label: "Stats", icon: BarChart3 },
];

/** Quick destinations in the mobile bottom nav. "More" is a button, not a route. */
export const BOTTOM_NAV: readonly NavEntry[] = [
  { to: "/home", label: "Home", icon: House },
  { to: "/search", label: "Search", icon: Search },
  { to: "/playlists", label: "Library", icon: Library },
  { to: "/profile", label: "Profile", icon: UserRound },
];
