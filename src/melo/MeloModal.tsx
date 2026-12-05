import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { X } from "lucide-react";
import type { LucideIcon } from "lucide-react";

/**
 * The Melo overlay primitives: a dialog, an anchored context menu, and toasts.
 *
 * All three render inside `.melo-app` so they inherit its Material tokens
 * instead of SYNQ's. That is the whole reason they exist: a shared modal that
 * borrowed SYNQ's dialog would look like a different product floating over this
 * one.
 *
 * Behaviour is the part that matters and it is not optional:
 *  - focus moves into the dialog, is trapped inside it, and is restored on close
 *  - Escape and a backdrop click both dismiss
 *  - the page behind cannot scroll
 *  - a menu is anchored to the pointer, flips inside the viewport, and walks
 *    with the arrow keys
 */

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Open dialogs, oldest first. Escape only reaches the top one. */
const modalStack: symbol[] = [];

export function MeloModal({
  open,
  onClose,
  title,
  description,
  icon: Icon,
  wide,
  className,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  icon?: LucideIcon;
  /** A card with a side rail needs more room than a 430px dialog. */
  wide?: boolean;
  /** Extra panel class for a surface that needs its own proportions. */
  className?: string;
  children?: ReactNode;
  footer?: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);
  const tokenRef = useRef(Symbol("melo-modal"));

  // Focus, scroll lock, and the return trip. One layout effect so the three can
  // never disagree about whether the dialog is open, and so focus lands before
  // the browser paints. (A requestAnimationFrame here looked equivalent but is
  // throttled in a background tab, which left focus on the trigger and the
  // dialog unusable for anyone tabbing through it.)
  useLayoutEffect(() => {
    if (!open) return;
    const token = tokenRef.current;
    modalStack.push(token);
    restoreRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const panel = panelRef.current;
    if (panel) {
      const first = panel.querySelector<HTMLElement>(FOCUSABLE);
      (first ?? panel).focus({ preventScroll: true });
    }

    return () => {
      const index = modalStack.lastIndexOf(token);
      if (index !== -1) modalStack.splice(index, 1);
      document.body.style.overflow = previousOverflow;
      restoreRef.current?.focus?.({ preventScroll: true });
    };
  }, [open]);

  // Escape, and Tab containment.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      // A dialog can open another dialog (Settings → Keyboard shortcuts). Only
      // the last one closes, or one Escape would tear down both. An open
      // dropdown owns Escape too, so it can close without the sheet following.
      if (event.key === "Escape") {
        if (modalStack[modalStack.length - 1] !== tokenRef.current) return;
        if (document.querySelector('[role="menu"]')) return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const panel = panelRef.current;
      if (!panel) return;
      const nodes = Array.from(
        panel.querySelectorAll<HTMLElement>(FOCUSABLE),
      ).filter((node) => node.getClientRects().length > 0);
      if (nodes.length === 0) {
        event.preventDefault();
        panel.focus({ preventScroll: true });
        return;
      }
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === panel)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="melo-scrim"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        className={`melo-modal${wide ? " wide" : ""}${className ? ` ${className}` : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        aria-describedby={description ? "melo-modal-desc" : undefined}
        tabIndex={-1}
      >
        <header className="melo-modal-head">
          {Icon ? (
            <span className="melo-modal-icon">
              <Icon size={17} />
            </span>
          ) : null}
          <div className="melo-modal-heading">
            <h2>{title}</h2>
            {description ? (
              <p id="melo-modal-desc">{description}</p>
            ) : null}
          </div>
          <button
            type="button"
            className="melo-icon-btn"
            aria-label="Close"
            title="Close"
            onClick={onClose}
          >
            <X size={17} />
          </button>
        </header>

        {children ? <div className="melo-modal-body">{children}</div> : null}
        {footer ? <footer className="melo-modal-foot">{footer}</footer> : null}
      </div>
    </div>
  );
}

export type MeloMenuItem = {
  id: string;
  label: string;
  icon?: LucideIcon;
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
};

/**
 * A context menu anchored to the pointer.
 *
 * The position is clamped with a layout measurement rather than guessed from
 * the click, because the last row of a long playlist would otherwise open a
 * menu that runs off the bottom of the window.
 */
export function MeloMenu({
  x,
  y,
  items,
  onClose,
  label,
}: {
  x: number;
  y: number;
  items: MeloMenuItem[];
  onClose: () => void;
  label: string;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ x, y });

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const rect = menu.getBoundingClientRect();
    const pad = 10;
    setPosition({
      x: Math.max(pad, Math.min(x, window.innerWidth - rect.width - pad)),
      y: Math.max(pad, Math.min(y, window.innerHeight - rect.height - pad)),
    });
  }, [x, y, items.length]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      const nodes = Array.from(
        menuRef.current?.querySelectorAll<HTMLButtonElement>(
          '[role="menuitem"]:not([disabled])',
        ) ?? [],
      );
      if (nodes.length === 0) return;
      const index = nodes.indexOf(document.activeElement as HTMLButtonElement);
      const next =
        event.key === "ArrowDown"
          ? (index + 1) % nodes.length
          : (index - 1 + nodes.length) % nodes.length;
      nodes[next].focus();
    };
    menuRef.current
      ?.querySelector<HTMLButtonElement>('[role="menuitem"]:not([disabled])')
      ?.focus();
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  return (
    <div
      className="melo-menu-layer"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div
        ref={menuRef}
        className="melo-menu"
        role="menu"
        aria-label={label}
        style={{ left: position.x, top: position.y }}
      >
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              className={`melo-menu-item${item.danger ? " danger" : ""}`}
              disabled={item.disabled}
              title={item.hint}
              onClick={() => {
                if (item.disabled) return;
                onClose();
                item.onSelect();
              }}
            >
              {Icon ? <Icon size={15} /> : <span className="melo-menu-dot" />}
              <span className="melo-menu-label">{item.label}</span>
              {item.hint ? (
                <span className="melo-menu-hint">{item.hint}</span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * The shared empty state: a title, one line of what to do next, and optional
 * actions. Both the shell and the detail views render this, so "nothing here"
 * looks the same everywhere and its copy comes from `EMPTY_COPY`.
 */
export function MeloEmpty({
  copy,
  children,
  style,
}: {
  copy: { title: string; body: string };
  children?: ReactNode;
  style?: CSSProperties;
}) {
  return (
    <div className="melo-empty" style={style}>
      <strong>{copy.title}</strong>
      <span>{copy.body}</span>
      {children}
    </div>
  );
}

export type MeloTone = "info" | "success" | "error";

export type MeloToast = {
  id: number;
  text: string;
  tone: MeloTone;
};

/** The toast stack. Small, inline, and inside the Melo world. */
export function MeloToaster({
  toasts,
  onDismiss,
}: {
  toasts: MeloToast[];
  onDismiss: (id: number) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div className="melo-toasts" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`melo-toast ${toast.tone}`}>
          <span>{toast.text}</span>
          <button
            type="button"
            className="melo-icon-btn"
            aria-label="Dismiss"
            title="Dismiss"
            onClick={() => onDismiss(toast.id)}
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
