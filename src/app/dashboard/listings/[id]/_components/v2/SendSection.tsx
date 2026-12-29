"use client";

import { useState } from "react";
import ListingEngagement from "@/components/ListingEngagement";
import { Badge, Button, Card, Disclosure, MenuButton, buttonClasses, cx } from "@/components/ui";
import { EXPOSURE_FOR_BROKERS } from "@/lib/exposure/config";
import { PLAN_GATE_LINE } from "@/lib/planValue";
import InquiryList from "../InquiryList";
import SentHistoryList from "../SentHistoryList";
import SlideshowPlanNotice from "../SlideshowPlanNotice";
import type { LoadedListing } from "../useBrokerListing";
import SeenSummary from "./SeenSummary";
import { ANCHOR, QUIET_LINK, TOUCH, TOUCH_INSIDE } from "./styles";

/** Latest sends shown beside the slideshow; the rest are under "All sends". */
const LATEST = 3;

/** Section 2: the client slideshow in one place, and who has looked. */
export default function SendSection({ m }: { m: LoadedListing }) {
  const { id, thumbs, clientSends, leads, viewTimestamps } = m;
  const newLeads = leads.filter((l) => l.status === "new").length;
  const [open, setOpen] = useState<Record<string, boolean>>({ inquiries: newLeads > 0 });
  const toggle = (key: string) => (next: boolean) => setOpen((o) => ({ ...o, [key]: next }));

  const seeEngagement = () => {
    toggle("engagement")(true);
    window.setTimeout(() => document.getElementById("engagement")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };

  return (
    <section id="send" aria-labelledby="send-title" className={`mt-12 ${ANCHOR}`}>
      <div id="slideshow" className={ANCHOR}>
        <h2 id="send-title" className="text-xl font-semibold tracking-tight text-ink-950">Send to a client</h2>
        <p className="mt-1 text-sm text-ink-600">A full-screen slideshow of this boat, under your name.</p>
      </div>

      <Card className="mt-4">
        <div className="grid lg:grid-cols-[1.2fr_1fr] divide-y lg:divide-y-0 lg:divide-x divide-hairline">
          <Slideshow m={m} />
          <WhoHasLooked m={m} onSeeEngagement={seeEngagement} />
        </div>
        <div className="border-t border-hairline divide-y divide-hairline">
          <Disclosure id="sent-history" title="All sends" note={clientSends.length} open={!!open.sends} onToggle={toggle("sends")}>
            <p className="px-6 pb-3 text-sm text-ink-600">Emails sent with Send to Client. The Email button opens your own mail app, so those aren&rsquo;t listed here.</p>
            <SentHistoryList m={m} emptyHint="Use Send to Client above to send a tracked email." />
          </Disclosure>
          <Disclosure
            id="inquiries"
            title="Inquiries"
            note={newLeads > 0 ? <Badge tone="warn">{newLeads} new</Badge> : leads.length}
            open={!!open.inquiries}
            onToggle={toggle("inquiries")}
          >
            <div className={TOUCH_INSIDE}><InquiryList m={m} /></div>
          </Disclosure>
          <Disclosure id="engagement" title="Engagement" note={`${viewTimestamps.length} ${viewTimestamps.length === 1 ? "view" : "views"}`} open={!!open.engagement} onToggle={toggle("engagement")}>
            <ListingEngagement listingId={id} thumbs={thumbs} bare />
          </Disclosure>
        </div>
      </Card>
    </section>
  );
}

function Slideshow({ m }: { m: LoadedListing }) {
  const {
    listing, slideshowOpen, assistantGate, canSendToClient, visiblePhotos, slideshowWorking, publishSlideshow, unpublishSlideshow,
    openSendModal, copyLink, slideshowCopied, shareSlideshow, slotGuardedLink, slideshowUrl, slideshowSmsHref, slideshowMailHref,
  } = m;
  const live = listing.slideshow_published && !!listing.slideshow_slug;
  const action = buttonClasses("secondary", "md", TOUCH);

  return (
    <div className="min-w-0 p-5 sm:p-6">
      <div className="flex items-center gap-2.5 min-h-11">
        <span aria-hidden="true" className={cx("h-2 w-2 shrink-0 rounded-full", live && slideshowOpen ? "bg-success-600" : "bg-ink-300")} />
        <p className="text-sm font-semibold text-ink-900">
          {live ? (slideshowOpen ? "Slideshow is live" : "Slideshow: preview only") : "Slideshow isn’t published yet"}
        </p>
        {live && (
          <span className="ml-auto flex items-center gap-1">
            <a href={`/s/${listing.slideshow_slug}`} target="_blank" rel="noopener noreferrer" className={`${QUIET_LINK} whitespace-nowrap`}>Preview ↗</a>
            <MenuButton label="Slideshow options" disabled={slideshowWorking} items={[{ key: "unpublish", label: "Unpublish slideshow", danger: true, onSelect: () => { void unpublishSlideshow(); } }]} />
          </span>
        )}
      </div>

      {live && slideshowOpen && (
        <>
          <p className="mt-2 rounded-ctl border border-hairline bg-ink-50 px-3.5 py-3 text-sm text-ink-700 [overflow-wrap:anywhere]">{slideshowUrl}</p>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            <Button variant="strong" className={`max-sm:col-span-2 max-sm:min-h-12 ${TOUCH}`} onClick={openSendModal}>Send to Client</Button>
            <Button variant="secondary" className={TOUCH} onClick={copyLink}>{slideshowCopied ? "✓ Copied" : "Copy link"}</Button>
            <a onClick={slotGuardedLink} href={slideshowSmsHref} className={action}>Text</a>
            <a onClick={slotGuardedLink} href={slideshowMailHref} className={action}>Email</a>
            {"share" in navigator && <Button variant="secondary" className={TOUCH} onClick={shareSlideshow}>Share</Button>}
          </div>
        </>
      )}

      {!live && (
        <>
          <p className="mt-1 text-sm text-ink-600">
            {visiblePhotos.length === 0
              ? "Add photos first. The slideshow is made from them."
              : slideshowOpen
                ? "Publish it to get a link you can send, text or email."
                : `Publish it to see how it looks. To send it: ${assistantGate ? `${assistantGate.needs}.` : PLAN_GATE_LINE}`}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="strong" className={TOUCH} disabled={slideshowWorking || visiblePhotos.length === 0} onClick={publishSlideshow}>
              {slideshowWorking ? "Publishing…" : "Publish slideshow"}
            </Button>
            {slideshowOpen && <Button variant="secondary" className={TOUCH} disabled={!canSendToClient} onClick={openSendModal}>Send to Client</Button>}
          </div>
          {slideshowOpen && (
            <p className="mt-2 text-sm text-ink-600">
              {canSendToClient ? "Documents and videos can be sent now, without it." : "Send to Client turns on once it’s published."}
            </p>
          )}
        </>
      )}

      <SlideshowPlanNotice m={m} />
    </div>
  );
}

type Send = LoadedListing["clientSends"][number];

/** One send in a few words. The full story is SentHistoryList's. */
function outcome(send: Send, m: LoadedListing): { text: string; className: string } {
  const sentAt = new Date(send.sent_at);
  const opens = send.open_count ?? 0;
  if (send.bounced_at) return { text: "Didn’t deliver", className: "font-medium text-danger-600" };
  if (!send.included_slideshow) return { text: "Sent", className: "text-ink-600" };
  if (opens > 0) return { text: opens === 1 ? "Opened once" : opens === 2 ? "Opened twice" : `Opened ${opens} times`, className: "font-medium text-success-700" };
  // Before tracked links, an open can only be inferred from later views.
  if (sentAt < m.TRACKED_SINCE && m.viewTimestamps.some((t) => t >= sentAt)) return { text: "Gallery viewed since", className: "text-success-700" };
  return { text: "Not yet opened", className: "text-ink-600" };
}

function WhoHasLooked({ m, onSeeEngagement }: { m: LoadedListing; onSeeEngagement: () => void }) {
  const { id, clientSends, slideshowOpen } = m;
  return (
    <div className="min-w-0 p-5 sm:p-6">
      <h3 className="label-caps text-ink-600">Who has looked</h3>
      {(EXPOSURE_FOR_BROKERS || m.isAdmin) && <SeenSummary listingId={id} onSeeEngagement={onSeeEngagement} />}
      {clientSends.length === 0 ? (
        <p className="mt-3 text-sm text-ink-600">Nobody yet. Each client you send to shows here, with whether they opened it.</p>
      ) : (
        <ul className="mt-3 space-y-2.5">
          {clientSends.slice(0, LATEST).map((s) => {
            const o = outcome(s, m);
            return (
              <li key={s.id} className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 truncate text-ink-900" title={s.client_email}>{s.client_name || s.client_email}</span>
                <span className={`shrink-0 ${o.className}`}>{o.text}</span>
              </li>
            );
          })}
        </ul>
      )}
      <a href={`/report/listing/${id}`} target="_blank" rel="noopener noreferrer" className={buttonClasses("secondary", "md", `mt-4 ${TOUCH}`)}>Seller Report ↗</a>
      <p className="mt-2 text-sm text-ink-600">{slideshowOpen ? "Views and inquiries on one page, for the owner." : "A watermarked preview of the owner’s report."}</p>
    </div>
  );
}
