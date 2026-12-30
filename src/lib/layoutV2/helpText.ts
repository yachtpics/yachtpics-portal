/*
 * The Help text for the new layout, as changes to today's: the `sections` and
 * `quickRef` arrays in the two Help pages stay as they are, and these are laid
 * over them once both flags in config.ts are true (helpForLayoutV2 in server.ts). scripts/build_user_guide.py
 * reads the four HELP_ lists below for the PDF guide, by the same flags.
 * Keep ONE ROW PER LINE, in plain double-quoted strings: the script reads lines.
 *
 * When the previous layout is retired, write these into the arrays and delete
 * this file. scripts/layout_v2_check.ts fails if a row no longer finds its text.
 */

/** [section number, today's words, the new words]. The words appear exactly once in that section. */
export const HELP_EDITS: string[][] = [
  ["01", "with your newest boat spotlighted at the top.", "with the boats YachtPics just photographed along the top, and your newest delivery ready to download right under them."],
  ["01", "On a phone, the tabs along the bottom take you to Home, Listings, Recently Photographed and your Profile. Everything else, such as Help, Tips, News and Billing, is under More.", "On a phone, the tabs along the bottom take you to Listings, Recently Photographed and your Profile. Everything else, such as Website, Billing, News, Tips and Help, is under More."],
  ["03", "Click any listing to open it.", "Click any listing to open it. Four links near the top jump down the page: Photos and video, Send to a client, Advertise, and More for this boat."],
  ["03", "Drag and drop photos to reorder them.", "The page starts with your first photos; click Show all to see the rest, or pick an area (Salon, Cockpit…) above them. Drag and drop photos to reorder them."],
  ["03", "Click 'Sort to standard order' to rewrite", "Click Manage photos, then Sort to standard order, to rewrite"],
  ["03", "On a phone, the replace, download, hide and delete buttons sit in a small row under each photo, so nothing covers the picture. The ★ and the drag handle stay in the photo's top corners.", "On a phone or tablet, tap the menu button (three dots) under a photo to download it, make it the cover, hide it, replace it or delete it. The drag handle stays in the photo's top corner."],
  ["03", "(on a phone, use the row under it), click the Replace icon (two circling arrows)", "and click the Replace icon (two circling arrows), or on a phone tap the three dots under it, then Replace,"],
  ["03", "Download All: in Chrome or Edge on a computer,", "Download photos (the gold button at the top of the listing): in Chrome or Edge on a computer,"],
  ["03", "Click \"or as a .zip\" next to Download All. In Safari, Firefox and on phones, Download All is always a zip;", "Click \"or as a .zip\" under Download photos. In Safari, Firefox and on phones, Download photos always makes a zip;"],
  ["03", "Size: pick it in the menu next to Download All (or next to Download in Select mode).", "Size: pick it under Download photos (or next to Download in Select mode)."],
  ["03", "The Photos button on each My Listings row downloads at that same size.", "Download photos on each My Listings row uses that same size."],
  ["03", "Tap From files / zip (next to Add Photos).", "Tap Manage photos, then Add from files or a zip."],
  ["04", "Open any listing and scroll to the Videos section below your photos.", "To download a video, open the listing and click Download video at the top. Photos and videos download separately, and each video has its own button. To add or manage videos, use the Video card below the photos."],
  ["04", "Click Upload MP4 and select", "Click Upload a video and select"],
  ["04", "Use 'Hide from slideshow' on the video to keep it", "Click the three dots on the video, then Hide from slideshow, to keep it"],
  ["04", "Copy link copies it to paste anywhere.", "Copy YouTube link copies it to paste anywhere."],
  ["04", "use Download on a computer.", "use Download video on a computer."],
  ["04", "To remove a video, click Delete on its card.", "To remove a video, click the three dots on it, then Delete video."],
  ["05", "Open any listing and scroll to the Listing Documents section.", "Open any listing and find the Documents card below the photos."],
  ["05", "Click Upload PDF to add", "Click Upload a PDF to add"],
  ["05", "To remove one, click Delete on its card.", "To remove one, click the three dots beside it, then Delete document."],
  ["06", "and tap the ★ on your best shot to make it the cover.", "and make your best shot the cover (the ★ on the photo; on a phone, the three dots under it, then Set as cover photo)."],
  ["06", "In the Client Slideshow section, click Create Slideshow to publish.", "Under Send to a client, click Publish slideshow."],
  ["06", "Or copy the link / share the QR code.", "Or use Copy link, Text or Email beside it. The QR code is under More for this boat."],
  ["06", "Every send is logged under Sent History with the date and recipient, and the view count shows how many times clients opened it. If an email can't be delivered, Sent History marks it", "Who has looked shows your latest sends and whether each client opened it. Every send is listed under All sends with the date and recipient. If an email can't be delivered, All sends marks it"],
  ["09", "every listing has a 'Share with brokerage' button near the top.", "every listing has a Share with brokerage switch under More for this boat."],
  ["09", "Once shared the button reads 'Shared with brokerage'. Click it again to stop sharing.", "Switch it off to stop sharing."],
  ["10", "Cover photo: tap the ★ on a photo to make it the cover", "Cover photo: click the ★ on a photo (on a phone, the three dots under it, then Set as cover photo) to make it the cover"],
  ["10", "Flyer cover: next to the photos, switch between Fit (show all) and Fill (crop) to control how that cover sits on your spec sheet — Fit shows the whole photo, Fill fills the space edge-to-edge.", "Spec sheet cover: click Manage photos and pick how that cover sits on your spec sheet. Whole photo shows all of it; Fill (may crop) fills the space edge-to-edge."],
  ["10", "open a listing and click Spec Sheet for", "open a listing and click Spec sheet, under her name, for"],
  ["10", "Social Post: click Social Post to turn", "Social Post: under Advertise, click Make a post to turn"],
  ["10", "Reel: click Reel to turn", "Reel: under Advertise, click Make a reel to turn"],
  ["10", "Carousel: click Carousel to turn", "Carousel: under Advertise, click Make a carousel to turn"],
  ["10", "Listing film: click Listing film to turn", "Listing film: under Advertise, click Make a film to turn"],
  ["10", "The Label photos button does the same", "Manage photos, then Label photos, does the same"],
  ["10", "Ready for this boat: the strip under the listing title shows what's ready for her (two included reels, the slideshow, her Seller Report and dock card) with a button for each.", "Advertise: every listing has a card for each way to post her, such as Reel, Carousel, Listing film, Social Post and the Reel Service. The Reel card says how many reels are included."],
  ["10", "The For your listing tile in Ready for this boat then has Copy link, and, on boats YachtPics photographed, Copy description line:", "Copy YouTube link is then under More for this boat (or under the video itself). On boats YachtPics photographed, Description line is there too:"],
  ["10", "it gets its own QR code.", "it gets its own QR code, under More for this boat."],
  ["13", "Open the listing to see all inquiries and mark them contacted as you follow up.", "Open the listing and find Inquiries under Send to a client; mark them contacted as you follow up. My Listings shows how many are new."],
  ["13", "and Sent History shows exactly how many times.", "and All sends shows exactly how many times."],
  ["13", "Engagement (on every listing) shows", "Engagement (on every listing, under Send to a client) shows"],
  ["13", "the button in the Engagement panel opens", "the button beside your latest sends, under Send to a client, opens"],
  ["14", "a Boat shows card appears near the top of each listing,", "a Boat shows card appears at the bottom of each listing,"],
  ["14", "My Listings → listing → Client Slideshow → Dock card,", "My Listings → listing → More for this boat → Dock card,"],
  ["16", "click Add Reel Service in the Reel Service card (or", "click Add Reel Service in the Reel Service card under Advertise (or"],
  ["17", "A rotating strip of featured boats also appears on your dashboard — tap it to open the full showcase gallery.", "The newest ones also run along the top of My Listings. Tap one, or See all, to open the full showcase gallery."],
  ["17", "Open the listing and check 'Keep this a pocket listing' to hide it", "Open the listing and tick Pocket listing, under More for this boat, to hide it"],
];

