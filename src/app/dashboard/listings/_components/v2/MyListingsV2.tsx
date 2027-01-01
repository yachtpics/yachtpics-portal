import Link from "next/link";
import { Card, buttonClasses, cx } from "@/components/ui";
import { QUIET_LINK, TOUCH } from "../../[id]/_components/v2/styles";
import GettingStarted from "../../../_components/GettingStarted";
import LayoutSwitch from "../../../_components/LayoutSwitch";
import NewLayoutNote from "../../../_components/NewLayoutNote";
import YouTubeNotice from "../../../_components/YouTubeNotice";
import type { LayoutChoice } from "@/lib/layoutV2/server";
import PlanNudgeBanner from "../PlanNudgeBanner";
import ShowBanner from "../ShowBanner";
import BoatList from "./BoatList";
import JustDelivered from "./JustDelivered";
import PreviewStrip from "./PreviewStrip";
import RecentStrip from "./RecentStrip";
import type { MyListingsData } from "./types";

const COLUMNS = ["", "grid-cols-1", "grid-cols-2", "grid-cols-3"];

/**
 * My Listings, new layout: what's coming to market, then the title and the
 * broker's own boats: the boat just delivered,
 * three numbers, then every boat with its two everyday buttons in words.
 */
export default function MyListingsV2({ data, preview, offer, note, youtubeLastDay, showParam }: { data: MyListingsData; /** The way back to the previous layout, for whoever may take it. */ offer: LayoutChoice["offer"]; /** Say that the layout is new. */ note: boolean; /** Names the day in the YouTube notice. null = no notice. */ youtubeLastDay: string | null; /** An admin is looking: the strip to the other layout. */ preview: boolean; showParam?: string }) {
  const { isAssistant, boats, recent, gettingStarted, delivered, numbers, freeReels, counters, nudges, show } = data;
  const deliveredBoat = delivered ? boats.find((b) => b.id === delivered.boatId) : undefined;

  return (
    <div className="px-4 sm:px-6 py-8 max-w-5xl mx-auto">
      {preview && <PreviewStrip />}
      <NewLayoutNote show={note} className="mb-5" />
      <YouTubeNotice lastDay={youtubeLastDay} className="mb-5" />

      {(nudges.length > 0 || show) && (
        <div className="mb-2 [&>*]:mb-3">
          {nudges.map((n) => (
            <PlanNudgeBanner key={n.brokerId} brokerId={n.brokerId} message={n.message} suggestedName={n.suggestedName} assistantFor={n.firstName} />
          ))}
          {show && <ShowBanner showKey={show.key} showShort={show.short} marked={show.marked} highlight={showParam === show.key} />}
        </div>
      )}

      {/* Other brokers' boats sit ABOVE the "My Listings" title, so nobody takes
          them for their own (Charlie, Dec 29). */}
      <RecentStrip boats={recent} className="" />

      <div className={cx("flex flex-wrap items-center justify-between gap-x-4 gap-y-3", recent.length > 0 && "mt-8")}>
        <h1 className="text-3xl sm:text-4xl font-light tracking-tight text-ink-950">{isAssistant ? "Listings" : "My Listings"}</h1>
        <Link href="/dashboard/listings/new" className={buttonClasses("strong", "md", TOUCH)}>+ New Listing</Link>
      </div>

      {(freeReels || counters.length > 0) && (
        <div className="mt-2 space-y-1 text-sm text-ink-600">
          {freeReels && (
            <p>
              You have {freeReels.count} free reel{freeReels.count === 1 ? "" : "s"} waiting. Two are included with every boat.{" "}
              <Link href={`/dashboard/listings/${freeReels.firstListingId}/reel`} className={`${QUIET_LINK} whitespace-nowrap underline`}>Make one &rarr;</Link>
            </p>
          )}
          {counters.map((c) => <p key={c.brokerId}>{c.text}</p>)}
        </div>
      )}

      {(gettingStarted?.setUpSteps || gettingStarted?.trial) && (
        <div className="mt-5 space-y-4 [&>*]:mb-0"><GettingStarted {...gettingStarted} quiet /></div>
      )}

      {delivered && deliveredBoat && <JustDelivered boat={deliveredBoat} on={delivered.on} />}

      {numbers.length > 0 && (
        <div className={cx("mt-4 grid gap-2 sm:gap-3", COLUMNS[numbers.length])}>
          {numbers.map((n) => (
            <Card key={n.label} className="px-3 py-3 sm:px-5 sm:py-4">
              <p className="text-2xl sm:text-3xl font-light tabular-nums text-ink-950">{n.value.toLocaleString("en-US")}</p>
              <p className="mt-0.5 text-xs sm:text-sm text-ink-600">{n.label}</p>
            </Card>
          ))}
        </div>
      )}

      {boats.length === 0 ? (
        <Card className="mt-8 px-6 py-16 text-center text-sm text-ink-600">
          <p className="font-semibold text-ink-900">No listings yet.</p>
          <p className="mt-1">
            {isAssistant
              ? "Listings will appear here once a broker you assist has active listings."
              : "Click \u201c+ New Listing\u201d to upload your own photos, or listings will appear here after a YachtPics shoot."}
          </p>
        </Card>
      ) : (
        <BoatList boats={boats} />
      )}

      <div className="mt-10 flex flex-wrap gap-x-6 border-t border-hairline pt-4 sm:pt-6">
        <Link href="/dashboard/news" className={QUIET_LINK}>Latest in yachting &rarr;</Link>
        <Link href="/dashboard/tips" className={QUIET_LINK}>Tips &rarr;</Link>
      </div>
      <LayoutSwitch offer={offer} />
    </div>
  );
}
