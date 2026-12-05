import { useEffect, useRef, useState } from "react";
import { NavLink, useLocation } from "react-router";
import {
  BarChart3,
  Disc3,
  Heart,
  History,
  House,
  Library,
  ListVideo,
  Plus,
  Radio,
  Settings,
  SlidersHorizontal,
  Sparkles,
  UserRound,
  FolderClosed,
  ShieldCheck,
} from "lucide-react";
import { cn } from "@/lib/utils";

import { Logo } from "@/components/brand/Logo";
import { AccountMenu } from "@/components/layout/AccountMenu";
import { CommandPaletteHint } from "@/components/core/CommandPalette";
import { PlaylistDialog } from "@/components/playlists/PlaylistDialog";
import { usePlayerStore } from "@/store/player";
import { useAuth } from "@/hooks/use-auth";
import { nativeDownloadsSupported } from "@/lib/nativeDownloads";
import { useShellStore } from "@/lib/shell";

/**
 * The one navigation SYNQ has, at every width.
 *
 * On desktop (`lg` and up) it is the docked rail: labelled rows, collapsible to
 * an icon rail. Below `lg` the SAME component is an off-canvas drawer opened
 * from the top bar. There is no second, shorter list of destinations for
 * phones: every route the rail can reach, the drawer can reach, with the same
 * labels and the same account block at the bottom.
 *
 * "Queue" opens the queue sheet rather than a page: the sheet owns reordering,
 * Play Next and remove, and a second queue surface would drift out of sync.
 */

const PRIMARY_NAV = [
  { to: "/home", label: "Home", icon: House },
  { to: "/liked", label: "Favorites", icon: Heart },
  { to: "/albums", label: "Albums", icon: Disc3 },
  ...(nativeDownloadsSupported()
    ? [{ to: "/downloads", label: "My files", icon: FolderClosed }]
    : []),
  { to: "/recent", label: "History", icon: History },
] as const;

const SECONDARY_NAV = [
  { to: "/discover", label: "Discover", icon: Sparkles },
  { to: "/social", label: "Listening rooms", icon: Radio },
  { to: "/stats", label: "Stats", icon: BarChart3 },
] as const;

const itemCls = (active: boolean) =>
  cn(
    // 44px rows on a phone: a 20px line plus 12px of padding top and bottom.
    // The docked rail tightens back to 32px, where a pointer is doing the aiming.
    "group relative flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium transition-colors lg:py-2",
    // The selected row is lime-tinted glass rather than a plain grey fill, so
    // the rail's active state belongs to the same material as its surface.
    active
      ? "bg-[color-mix(in_oklab,var(--primary)_14%,transparent)] text-foreground shadow-[inset_0_1px_0_rgb(255_255_255_/_0.08)]"
      : "text-muted-foreground hover:bg-white/[0.045] hover:text-foreground",
  );

function Indicator({ active }: { active: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "absolute top-1/2 left-0 h-5 w-[3px] -translate-y-1/2 rounded-full bg-[rgb(var(--tint-fill))] transition-opacity",
        active ? "opacity-100" : "opacity-0",
      )}
    />
  );
}

/**
 * One row of the rail. Whether it is the current route comes from `NavLink`
 * itself — the router is the only authority on that — so the highlight, the
 * tint bar and the `aria-current` it sets can never disagree.
 */
function NavItem({
  to,
  label,
  icon: Icon,
  collapsed,
  iconClassName,
}: {
  to: string;
  label: string;
  icon: typeof House;
  collapsed: boolean;
  iconClassName?: string;
}) {
  return (
    <NavLink to={to} className={({ isActive }) => itemCls(isActive)}>
      {({ isActive }) => (
        <>
          <Indicator active={isActive} />
          <Icon className={cn("size-[18px] shrink-0", iconClassName)} />
          {/* Collapsed is a desktop rail; the drawer is always labelled. */}
          <span className={cn(collapsed && "lg:hidden")}>{label}</span>
        </>
      )}
    </NavLink>
  );
}

