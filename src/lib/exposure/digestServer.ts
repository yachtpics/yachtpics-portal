import type { SupabaseClient } from "@supabase/supabase-js";
import { dayKeyET } from "@/lib/datetime";
import { readDemoAccountRows } from "@/lib/demoServer";
import { emailCoverImage } from "@/lib/emailCoverImage";
import { newEmailLogId, trackEmailHtml } from "@/lib/emailTracking";
import { logEmail } from "@/lib/logEmail";
import { OWNER_EMAIL } from "@/lib/ownerNotice";
import { loadSiteGates } from "@/lib/photoCreditServer";
import { signDerivatives } from "@/lib/photoDerivatives";
import { orderPhotos } from "@/lib/photoOrder";
import { sendResendBatch, type BatchEmail } from "@/lib/sendEmailBatch";
import { weeklyUnsubscribeHeaders } from "@/lib/unsubscribe";
import {
  DIGEST_MIN_BOATS, DIGEST_TEST_TYPE, digestEmailType, digestHtml, digestLabel, digestSubject, digestUrl, mayBeInDigest,
  nextSendDay, selectDigestBoats, tooFewNote, type DigestBoat, type DigestCandidate, type DigestImage,
} from "./digest";
import { isMissingTable, readAll } from "./readAll";

/**
 * The weekly "Just photographed" email — SERVER ONLY (service client).
 * Wednesday: buildIssue. An admin: approveIssue. Thursday 8 AM Eastern:
 * sendIssue, which sends an approved issue once and marks any other skipped.
 */

const FROM = "Charlie & Samantha at YachtPics <hello@yachtpics.com>";
const TABLE = "broker_digest_issues";

export type IssueStatus = "ready" | "approved" | "sending" | "sent" | "skipped" | "failed";
export type DigestIssue = {
  send_on: string;
  status: IssueStatus;
  boats: DigestBoat[];
  note: string | null;
  built_at: string;
  approved_at: string | null;
  sent_at: string | null;
  sent_count: number | null;
  failed_count: number | null;
};
const COLS = "send_on, status, boats, note, built_at, approved_at, sent_at, sent_count, failed_count";

type Photo = { id: string; storage_path: string; storage_backend: string | null; category: string | null; filename: string | null; display_order: number | null; derivatives_at: string | null };
type ListingRow = {
  id: string; broker_id: string | null; vessel_name: string | null; year: number | null; make: string | null; model: string | null; length_ft: number | string | null;
  photographed_at: string | null; status: string | null; in_showcase: boolean | null; showcase_opt_out: boolean | null;
  publish_to_site: boolean | null; site_page: string | null; site_slug: string | null; published_at: string | null;
  hero_photo_id: string | null; photo_order_manual: boolean | null;
};
export type DigestPool = {
  candidates: DigestCandidate[];
  demoBrokerIds: string[];
  /** Per boat: the YachtPics photos she may be shown with, and how to choose. */
  photoRules: Record<string, { ours: string[]; manual: boolean; heroId: string | null }>;
};

/**
 * Every boat on Recently Photographed right now: the page's own list
 * (showcase_listings), each one checked again against the boat herself. Throws
 * when anything can't be read, so a boat is never included on a guess.
 */
