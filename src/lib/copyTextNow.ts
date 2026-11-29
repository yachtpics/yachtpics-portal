/**
 * Copy text to the clipboard RIGHT NOW, before this function returns.
 *
 * Why not navigator.clipboard.writeText: that one finishes later, and when
 * the very next thing in the same tap is the phone's share menu, the page
 * loses focus before the copy lands and iOS drops it (Charlie, Nov 29: reel
 * shared fine, caption never arrived). The old selection-based copy is
 * finished by the time it returns, so nothing can race it.
 *
 * Must be called inside a tap. Returns false when the browser refused; the
 * caller can then try navigator.clipboard as a second chance.
 */
export function copyTextNow(text: string): boolean {
  if (typeof document === "undefined" || !text) return false;
  const ta = document.createElement("textarea");
  ta.value = text;
  // readOnly keeps the phone's keyboard down; it has to be in the page and
  // not display:none, or there is nothing to select.
  ta.setAttribute("readonly", "");
  ta.setAttribute("aria-hidden", "true");
  ta.style.position = "fixed";
  ta.style.top = "0";
  ta.style.left = "0";
  ta.style.width = "1px";
  ta.style.height = "1px";
  ta.style.padding = "0";
  ta.style.border = "0";
  ta.style.opacity = "0";
  ta.style.fontSize = "16px"; // under 16px iOS zooms the page on focus
  document.body.appendChild(ta);
  const active = document.activeElement as HTMLElement | null;
  let ok = false;
  try {
    ta.focus({ preventScroll: true });
    ta.select();
    ta.setSelectionRange(0, text.length); // iOS ignores select() alone
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  ta.remove();
  try { active?.focus({ preventScroll: true }); } catch { /* nothing to restore */ }
  return ok;
}
