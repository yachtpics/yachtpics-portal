/**
 * Charlie's shooting/viewing order for a boat — the sequence he's used on the
 * Juicebox slideshows for years, which is why they all read the same.
 *
 * This is NOT the same list as PHOTO_CATEGORIES: that one is alphabetical
 * because it's a picker. This one is the narrative order — outside and up top
 * first, then down through the machinery, then forward through the living
 * spaces, ending on the master.
 *
 * Categories he named explicitly are the spine; the rest are slotted next to
 * their nearest sibling. Anything not listed here sorts to the end (just before
 * "Other"), so a new category never silently lands in the middle of the story.
 */
export const CANONICAL_PHOTO_ORDER: string[] = [
  // Exterior + upper decks
  "Profiles",
  "Profiles Running",
  // Aerials sit with the exterior beauty shots rather than off on their own —
  // a buyer scrolling wants the boat from the air right after the profiles.
  "Aerial",
  "Tower",
  // Hard tops on center consoles and express boats sit with the tower shots.
  "Hard Top",
  "Flybridge",
  "Enclosed Flybridge",
  "Enclosed Flybridge Aft Deck",
  // The open deck behind the bridge on larger motor yachts (Charlie, Dec 22).
  "Bridge Deck",
  "Bridge Deck Aft",
  "Command Deck",
  "Skylounge",
  "Skylounge Aft Deck",
  "Skylounge Day Head",
  "Sun Deck",
  "Sunbed",
  "Bow",
  "Foredeck",
  "Stern",
  "Port",
  "Starboard",
  "Swim Platform",
  "Beach Club",
  "Cockpit",
  // Seating rides with the cockpit shots — on the center consoles it's bow and
  // cockpit seating, which a buyer reads as part of the same walk around deck.
  "Seating",
  // Rod lockers and tackle centers, shown with the cockpit they serve (Charlie, Dec 23).
  "Rod & Tackle Storage",
  "Aft Deck",

  // Machinery — early, per Charlie's order
  "Engine Room",
  // Twin-engine-room boats (big sportfish and up) shoot each side separately.
  "Port Engine Room",
  "Starboard Engine Room",
  "Engines",
  "Engine",
  "Generator Room",
  "Mechanical Room",
  "Machinery Room",
  "Forward Machinery Space",
  "Electrical Room",
  "Electrical Panel",
  "Lazarette",

  // Living spaces
  "Salon",
  "Day Head",
  "Galley",
  "Dinette",
  "Dinette/Guest Berth",
  "Dining",
  "Pantry",
  "Foyer",
  "Main Deck Foyer",
  "Pilothouse",
  "Wheelhouse",
  "Helm",
  "Second Steering Station",
  "Console",
  "Navigation Station",
  // Helm electronics (displays, radar, autopilot) sit with the helm shots.
  "Electronics",
  "Companionway",
  "Lower Companionway",
  "Lower Foyer",
  "Port Passageway",
  "Starboard Passageway",
  "Cabin",
  "Aft Cabin",
  "Aft Berth",

  // Guest accommodation — each stateroom followed by its own head
  "Forward Cabin",
  "Forward Stateroom",
  "Forward Stateroom Head",
  "Guest Stateroom",
  "Guest Stateroom Head",
  "Port Guest Stateroom",
  "Port Guest Stateroom Head",
  "Starboard Guest Stateroom",
  "Starboard Guest Stateroom Head",
  "Fwd Port Guest Stateroom",
  "Fwd Port Guest Stateroom Head",
  "Fwd Starboard Guest Stateroom",
  "Fwd Starboard Guest Stateroom Head",
  "Mid Port Guest Stateroom",
  "Mid Port Guest Stateroom Head",
  "Mid Starboard Guest Stateroom",
  "Mid Starboard Guest Stateroom Head",
  "Aft Port Guest Stateroom",
  "Aft Port Guest Stateroom Head",
  "Aft Starboard Guest Stateroom",
  "Aft Starboard Guest Stateroom Head",
  "VIP Stateroom",
  "VIP Stateroom Head",
  "On Deck Master Stateroom",
  "On Deck Master Stateroom Head",
  "Master Stateroom",
  "Master Stateroom Head",
  // The plain names the AI labels use (src/lib/aiPhotoLabels.ts) — a photo
  // can't show which cabin or bathroom it is, so they follow the named ones.
  "Stateroom",
  "Head",

  // Crew + service
  "Laundry",
  "Crew",
  "Crew Stateroom",
  "Crew Stateroom Head",
  "Captain's Stateroom",
  "Captain's Stateroom Head",

  // The boat under her canvas and covers: after the walk-through (Charlie, Dec 23).
  "Covers",

  // Always last — the uncategorised bucket never interrupts the story.
  "Other",
];

const RANK = new Map(CANONICAL_PHOTO_ORDER.map((c, i) => [c.toLowerCase(), i]));
// Unlisted categories land after everything known but before "Other".
const UNKNOWN_RANK = CANONICAL_PHOTO_ORDER.length - 1.5;

export function categoryRank(category: string | null | undefined): number {
  if (!category) return UNKNOWN_RANK;
  const hit = RANK.get(category.trim().toLowerCase());
  return hit === undefined ? UNKNOWN_RANK : hit;
}

export type OrderablePhoto = {
  id: string;
  category?: string | null;
  display_order?: number | null;
  filename?: string | null;
};

// Numeric-aware, so "engine_room_2" sorts before "engine_room_10".
const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/**
 * Order a boat's photos.
 *
 * `manual` = the listing has been hand-sorted, so Charlie's drag order wins
 * outright and we don't touch it. Otherwise we fall back to the canonical
 * category order, keeping the existing display_order *within* each category so
 * any partial hand-sorting still counts for something.
 *
 * `byFilename` = the "Sort to standard order" button: within each category,
 * order by filename (numeric-aware) instead of the existing display_order, so a
 * re-uploaded "engine_room_01" lands first in Engine Room rather than staying
 * at the end where it was uploaded.
 *
 * The hero (starred) photo always opens the show — it's a deliberate pick.
 */
export function orderPhotos<T extends OrderablePhoto>(
  photos: T[],
  opts: { manual: boolean; heroId?: string | null; byFilename?: boolean }
): T[] {
  const out = [...photos];

  if (opts.manual) {
    out.sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0));
  } else {
    out.sort((a, b) => {
      const ra = categoryRank(a.category);
      const rb = categoryRank(b.category);
      if (ra !== rb) return ra - rb;
      if (opts.byFilename) {
        const n = byName.compare(a.filename ?? "", b.filename ?? "");
        if (n !== 0) return n;
      }
      return (a.display_order ?? 0) - (b.display_order ?? 0);
    });
  }

  if (opts.heroId) {
    const i = out.findIndex((p) => p.id === opts.heroId);
    if (i > 0) out.unshift(out.splice(i, 1)[0]);
  }
  return out;
}