export async function loadDigestPool(svc: SupabaseClient): Promise<DigestPool> {
  const { data, error } = await svc.rpc("showcase_listings");
  if (error) throw new Error(`Recently Photographed couldn't be read: ${error.message}`);
  const shown = (data ?? []) as { listing_id: string; broker_name: string | null; brokerage_name: string | null }[];
  if (shown.length === 0) {
    const { count, error: e2 } = await svc.from("listings").select("id", { count: "exact", head: true })
      .eq("in_showcase", true).eq("status", "active").eq("showcase_opt_out", false);
    if (e2 || count) throw new Error("Recently Photographed came back empty although boats are switched on for it. The showcase_listings function may not answer the server.");
    return { candidates: [], demoBrokerIds: [], photoRules: {} };
  }
  const ids = shown.map((r) => r.listing_id);
  const [demo, gates, rows] = await Promise.all([
    readDemoAccountRows(svc),
    loadSiteGates(svc, ids),
    (async () => {
      let all: ListingRow[] = [];
      for (let i = 0; i < ids.length; i += 100) {
        const r = await svc.from("listings")
          .select("id, broker_id, vessel_name, year, make, model, length_ft, photographed_at, status, in_showcase, showcase_opt_out, publish_to_site, site_page, site_slug, published_at, hero_photo_id, photo_order_manual")
          .in("id", ids.slice(i, i + 100));
        if (r.error) throw new Error(`listings: ${r.error.message}`);
        all = all.concat((r.data ?? []) as ListingRow[]);
      }
      return all;
    })(),
  ]);
  const byId = new Map(shown.map((r) => [r.listing_id, r] as const));
  const photoRules: DigestPool["photoRules"] = {};
  const candidates = rows.map((l): DigestCandidate => {
    const gate = gates[l.id];
    if (!gate || (!gate.ok && gate.why === "unchecked")) throw new Error("Couldn't check who uploaded the photos.");
    const ours = gate.ok ? gate.photoIds : [];
    photoRules[l.id] = { ours, manual: l.photo_order_manual === true, heroId: l.hero_photo_id };
    const onSite = l.publish_to_site === true && l.status === "active" && l.showcase_opt_out !== true && !!l.published_at;
    return {
      listingId: l.id, brokerId: l.broker_id, vesselName: l.vessel_name, year: l.year, make: l.make, model: l.model, lengthFt: l.length_ft,
      addedAt: l.photographed_at, status: l.status, inShowcase: l.in_showcase === true, optedOut: l.showcase_opt_out === true, hasOurPhoto: ours.length > 0,
      broker: byId.get(l.id)?.broker_name ?? null, brokerage: byId.get(l.id)?.brokerage_name ?? null,
      sitePage: onSite ? l.site_page : null, siteSlug: onSite ? l.site_slug : null,
    };
  });
  return { candidates, demoBrokerIds: (demo ?? []).map((d) => d.user_id), photoRules };
}

/** The issue's boats with a picture each. "email": a lasting JPEG (makes one if needed). "page": a short-lived link for an admin's preview. */
async function withImages(svc: SupabaseClient, pool: DigestPool, boats: DigestCandidate[], kind: "email" | "page"): Promise<DigestBoat[]> {
  return Promise.all(boats.map(async (c) => {
    const rule = pool.photoRules[c.listingId];
    const { data, error } = await svc.from("photos")
      .select("id, storage_path, storage_backend, category, filename, display_order, derivatives_at")
      .eq("listing_id", c.listingId).eq("is_visible", true);
    if (error) throw new Error(`photos: ${error.message}`);
    // Her cover when it is ours, else our first photo.
    const cover = orderPhotos(((data ?? []) as Photo[]).filter((p) => rule.ours.indexOf(p.id) >= 0), { manual: rule.manual, heroId: rule.heroId })[0];
    let image: DigestImage | null = null;
    if (cover && kind === "email") image = await emailCoverImage(svc, "broker-digest", c.listingId, cover);
    else if (cover) {
      const url = (await signDerivatives(svc, [cover], 600, 3600)).urls[cover.id];
      image = url ? { url, width: 3, height: 2 } : null;
    }
    return { listingId: c.listingId, label: digestLabel(c), broker: c.broker, brokerage: c.brokerage, url: digestUrl(c), image };
  }));
}

// ── issues ──────────────────────────────────────────────────────────────────

/** The latest issues, newest first. null = the table isn't there yet (migration 20261229b). */
export async function readIssues(svc: SupabaseClient, limit = 12): Promise<DigestIssue[] | null> {
  const { data, error } = await svc.from(TABLE).select(COLS).order("send_on", { ascending: false }).limit(limit);
  if (error) {
    if (isMissingTable(error)) return null;
    throw new Error(error.message);
  }
  return (data ?? []) as DigestIssue[];
}

