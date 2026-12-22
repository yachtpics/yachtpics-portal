"use client";

import { useEffect, useState } from "react";
import { cx } from "@/components/ui";

export const SECTIONS = [
  { id: "files", label: "Photos and video", short: "Files" },
  { id: "send", label: "Send to a client", short: "Send" },
  { id: "advertise", label: "Advertise", short: "Advertise" },
  { id: "more", label: "More for this boat", short: "More" },
];

/** How far under the top of the window a section counts as "here". */
const LINE = 170;

/** The four parts of the page. Marks the one on screen. */
export default function JumpBar() {
  const [here, setHere] = useState(SECTIONS[0].id);

  useEffect(() => {
    let queued = 0;
    const read = () => {
      queued = 0;
      let current = SECTIONS[0].id;
      SECTIONS.forEach((s) => {
        const el = document.getElementById(s.id);
        if (el && el.getBoundingClientRect().top <= LINE) current = s.id;
      });
      const doc = document.documentElement;
      if (window.scrollY > 0 && window.innerHeight + window.scrollY >= doc.scrollHeight - 2) current = SECTIONS[SECTIONS.length - 1].id;
      setHere(current);
    };
    const onScroll = () => { if (!queued) queued = requestAnimationFrame(read); };
    read();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (queued) cancelAnimationFrame(queued);
    };
  }, []);

  return (
    <nav aria-label="On this page" className="flex border-b border-hairline-strong sm:gap-1">
      {SECTIONS.map((s) => (
        <a
          key={s.id}
          href={`#${s.id}`}
          aria-current={here === s.id ? "location" : undefined}
          className={cx(
            "-mb-px inline-flex min-h-12 flex-1 sm:flex-none items-center justify-center border-b-2 px-2 sm:px-4 text-sm whitespace-nowrap transition-colors duration-fast ease-quiet",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500",
            here === s.id ? "border-accent-500 font-semibold text-ink-950" : "border-transparent font-medium text-ink-600 hover:text-ink-950"
          )}
        >
          <span className="sm:hidden">{s.short}</span>
          <span className="hidden sm:inline">{s.label}</span>
        </a>
      ))}
    </nav>
  );
}
