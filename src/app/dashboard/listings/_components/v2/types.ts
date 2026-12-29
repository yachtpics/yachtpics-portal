import type { GettingStartedState } from "@/lib/gettingStarted";
import type { RowListing } from "../useListingRow";

/** One boat on the new My Listings: what the page read, plus what the row says about it. */
export type Boat = RowListing & {
  model?: string | null;
  broker_id?: string | null;
  cover: { url: string; fit: "fit" | "fill" } | null;
  /** Visible photos: the ones a download gives. null = the count couldn't be read. */
  photos: number | null;
  videos: { id: string; filename: string | null }[];
  note: BoatNote | null;
  /** "Seen 214 times in 30 days". Left out while the viewer isn't shown it (src/lib/exposure/config.ts). */
  seen?: string;
  /** Belongs to someone other than the viewer: say whose. */
  showBroker: boolean;
  isCoBroker: boolean;
  /** No plan and no first-send window: sending and sharing are off. */
  locked: boolean;
  /** Short names of the current boat shows it is marked for. */
  shows: string[];
};

export type BoatNote = { text: string; good: boolean };

export type RecentBoat = { id: string; name: string; subtitle: string; location: string; coverUrl: string | null };

export type MyListingsData = {
  isAssistant: boolean;
  boats: Boat[];
  recent: RecentBoat[];
  /** Set-up steps and the mid-trial card. null = not for this viewer. */
  gettingStarted: GettingStartedState | null;
  /** The newest delivery of the last three weeks, and the day it went out ("December 18"). */
  delivered: { boatId: string; on: string } | null;
  numbers: { value: number; label: string }[];
  freeReels: { count: number; firstListingId: string } | null;
  counters: { brokerId: string; text: string }[];
  nudges: { brokerId: string; firstName: string | null; message: string; suggestedName: string }[];
  show: { key: string; short: string; marked: number } | null;
};
