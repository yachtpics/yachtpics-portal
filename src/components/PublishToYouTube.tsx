"use client";

import Link from "next/link";
import { Button } from "@/components/ui";
import { BILLING_PATH, type AssistantPlanCopy } from "@/lib/planValue";
import { YOUTUBE_CONNECT_HREF, type BrokerYouTube } from "@/lib/publish/release";

const LINK = "font-medium text-accent-700 hover:underline";

/**
 * A broker's "Publish to YouTube" button with the one quiet line that goes with
 * it: through which day it is open to every broker, or that it comes with a
 * plan. `youtube` is the server's answer (brokerYouTubeForPage); the server
 * asks again when they publish. A broker with a plan and a channel sees no line.
 */
export default function PublishToYouTube({ youtube, gate, onPublish, size = "sm", className }: {
  youtube: BrokerYouTube;
  /** The boat is a colleague's: whose plan it needs, with no Billing link. */
  gate?: AssistantPlanCopy | null;
  onPublish: () => void;
  size?: "sm" | "md";
  className?: string;
}) {
  return (
    <div className={className}>
      <Button variant="secondary" size={size} className={size === "sm" ? "min-h-11 sm:min-h-0" : undefined} disabled={youtube.locked} onClick={onPublish}>Publish to YouTube</Button>
      <YouTubeLines youtube={youtube} gate={gate} />
    </div>
  );
}

export function YouTubeLines({ youtube, gate }: { youtube: BrokerYouTube; gate?: AssistantPlanCopy | null }) {
  if (youtube.locked) {
    return (
      <p className="mt-1.5 text-xs text-ink-500">
        {gate ? <>{gate.needs}.</> : <Link href={BILLING_PATH} className={LINK}>Included with every Portal plan.</Link>}
      </p>
    );
  }
  return (
    <>
      {youtube.trial && !youtube.hasPlan && youtube.lastDay && <p className="mt-1.5 text-xs text-ink-500">Open to every broker through {youtube.lastDay}.</p>}
      {!youtube.hasChannel && (
        // A new tab: on the film page, leaving would lose the film.
        <p className="mt-1.5 text-xs text-ink-500">
          No YouTube channel is connected yet.{" "}
          <a href={YOUTUBE_CONNECT_HREF} target="_blank" rel="noopener" className={LINK}>Connect yours in Profile, under Social accounts</a>.
        </p>
      )}
    </>
  );
}
