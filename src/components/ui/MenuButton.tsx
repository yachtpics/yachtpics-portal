"use client";

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cx } from "./cx";

export type MenuItem = {
  key: string;
  label: ReactNode;
  /** A second, quieter line. */
  hint?: string;
  onSelect: () => void;
  disabled?: boolean;
  /** Red, and set apart from the rest by a rule: deleting never sits beside doing. */
  danger?: boolean;
  /** One of a set of choices: draws the check mark. */
  checked?: boolean;
};

const EDGE = 8;
/** Keep clear of the phone tab bar, and of the bars pinned to the top. */
const BOTTOM_CLEAR = 80;
const TOP_CLEAR = 104;

/**
 * A quiet button that opens a short list of actions. Give it `children` for a
 * labeled trigger, or leave them out for the three dots (then `label` is
 * what a screen reader hears). Opens toward whichever side has room.
 */
export default function MenuButton({ label, items, children, className, disabled }: {
  label: string;
  items: MenuItem[];
  children?: ReactNode;
  className?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState({ left: false, up: false });
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open || !trigger.current || !list.current) return;
    const b = trigger.current.getBoundingClientRect();
    const h = list.current.offsetHeight;
    setPlace({
      left: b.right - list.current.offsetWidth < EDGE,
      up: b.bottom + h + EDGE > window.innerHeight - BOTTOM_CLEAR && b.top - h > TOP_CLEAR,
    });
    list.current.querySelector<HTMLElement>("button:not([disabled])")?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  function onKeyDown(e: KeyboardEvent) {
    if (!open) return;
    if (e.key === "Escape") { e.stopPropagation(); setOpen(false); trigger.current?.focus(); return; }
    if (e.key === "Tab") { setOpen(false); return; }
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step || !list.current) return;
    e.preventDefault();
    const all = Array.prototype.slice.call(list.current.querySelectorAll("button:not([disabled])")) as HTMLElement[];
    const at = all.indexOf(document.activeElement as HTMLElement);
    all[(at + step + all.length) % all.length]?.focus();
  }

  return (
    <div ref={root} className="relative inline-flex" onKeyDown={onKeyDown}>
      <button
        ref={trigger}
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={children ? undefined : label}
        title={children ? undefined : label}
        onClick={() => setOpen((o) => !o)}
        className={cx(
          "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-ctl text-sm font-medium text-ink-600 whitespace-nowrap",
          "hover:bg-ink-950/[0.04] hover:text-ink-900 transition-colors duration-fast ease-quiet disabled:opacity-40",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500",
          children ? "px-3" : "w-11",
          className
        )}
      >
        {children ? (
          <>
            {children}
            <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M5 7.5l5 5 5-5" /></svg>
          </>
        ) : (
          <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><circle cx="4" cy="10" r="1.6" /><circle cx="10" cy="10" r="1.6" /><circle cx="16" cy="10" r="1.6" /></svg>
        )}
      </button>
      {open && (
        <div
          ref={list}
          role="menu"
          aria-label={label}
          className={cx(
            "absolute z-[35] w-60 max-h-80 overflow-y-auto rounded-card border border-hairline bg-white py-1 shadow-elev-3 text-left",
            place.left ? "left-0" : "right-0",
            place.up ? "bottom-full mb-1" : "top-full mt-1"
          )}
        >
          {items.map((it, i) => (
            <button
              key={it.key}
              type="button"
              role={it.checked === undefined ? "menuitem" : "menuitemradio"}
              aria-checked={it.checked}
              disabled={it.disabled}
              onClick={() => { setOpen(false); trigger.current?.focus({ preventScroll: true }); it.onSelect(); }}
              className={cx(
                "flex w-full min-h-11 items-center gap-2 px-4 py-2 text-left text-sm transition-colors duration-fast ease-quiet",
                "focus:outline-none focus-visible:bg-ink-50 hover:bg-ink-50 disabled:opacity-40",
                it.danger ? "text-danger-600" : "text-ink-800",
                it.danger && i > 0 && !items[i - 1].danger && "mt-1 border-t border-hairline"
              )}
            >
              <span className="min-w-0 flex-1">
                {it.label}
                {it.hint && <span className="block text-xs text-ink-500">{it.hint}</span>}
              </span>
              {it.checked && <span aria-hidden="true" className="text-ink-500">✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