/** [section number, a step added at its end]. */
export const HELP_ADDED_STEPS: string[][] = [
  ["01", "The menu is in three parts: Your boats, Your office, and You."],
  ["01", "Prefer the way it was? At the bottom of My Listings or any listing, click Switch back to return to the previous layout. We remember your choice, and Try the new layout in the same place brings you forward again. You can switch back through February 25, 2027. A note at the top of My Listings explains the change."],
  ["03", "On My Listings, every boat has Download photos and Send on her row. More holds the rest: the slideshow link, her videos, and marking her active, archived or sold. Use All, Active, Sold and Archived, or the search box, to find a boat."],
];

/** [the quick-reference task, its new place]. */
export const HELP_QUICK_EDITS: string[][] = [
  ["Publish a slideshow", "My Listings → listing → Send to a client → Publish slideshow"],
  ["Share a listing with a client", "My Listings → listing → Send to a client → Send to Client"],
  ["Send a listing to several clients at once", "My Listings → listing → Send to a client → Send to Client → Add another client"],
  ["Send a new boat's slideshow without a plan", "My Listings → listing → Send to a client → Send to Client (for 7 days after YachtPics delivers her)"],
  ["Quickly send a listing to a client", "My Listings → Send on the boat's row"],
  ["Download all photos for a listing", "My Listings → Download photos on the boat's row (uses the size you last picked; Web & MLS unless you chose another)"],
  ["View who opened your slideshow", "My Listings → listing → Send to a client → Who has looked, or All sends"],
  ["Put photos in the standard walk-through order", "My Listings → listing → Manage photos → Sort to standard order"],
  ["Hide a photo from clients", "My Listings → listing → eye icon on photo (on a phone, the three dots under it)"],
  ["Replace a photo but keep its spot and category", "My Listings → listing → Replace icon on the photo (on a phone, the three dots under it)"],
  ["Download web-size (2048px) or social-size (1080px) photos", "My Listings → listing → Size, under Download photos"],
  ["Download photos without a zip", "My Listings → listing → Download photos (Chrome or Edge on a computer saves straight into a folder)"],
  ["Download all photos as one zip", "My Listings → listing → \"or as a .zip\" under Download photos"],
  ["Upload a video", "My Listings → listing → Video → Upload a video"],
  ["Fix a video that plays with a black picture", "Export it as H.264, then delete it and upload it again"],
  ["Upload a brochure or PDF", "My Listings → listing → Documents → Upload a PDF"],
  ["Set the cover photo", "My Listings → listing → ★ on a photo (on a phone, the three dots under it)"],
  ["Change how the cover fits the spec sheet", "My Listings → listing → Manage photos → Spec sheet cover"],
  ["Make a branded spec sheet", "My Listings → listing → Spec sheet"],
  ["Create a social post", "My Listings → listing → Advertise → Make a post"],
  ["Make a reel or film from the photos", "My Listings → listing → Advertise → Make a reel"],
  ["Make a swipeable carousel for Instagram", "My Listings → listing → Advertise → Make a carousel"],
  ["Make a wide listing film for YouTube", "My Listings → listing → Advertise → Make a film"],
  ["Label photos automatically", "My Listings → listing → Manage photos → Label photos"],
  ["Draft a description", "My Listings → listing → Edit details → Draft with AI"],
  ["Add a 360° tour or deck plan", "My Listings → listing → Edit details → Virtual tour & deck plan"],
  ["Add a YouTube link to a listing", "My Listings → listing → Edit details → YouTube video link"],
  ["Copy a photo credit line (boats YachtPics photographed)", "My Listings → listing → More for this boat → Description line → Copy line"],
  ["See who's looking and at what", "My Listings → listing → Send to a client → Engagement"],
  ["Make a report for the owner", "My Listings → listing → Send to a client → Seller Report"],
  ["Hide a video from the slideshow", "My Listings → listing → the video's three dots → Hide from slideshow"],
  ["Copy a video's YouTube link", "My Listings → listing → video → Copy YouTube link"],
  ["See buyer inquiries", "My Listings → listing → Send to a client → Inquiries"],
  ["Share a boat with your whole brokerage", "My Listings → listing → More for this boat → Share with brokerage"],
  ["Print an everyday dock card", "My Listings → listing → More for this boat → Dock card (5×7 or Letter)"],
  ["Keep a boat out of the showcase and off yachtpics.com", "My Listings → listing → More for this boat → Pocket listing"],
];

