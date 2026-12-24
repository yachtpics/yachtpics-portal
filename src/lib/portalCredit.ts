import { PORTAL_CREDIT, PORTAL_CREDIT_URL } from "@/lib/yachtpicsBrand";

/**
 * The Portal credit in an email: "Powered by the YachtPics Portal", a quiet
 * link to the public tour. The one place emails get it from, so the wording
 * can't drift. Not for billing emails, notices to ourselves or holiday notes.
 *
 * This credits the software. Who took the photos is a different credit, with
 * its own rule: src/lib/photoCredit.ts.
 */
export function portalCreditHtml(gapBelow = 0): string {
  return `<p style="margin:0${gapBelow ? ` 0 ${gapBelow}px` : ""};font-size:12px;color:#9ca3af;line-height:1.5;"><a href="${PORTAL_CREDIT_URL}" style="color:#9ca3af;text-decoration:none;">${PORTAL_CREDIT}</a></p>`;
}

/** The same line in a footer of its own, for emails that have no footer. */
export function portalCreditFooterHtml(): string {
  return `<div style="padding:20px 40px;border-top:1px solid #f3f4f6;">
      ${portalCreditHtml()}
    </div>`;
}