/** Every boat that has been in an issue that went out, or started to. */
async function sentBoatIds(svc: SupabaseClient): Promise<string[]> {
  const rows = await readAll<{ boats: DigestBoat[] | null }>(TABLE, (a, b) =>
    svc.from(TABLE).select("boats").in("status", ["sending", "sent"]).order("send_on").range(a, b));
  return rows.reduce((all: string[], r) => all.concat((r.boats ?? []).map((x) => x.listingId)), []);
}

/** What an issue built right now would hold. Writes nothing. */
export async function previewIssue(svc: SupabaseClient, kind: "email" | "page", now = new Date()): Promise<DigestBoat[]> {
  const [pool, alreadySent] = await Promise.all([
    loadDigestPool(svc),
    sentBoatIds(svc).catch((e) => { if (isMissingTable(e)) return [] as string[]; throw e; }),
  ]);
  return withImages(svc, pool, selectDigestBoats(pool.candidates, { today: dayKeyET(now), demoBrokerIds: pool.demoBrokerIds, alreadySent }), kind);
}

export type DigestRun = { ok: boolean; result: string; sendOn: string; boats?: number; sent?: number; failed?: number };

/** Builds the issue for `sendOn`, once. */
export async function buildIssue(svc: SupabaseClient, sendOn: string, now = new Date()): Promise<DigestRun> {
  const { data: there, error: readError } = await svc.from(TABLE).select("send_on").eq("send_on", sendOn).maybeSingle();
  if (readError) throw new Error(readError.message);
  if (there) return { ok: true, result: "already built", sendOn };
  const boats = await previewIssue(svc, "email", now);
  const enough = boats.length >= DIGEST_MIN_BOATS;
  const { error } = await svc.from(TABLE).insert({
    send_on: sendOn, status: enough ? "ready" : "skipped", boats, note: enough ? null : tooFewNote(boats.length), built_at: now.toISOString(),
  });
  // Another run got there first: its issue stands.
  if (error && error.code !== "23505") throw new Error(error.message);
  return { ok: true, result: error ? "already built" : enough ? "ready for approval" : "skipped: too few boats", sendOn, boats: boats.length };
}

/** Approve, or take the approval back. False when the issue is no longer waiting (sent, skipped, or its time has passed). */
export async function approveIssue(svc: SupabaseClient, sendOn: string, on: boolean, userId: string, now = new Date()): Promise<boolean> {
  if (sendOn !== nextSendDay(now)) return false;
  const { data, error } = await svc.from(TABLE)
    .update({ status: on ? "approved" : "ready", approved_at: on ? now.toISOString() : null, approved_by: on ? userId : null })
    .eq("send_on", sendOn).eq("status", on ? "ready" : "approved").select("send_on");
  if (error) throw new Error(error.message);
  return (data ?? []).length === 1;
}

type Recipient = { id: string; display_email: string | null; role: string | null; unsubscribe_token: string | null; email_bounced_at: string | null };

/**
 * Every broker and assistant who hasn't unsubscribed, from this email
 * (digest_opt_out, its own unsubscribe) or from Portal emails altogether
 * (email_opt_out), without the sample accounts and addresses that bounce.
 */
export async function digestRecipients(svc: SupabaseClient): Promise<Recipient[]> {
  const [rows, demo] = await Promise.all([
    readAll<Recipient>("profiles", (a, b) =>
      svc.from("profiles").select("id, display_email, role, unsubscribe_token, email_bounced_at")
        .in("role", ["broker", "assistant"]).eq("email_opt_out", false).eq("digest_opt_out", false).order("id").range(a, b)),
    readDemoAccountRows(svc),
  ]);
  const demoIds = (demo ?? []).map((d) => d.user_id);
  return rows.filter((r) => !!r.display_email && !!r.unsubscribe_token && !r.email_bounced_at && demoIds.indexOf(r.id) < 0);
}