/** Quick-reference rows added at the end. */
export const HELP_QUICK_ADDED: string[][] = [
  ["Download a video", "My Listings → listing → Download video (or More on the boat's row)"],
  ["Mark a boat active, archived or sold", "My Listings → More on the boat's row"],
  ["Go back to the previous layout", "Bottom of My Listings or any listing → Switch back (through February 25)"],
];

/** The same for the brokerage admin guide (not in the PDF). */
export const BROKERAGE_HELP_EDITS: string[][] = [
  ["04", "open it → Edit → set Status to", "open it → Edit details → set Status to"],
  ["07", "use the Share with brokerage toggle near the top of the listing.", "use the Share with brokerage switch under More for this boat."],
];
export const BROKERAGE_HELP_QUICK_EDITS: string[][] = [
  ["Share a boat with your brokers", "Open the boat → More for this boat → Share with brokerage"],
  ["Un-share a boat", "Open the boat → More for this boat → turn off Share with brokerage"],
  ["Change a broker's boat (details, photos, videos)", "My Listings → open the boat → Edit details, or add photos and videos on the page"],
  ["Retire an old boat", "My Listings → More on the boat's row → Mark as sold or Mark as archived"],
];

type Section = { num: string; steps: string[] };

export function editSections<S extends Section>(sections: S[], edits: string[][], added: string[][] = []): S[] {
  return sections.map((s) => ({
    ...s,
    steps: s.steps
      .map((step) => edits.filter((e) => e[0] === s.num).reduce((text, e) => text.replace(e[1], () => e[2]), step))
      .concat(added.filter((a) => a[0] === s.num).map((a) => a[1])),
  }));
}

export function editQuickRef(rows: string[][], edits: string[][], added: string[][] = []): string[][] {
  return rows.map((r) => edits.find((e) => e[0] === r[0]) ?? r).concat(added);
}
