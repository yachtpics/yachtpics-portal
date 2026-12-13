"use client";

/** Prints the Rates page. Hidden on paper. */
export default function PrintRatesButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="print:hidden shrink-0 text-xs font-medium text-ink-700 border border-hairline bg-white hover:bg-ink-50 px-3 py-1.5 rounded-ctl transition-colors duration-base ease-quiet"
    >
      Print
    </button>
  );
}
