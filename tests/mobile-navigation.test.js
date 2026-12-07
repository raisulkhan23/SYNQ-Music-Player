import { describe, expect, test } from "bun:test";
import { compileClasses, readSource } from "./helpers/tailwind-css.js";

const shell = readSource("src/components/layout/AppShell.tsx");
const navConfig = readSource("src/lib/navigation.ts");
const sidebar = readSource("src/components/layout/Sidebar.tsx");
const playlists = readSource("src/pages/Playlists.tsx");
const smartPlaylists = readSource("src/components/playlists/SmartPlaylists.tsx");
const taste = readSource("src/components/onboarding/TasteOnboarding.tsx");
const admin = readSource("src/pages/Admin.tsx");
const social = readSource("src/pages/Social.tsx");
const css = readSource("src/index.css");

const flatPlaylists = playlists.replace(/\s+/g, " ");
const flatSmart = smartPlaylists.replace(/\s+/g, " ");

// Every destination the `lg:`-only sidebar can reach. These are exactly the
// routes a phone listener had no way to open before the More sheet existed.
const SIDEBAR_ONLY_ROUTES = [
  "/liked",
  "/recent",
  "/social",
  "/stats",
  "/admin",
];

describe("one navigation at every width", () => {
  test("the phone has a bottom navigation with the essential destinations", () => {
    // Mobile now keeps a small fixed bottom bar for quick access, in addition
    // to the sidebar drawer. It is hidden on desktop (lg:hidden) and hidden
    // while the fullscreen player is open.
    expect(shell).toContain('aria-label="Mobile navigation"');
    expect(shell).toContain("lg:hidden");
    expect(navConfig).toContain('to: "/home"');
    expect(navConfig).toContain('to: "/search"');
    expect(navConfig).toContain('to: "/playlists"');
    expect(navConfig).toContain('to: "/profile"');
    expect(shell).toContain('aria-label="Open navigation menu"');
    expect(shell).toContain("!mobileNavOpen");
    expect(shell).toContain("!inputFocused");
    expect(shell).toContain("env(safe-area-inset-bottom)");
    // The retired component names are still gone.
    expect(shell).not.toContain("MOBILE_NAV");
    expect(shell).not.toContain("MobileMoreMenu");
  });

  test("the sidebar is the same component docked or in a drawer", () => {
    expect(sidebar).toContain(
      'mobileNavOpen ? "visible translate-x-0" : "invisible -translate-x-full"',
    );
    expect(sidebar).toContain("lg:visible");
    expect(sidebar).toContain("lg:static");
    expect(sidebar).toContain('id="synq-navigation"');
  });

  test("the closed drawer is out of the tab order", () => {
    // A translated panel is still focusable and still announced; visibility
    // removes both. The docked rail restores it at lg.
    expect(sidebar).toContain("invisible -translate-x-full");
    expect(sidebar).toContain("tabIndex={-1}");
  });

  test("Escape closes the drawer and hands focus back", () => {
    expect(sidebar).toContain('event.key === "Escape"');
    expect(sidebar).toContain("opener?.focus?.()");
    expect(sidebar).toContain("(min-width: 1024px)");
  });

  test("the drawer closes on navigation", () => {
    expect(sidebar).toMatch(
      /useEffect\(\(\) => \{\s*setMobileNavOpen\(false\);\s*\}, \[location\.pathname, setMobileNavOpen\]\);/,
    );
  });

  test("the top bar carries the drawer handle below lg", () => {
    const topbar = readSource("src/components/shell/TopBar.tsx");
    expect(topbar).toContain('aria-controls="synq-navigation"');
    expect(topbar).toContain("setMobileNavOpen(true)");
  });

  test("opening the drawer dims the page behind it", () => {
    expect(shell).toContain("bg-black/60");
    expect(shell).toContain("setMobileNavOpen(false)");
  });
});