export function Sidebar() {
  const location = useLocation();
  const [dialogOpen, setDialogOpen] = useState(false);
  const { user } = useAuth();
  const setQueueOpen = usePlayerStore((s) => s.setQueueOpen);
  const queueOpen = usePlayerStore((s) => s.queueOpen);
  const sidebarCollapsed = useShellStore((s) => s.sidebarCollapsed);
  const setSidebarCollapsed = useShellStore((s) => s.setSidebarCollapsed);
  const mobileNavOpen = useShellStore((s) => s.mobileNavOpen);
  const setMobileNavOpen = useShellStore((s) => s.setMobileNavOpen);
  const navRef = useRef<HTMLElement>(null);

  // A drawer that stays open over the next page traps the listener: the
  // scrim sits under their thumb and the first tap goes nowhere.
  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname, setMobileNavOpen]);

  // Escape closes. Focus moves into the drawer on open and back to the trigger
  // on close, so the tab order never starts inside an off-screen panel and
  // never falls back to <body> after closing.
  useEffect(() => {
    if (!mobileNavOpen) return;
    const opener = document.activeElement as HTMLElement | null;
    navRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileNavOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      opener?.focus?.();
    };
  }, [mobileNavOpen, setMobileNavOpen]);

  // Rotating to a wide window docks the rail. Leaving the state armed would
  // reopen the drawer over the page on the next shrink.
  useEffect(() => {
    const wide = window.matchMedia("(min-width: 1024px)");
    const onChange = () => {
      if (wide.matches) setMobileNavOpen(false);
    };
    wide.addEventListener("change", onChange);
    return () => wide.removeEventListener("change", onChange);
  }, [setMobileNavOpen]);

  return (
    <aside
      ref={navRef}
      id="synq-navigation"
      aria-label="Primary navigation"
      tabIndex={-1}
      // `overflow-y-auto` + `min-h-0`: on a short window the nav is taller than
      // the rail, and without this it painted through the player bar.
      className={cn(
        "app-sidebar flex min-h-0 flex-col gap-0.5 overflow-x-hidden overflow-y-auto py-4",
        // Phone: the docked rail, off-canvas. 248px holds the longest label
        // and the account block without truncating.
        "fixed inset-y-0 left-0 z-50 w-[248px] px-3 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))] transition-transform duration-300 ease-drawer focus:outline-none",
        // Closed, the drawer is hidden rather than merely off-screen:
        // `visibility: hidden` also takes its links out of the tab order and
        // the accessibility tree, which a transformed panel does not.
        mobileNavOpen ? "visible translate-x-0" : "invisible -translate-x-full",
        // Desktop: back in the flow, at its remembered width.
        "lg:visible lg:static lg:z-auto lg:translate-x-0 lg:py-4 lg:pt-4 lg:pb-4 lg:transition-none",
        sidebarCollapsed ? "lg:w-[56px] lg:px-1" : "lg:w-[200px] lg:px-3",
      )}
    >
      {/* Collapsed is a 56px icon rail, so the wordmark cannot live there; the
          mark alone is the rail's logo and clicking it expands. The drawer
          always shows the full lockup. */}
      <div className="px-2 pb-4">
        <div className={cn(sidebarCollapsed && "lg:hidden")}>
          <Logo to="/home" />
        </div>
        {sidebarCollapsed ? (
          <div className="hidden lg:flex lg:justify-center">
            <Logo
              to="/home"
              iconOnly
              onToggle={() => setSidebarCollapsed(false)}
            />
          </div>
        ) : null}
      </div>

      <nav className="flex flex-col gap-0.5" aria-label="Main">
        {PRIMARY_NAV.map(({ to, label, icon }) => (
          <NavItem
            key={to}
            to={to}
            label={label}
            icon={icon}
            collapsed={sidebarCollapsed}
          />
        ))}

        <button
          type="button"
          onClick={() => {
            setMobileNavOpen(false);
            setQueueOpen(!queueOpen);
          }}
          className={cn(itemCls(queueOpen), "w-full justify-start")}
        >
          <Indicator active={queueOpen} />
          <ListVideo className="size-[18px] shrink-0" />
          <span className={cn(sidebarCollapsed && "lg:hidden")}>Queue</span>
        </button>
      </nav>

      <div className="my-2 h-px bg-white/[0.06]" role="separator" />

      <nav className="flex flex-col gap-0.5" aria-label="Library and sound">
        <NavItem
          to="/settings"
          label="Audio presets"
          icon={SlidersHorizontal}
          collapsed={sidebarCollapsed}
        />
        {/* Playlists carries its own "new" button, so it cannot be a plain
            row: the wrapper is what the button positions against. */}
        <div className="relative">
          <NavItem
            to="/playlists"
            label="Playlists"
            icon={Library}
            collapsed={sidebarCollapsed}
          />
          <button
            type="button"
            aria-label="New playlist"
            title="New playlist"
            onClick={() => setDialogOpen(true)}
            className={cn(
              "absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-1 text-muted-foreground/60 transition-colors hover:text-foreground",
              sidebarCollapsed && "lg:hidden",
            )}
          >
            <Plus className="size-4" />
          </button>
        </div>
      </nav>

      <div className="my-2 h-px bg-white/[0.06]" role="separator" />

      <nav className="flex flex-col gap-0.5" aria-label="More">
        {SECONDARY_NAV.map(({ to, label, icon }) => (
          <NavItem
            key={to}
            to={to}
            label={label}
            icon={icon}
            collapsed={sidebarCollapsed}
          />
        ))}
        {user?.role === "admin" && (
          <NavItem
            to="/admin"
            label="Admin"
            icon={ShieldCheck}
            iconClassName="text-[rgb(var(--tint))]"
            collapsed={sidebarCollapsed}
          />
        )}
        <NavItem
          to="/profile"
          label="Profile"
          icon={UserRound}
          collapsed={sidebarCollapsed}
        />
      </nav>

      <div className="my-2 h-px bg-white/[0.06]" role="separator" />

      <div className="mt-auto flex flex-col gap-0.5">
        {/* The palette is the fastest path to anything in the app. `compact`
            exists because the full pill does not fit the 56px rail. */}
        <div className={cn("px-2 pb-2", sidebarCollapsed && "lg:px-0")}>
          <CommandPaletteHint compact={sidebarCollapsed} />
        </div>
        <NavItem
          to="/settings"
          label="Settings"
          icon={Settings}
          collapsed={sidebarCollapsed}
        />
        <div
          className={cn(
            "mt-2 border-t border-white/[0.06] pt-3",
            sidebarCollapsed && "lg:hidden",
          )}
        >
          <AccountMenu variant="expanded" className="min-w-0" />
        </div>
      </div>

      <PlaylistDialog open={dialogOpen} onOpenChange={setDialogOpen} />
    </aside>
  );
}
