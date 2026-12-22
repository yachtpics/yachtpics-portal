/** Shared bits of the new listing layout. Everything on a phone is at least 44px tall. */

const LINK_BASE =
  "inline-flex min-h-11 sm:min-h-0 items-center text-sm font-medium hover:text-ink-950 underline-offset-4 hover:underline transition-colors duration-fast ease-quiet " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 rounded-sm";

/** A quiet text link or text button. */
export const QUIET_LINK = `${LINK_BASE} text-ink-600`;
/** The same, for a way to a plan. */
export const PLAN_LINK = `${LINK_BASE} text-accent-700`;

/** Finger-sized on a phone, its usual height on a computer. */
export const TOUCH = "min-h-11 sm:min-h-0";

/** The same, for everything inside a shared card that also serves other pages. */
export const TOUCH_INSIDE =
  "max-sm:[&_button]:min-h-11 max-sm:[&_select]:min-h-11 max-sm:[&_input:not([type=checkbox])]:min-h-11 max-sm:[&_textarea]:min-h-11 max-sm:[&_label:has(input[type=checkbox])]:min-h-11 max-sm:[&_label:has(input[type=checkbox])]:items-center";

/** Clears the jump bar (and the phone's top bar) when a link scrolls here. */
export const ANCHOR = "scroll-mt-32 md:scroll-mt-20";
