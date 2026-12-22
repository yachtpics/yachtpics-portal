"use client";

import { useState, type ReactNode } from "react";
import { cx } from "./cx";

/**
 * One line that opens to show more. The contents are built on first opening
 * and kept after that. `id` lets a link elsewhere point at it.
 */
export default function Disclosure({ id, title, note, defaultOpen = false, open: controlled, onToggle, children, className }: {
  id: string;
  title: ReactNode;
  /** Quiet text at the right: a count, or what's new. */
  note?: ReactNode;
  defaultOpen?: boolean;
  /** Pass both to control it from outside. */
  open?: boolean;
  onToggle?: (open: boolean) => void;
  children: ReactNode;
  className?: string;
}) {
  const [own, setOwn] = useState(defaultOpen);
  const open = controlled ?? own;
  const [built, setBuilt] = useState(open);
  if (open && !built) setBuilt(true);
  return (
    <div id={id} className={className}>
      <h3>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`${id}-panel`}
          onClick={() => { setOwn(!open); onToggle?.(!open); }}
          className="flex w-full min-h-14 items-center gap-3 px-5 py-3 text-left text-sm font-semibold text-ink-900 hover:bg-ink-50 transition-colors duration-fast ease-quiet focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500"
        >
          <span className="min-w-0 flex-1">{title}</span>
          {note !== undefined && note !== null && <span className="shrink-0 text-sm font-normal text-ink-500">{note}</span>}
          <svg className={cx("h-4 w-4 shrink-0 text-ink-500 transition-transform duration-base ease-quiet", open && "rotate-180")} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M5 7.5l5 5 5-5" /></svg>
        </button>
      </h3>
      <div id={`${id}-panel`} hidden={!open}>{built && children}</div>
    </div>
  );
}