/** Thursday 8 AM Eastern. Sends `sendOn`'s issue if it was approved; otherwise marks it skipped. Never both, never twice. */
export async function sendIssue(svc: SupabaseClient, sendOn: string, now = new Date()): Promise<DigestRun> {
  const move = async (from: IssueStatus, patch: Record<string, unknown>): Promise<DigestIssue | null> => {
    const { data, error } = await svc.from(TABLE).update(patch).eq("send_on", sendOn).eq("status", from).select(COLS);
    if (error) throw new Error(error.message);
    return ((data ?? []) as DigestIssue[])[0] ?? null;
  };
  // Claimed in one step: of two runs at once, only one gets the issue.
  const issue = await move("approved", { status: "sending" });
  if (!issue) {
    const skipped = await move("ready", { status: "skipped", note: "Not approved by Thursday 8:00 AM Eastern, so it was not sent." });
    return { ok: true, result: skipped ? "skipped: not approved" : "nothing to send", sendOn };
  }
  const stop = async (note: string): Promise<DigestRun> => {
    await move("sending", { status: "skipped", note });
    return { ok: false, result: `skipped: ${note}`, sendOn };
  };

  let boats: DigestBoat[];
  let to: Recipient[];
  try {
    // A broker may have made her a pocket listing since Wednesday: only boats still on the page go.
    const pool = await loadDigestPool(svc);
    const still = pool.candidates.filter((c) => mayBeInDigest(c, pool.demoBrokerIds)).map((c) => c.listingId);
    boats = issue.boats.filter((b) => still.indexOf(b.listingId) >= 0);
    to = await digestRecipients(svc);
  } catch (e) {
    return stop(`The boats or the recipients couldn't be checked (${e instanceof Error ? e.message : String(e)}). Nothing was sent.`);
  }
  if (boats.length < DIGEST_MIN_BOATS) return stop("Too few of its boats are still on Recently Photographed. Nothing was sent.");
  if (to.length === 0) return stop("Nobody to send it to.");

  const subject = digestSubject(boats.length);
  const logIds = to.map(() => newEmailLogId());
  const messages: BatchEmail[] = to.map((r, i) => ({
    from: FROM, to: r.display_email as string, subject,
    html: trackEmailHtml(digestHtml(boats, { unsubToken: r.unsubscribe_token as string }), logIds[i]),
    headers: weeklyUnsubscribeHeaders(r.unsubscribe_token as string),
  }));
  const results = await sendResendBatch(messages);
  const sent = results.filter((r) => r?.ok).length;
  const failed = to.length - sent;
  await move("sending", {
    status: sent > 0 ? "sent" : "failed", boats, sent_at: now.toISOString(), sent_count: sent, failed_count: failed,
    note: sent > 0 ? null : `Every email was refused: ${results[0]?.error ?? "unknown error"}`,
  });
  await Promise.all(to.map((r, i) => logEmail({
    id: logIds[i], emailType: digestEmailType(sendOn), recipientEmail: r.display_email as string,
    recipientRole: r.role === "assistant" ? "assistant" : "broker", recipientId: r.id, subject,
    status: results[i]?.ok ? "sent" : "failed", error: results[i]?.ok ? null : results[i]?.error ?? "Send failed",
    sentBy: "cron", metadata: { tracked: true, boats: boats.map((b) => b.listingId) },
  })));
  return { ok: sent > 0, result: sent > 0 ? "sent" : "failed", sendOn, boats: boats.length, sent, failed };
}

/** One copy to the owner and to nobody else, whoever presses the button. Its links aren't counted. */
export async function sendDigestTest(svc: SupabaseClient, boats: DigestBoat[], sentBy: string): Promise<{ ok: boolean; to: string; error?: string }> {
  const { data } = await svc.from("profiles").select("unsubscribe_token").eq("id", sentBy).maybeSingle();
  const token = (data as { unsubscribe_token: string | null } | null)?.unsubscribe_token ?? undefined;
  const subject = `[Test] ${digestSubject(boats.length)}`;
  const [r] = await sendResendBatch([{ from: FROM, to: OWNER_EMAIL, subject, html: digestHtml(boats, { unsubToken: token }) }]);
  await logEmail({ emailType: DIGEST_TEST_TYPE, recipientEmail: OWNER_EMAIL, subject, status: r?.ok ? "sent" : "failed", error: r?.ok ? null : r?.error ?? null, sentBy });
  return r?.ok ? { ok: true, to: OWNER_EMAIL } : { ok: false, to: OWNER_EMAIL, error: r?.error ?? "Send failed" };
}
