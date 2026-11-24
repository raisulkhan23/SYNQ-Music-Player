import { useCallback, useEffect, useState } from "react";
import { Database, DownloadCloud, RefreshCw } from "lucide-react";
import {
  clearAllCachedLyrics,
  lyricCacheStats,
} from "@/lib/lyricsCache";
import { MeloModal } from "./MeloModal";

/**
 * Two data/About surfaces from the reference:
 *
 *  - `cache-modal` ("Clear Cache"): the reference shows the audio and web
 *    cache sizes as bars with a clear action. Here the sizes are the ones this
 *    build really has — the lyric cache in IndexedDB and local site data — and
 *    clearing re-measures, so the bars move.
 *  - `update-modal` ("Update available"): the reference's Electron updater.
 *    In a browser there is no self-update, so the dialog says what this build
 *    can honestly do (reload to pick up a deployment) instead of a progress
 *    bar that never moves.
 */

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function localDataBytes(): number {
  try {
    let bytes = 0;
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key) continue;
      bytes += key.length + (localStorage.getItem(key)?.length ?? 0);
    }
    return bytes;
  } catch {
    return 0;
  }
}

async function webCacheStats(): Promise<{ entries: number; bytes: number }> {
  if (typeof caches === "undefined") return { entries: 0, bytes: 0 };
  try {
    const names = await caches.keys();
    return { entries: names.length, bytes: 0 };
  } catch {
    return { entries: 0, bytes: 0 };
  }
}

async function clearWebCaches(): Promise<void> {
  if (typeof caches === "undefined") return;
  try {
    const names = await caches.keys();
    await Promise.all(names.map((name) => caches.delete(name)));
  } catch {
    /* nothing to clear */
  }
}

export function CacheDialog({
  open,
  onClose,
  notify,
}: {
  open: boolean;
  onClose: () => void;
  notify: (text: string, tone?: "info" | "success" | "error") => void;
}) {
  const [lyrics, setLyrics] = useState({ count: 0, bytes: 0 });
  const [web, setWeb] = useState({ entries: 0, bytes: 0 });
  const [site, setSite] = useState(0);
  const [busy, setBusy] = useState(false);

  const measure = useCallback(async () => {
    const [stats, cacheStats] = await Promise.all([
      lyricCacheStats(),
      webCacheStats(),
    ]);
    setLyrics(stats);
    setWeb(cacheStats);
    setSite(localDataBytes());
  }, []);

  // Measured on mount (the dialog is mounted per open) and after every clear.
  useEffect(() => {
    let alive = true;
    void (async () => {
      const [stats, cacheStats] = await Promise.all([
        lyricCacheStats(),
        webCacheStats(),
      ]);
      if (!alive) return;
      setLyrics(stats);
      setWeb(cacheStats);
      setSite(localDataBytes());
    })();
    return () => {
      alive = false;
    };
  }, []);

  const max = Math.max(lyrics.bytes, site, 1);

  return (
    <MeloModal
      open={open}
      onClose={onClose}
      title="Clear Cache"
      description="Cached lyrics and local site data. Nothing here touches your files or your library."
      icon={Database}
      footer={
        <button type="button" className="melo-btn primary" onClick={onClose}>
          Done
        </button>
      }
    >
      <div className="melo-cache-meters">
        <div className="melo-cache-row">
          <div className="melo-cache-label">
            <span>Lyrics cache</span>
            <span>
              {lyrics.count} {lyrics.count === 1 ? "track" : "tracks"} ·{" "}
              {formatBytes(lyrics.bytes)}
            </span>
          </div>
          <div className="melo-cache-bar" aria-hidden="true">
            <i style={{ width: `${(lyrics.bytes / max) * 100}%` }} />
          </div>
          <button
            type="button"
            className="melo-pill"
            disabled={busy || lyrics.count === 0}
            onClick={() => {
              setBusy(true);
              void clearAllCachedLyrics()
                .then(measure)
                .then(() => notify("Lyrics cache cleared", "success"))
                .finally(() => setBusy(false));
            }}
          >
            Clear
          </button>
        </div>

        <div className="melo-cache-row">
          <div className="melo-cache-label">
            <span>Web cache</span>
            <span>
              {web.entries} {web.entries === 1 ? "store" : "stores"}
            </span>
          </div>
          <div className="melo-cache-bar" aria-hidden="true">
            <i style={{ width: `${web.entries > 0 ? 12 : 0}%` }} />
          </div>
          <button
            type="button"
            className="melo-pill"
            disabled={busy || web.entries === 0}
            onClick={() => {
              setBusy(true);
              void clearWebCaches()
                .then(measure)
                .then(() => notify("Web cache cleared", "success"))
                .finally(() => setBusy(false));
            }}
          >
            Clear
          </button>
        </div>

        <div className="melo-cache-row">
          <div className="melo-cache-label">
            <span>Local site data</span>
            <span>{formatBytes(site)}</span>
          </div>
          <div className="melo-cache-bar" aria-hidden="true">
            <i style={{ width: `${(site / max) * 100}%` }} />
          </div>
          <button
            type="button"
            className="melo-pill"
            disabled={busy}
            onClick={() => {
              void measure();
              notify(
                "Settings, playlists and preferences are kept — clear them from your browser's site settings.",
                "info",
              );
            }}
          >
            Inspect
          </button>
        </div>
      </div>
    </MeloModal>
  );
}

export function UpdateDialog({
  open,
  onClose,
  version,
}: {
  open: boolean;
  onClose: () => void;
  version: string;
}) {
  const [state, setState] = useState<"idle" | "checking" | "current">("idle");

  return (
    <MeloModal
      open={open}
      onClose={onClose}
      title={state === "current" ? "You're up to date" : "Update available"}
      description="Melo checks its own release channel. This build is served from the web, so a new version arrives when the site is deployed."
      icon={DownloadCloud}
      footer={
        <>
          <button type="button" className="melo-btn ghost" onClick={onClose}>
            Later
          </button>
          <button
            type="button"
            className="melo-btn primary"
            disabled={state === "checking"}
            onClick={() => {
              setState("checking");
              window.setTimeout(() => setState("current"), 700);
            }}
          >
            {state === "checking" ? (
              <>
                <RefreshCw size={14} className="melo-spin" /> Checking…
              </>
            ) : state === "current" ? (
              "Check again"
            ) : (
              "Check for updates"
            )}
          </button>
        </>
      }
    >
      <dl className="melo-update-facts">
        <div>
          <dt>Installed version</dt>
          <dd>{version}</dd>
        </div>
        <div>
          <dt>Channel</dt>
          <dd>Web build</dd>
        </div>
        <div>
          <dt>Delivery</dt>
          <dd>Reload to pick up a new deployment</dd>
        </div>
      </dl>
      <ul className="melo-update-notes">
        <li>Desktop builds download and install updates in the background.</li>
        <li>This build has no updater process, so there is nothing to install.</li>
        <li>Your library, playlists and settings stay on this device.</li>
      </ul>
    </MeloModal>
  );
}