describe("library page shortcuts", () => {
  test("the Library page links the destinations the grid used to hide", () => {
    for (const route of ["/recent", "/social", "/stats"]) {
      expect(flatPlaylists).toContain(`to: "${route}"`);
    }
  });

  test("the Library shortcuts are real links, not a dead-end row", () => {
    expect(playlists).toContain('import { Link } from "react-router"');
    expect(flatPlaylists).toContain("<Link key={to} to={to}");
  });

  test("Liked Songs is not duplicated in the shortcut row", () => {
    // It already has its own pinned card; a second entry is noise.
    const block = playlists.slice(
      playlists.indexOf("const LIBRARY_SHORTCUTS"),
      playlists.indexOf("export default function Playlists"),
    );
    expect(block).not.toContain('to: "/liked"');
    expect(playlists).toContain("<LikedSongsCard />");
  });

  test("the shortcut row reflows to one column on a phone", () => {
    expect(flatPlaylists).toContain(
      'className="grid grid-cols-1 gap-2 sm:grid-cols-3"',
    );
  });

  test("the shortcut row reflects the current route", () => {
    expect(playlists).toContain("useLocation");
    expect(flatPlaylists).toContain("location.pathname === to");
  });
});

describe("smart playlist builder sheet", () => {
  test("the sheet stacks above the navigation drawer", () => {
    // The drawer is fixed at z-50 and its scrim at z-45, both later in the
    // document than a page's own sheet, so at an equal z-index the sheet's
    // rule row and its Create button painted underneath the drawer.
    expect(flatSmart).toContain(
      "fixed inset-0 z-[60] flex items-end justify-center",
    );
  });

  test("the sheet keeps its actions above the system navigation bar", () => {
    expect(flatSmart).toContain(
      "pb-[max(1.25rem,env(safe-area-inset-bottom))]",
    );
    // The height cap subtracts the same inset, so adding the padding cannot
    // push the top of a tall sheet off the screen.
    expect(flatSmart).toContain(
      "max-h-[calc(92dvh_-_env(safe-area-inset-bottom))]",
    );
    // Desktop keeps the centred modal: no phone inset, original cap.
    expect(flatSmart).toContain("sm:max-h-[92vh]");
  });
  test("the sheet's phone utilities are real, not dropped class names", async () => {
    // A typo in an arbitrary value silently emits NOTHING, which would put the
    // actions back under the nav with no visible error anywhere.
    const css = await compileClasses([
      "z-[60]",
      "max-h-[calc(92dvh_-_env(safe-area-inset-bottom))]",
      "pb-[max(1.25rem,env(safe-area-inset-bottom))]",
    ]);
    expect(css).toMatch(/z-index:\s*60/);
    expect(css).toMatch(/max-height:[^;}]*safe-area-inset-bottom/);
    expect(css).toMatch(/padding-bottom:[^;}]*safe-area-inset-bottom/);
  });
});

describe("other phone overlays clear the nav and the system bar", () => {
  test("the onboarding sheet keeps Start listening above the system bar", () => {
    // Same bottom-sheet shape as the smart-playlist builder: pinned to the
    // bottom of the viewport, so its last row needs the nav inset and its
    // height cap has to subtract it.
    const flatTaste = taste.replace(/\s+/g, " ");
    expect(flatTaste).toContain("pb-[max(1.5rem,env(safe-area-inset-bottom))]");
    expect(flatTaste).toContain(
      "max-h-[calc(92dvh_-_env(safe-area-inset-bottom))]",
    );
  });

  test("the admin profile overlay outranks the navigation drawer", () => {
    // It renders inside the page rather than portalled to the body, so `z-50`
    // tied with the drawer and lost on document order, and the drawer painted
    // over the overlay.
    expect(admin.replace(/\s+/g, " ")).toContain(
      "fixed inset-0 z-[60] flex items-center justify-center",
    );
  });
});

describe("destination pages on small viewports", () => {
  test("the room-name input no longer overflows a 360px phone", () => {
    // `w-full max-w-xs` beside a button overran narrow viewports; the input
    // now takes the slack and the row wraps.
    expect(social).toContain('className="flex flex-wrap items-center gap-2"');
    expect(social).toContain("min-w-0 flex-1");
  });
});
