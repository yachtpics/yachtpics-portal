"use client";

import { useCallback, useEffect, useState } from "react";
import { youtubeConnectError } from "@/lib/youtube/messages";

/**
 * Profile → Social accounts.
 *
 * Connect a Facebook Page (and the Instagram professional account linked to
 * it) so finished reels can be posted from the portal. The Facebook part
 * renders only when the server says it is open to this viewer (META_APP_ID
 * set, and admin — or brokers once SOCIAL_PUBLISHING_FOR_BROKERS is on).
 *
 * YouTube (Publish panel, Dec 1): a broker's own channels and their office's,
 * with Connect a YouTube channel. Shown only when GET /api/youtube/channels
 * says it is open (src/lib/publish/release.ts, Google set up, migration 20261201);
 * admins connect the YachtPics channels in Admin → YouTube instead, so for
 * them this part stays hidden. The Google review account (src/lib/demo.ts)
 * always has it, and connects one channel at a time.
 */

type Connection = { id: string; page_id: string; page_name: string | null; ig_user_id: string | null; ig_username: string | null; connected_at: string };
type PendingPage = { id: string; name: string; ig_user_id: string | null; ig_username: string | null; connected: boolean };
type YouTubeChannel = { id: string; title: string | null; handle: string | null; thumbnailUrl: string | null; needsReconnect: boolean; scope: "mine" | "office" };
type YouTubeState = { open: boolean; channels: YouTubeChannel[]; error?: string; /** Google review account: a single channel. */ oneAtATime?: boolean };

type State = {
  configured: boolean; allowed: boolean; isAdmin: boolean; missing?: string[];
  connections: Connection[]; pending: PendingPage[] | null; pendingError?: string; error?: string;
};

/** Public Page profile picture (redirects to the image; no token needed for public Pages). */
export function pagePicture(pageId: string) {
  return `https://graph.facebook.com/${encodeURIComponent(pageId)}/picture?type=square&width=80&height=80`;
}

/** Help page entry on where the Portal can post (section id on the Help page). */
const HELP_WHERE_TO_POST = "/dashboard/help#where-can-the-portal-post";

/**
 * The short how-to for a personal Instagram (Charlie's brief, Nov 29): plain,
 * no pressure. Apps can't post to personal Instagram accounts; a free
 * professional account can be posted to once it is linked to the Page.
 */
function PersonalInstagramHowTo() {
  return (
    <details className="mt-3 text-xs text-ink-600">
      <summary className="cursor-pointer font-semibold text-ink-700">Have a personal Instagram?</summary>
      <div className="mt-1.5 space-y-1 leading-relaxed">
        <p>
          Instagram only lets apps post to professional accounts. Switching is free and takes about a minute, and you keep
          your posts and followers.
        </p>
        <ol className="list-decimal ml-4 space-y-0.5">
          <li>In the Instagram app, open your profile, then the menu, then Settings.</li>
          <li>Find Account type and tools, then Switch to professional account.</li>
          <li>Choose Creator or Business, and link it to your Facebook Page when Instagram asks.</li>
          <li>Come back here and click Connect Facebook &amp; Instagram again.</li>
        </ol>
        <p className="text-ink-500">
          Instagram moves these menus now and then; look for the closest match. Rather keep it personal? Share from my
          phone posts it from your phone instead.
        </p>
      </div>
    </details>
  );
}

/** Quiet note under a Page that has no Instagram account linked to it. */
function NoInstagramNote() {
  return (
    <p className="text-xs text-ink-500 mt-1 leading-relaxed">
      No Instagram account is linked to this Page yet. If your Instagram is a personal account, switch it to Creator
      (free, two minutes) and link it to this Page. Then click Connect Facebook &amp; Instagram again.{" "}
      <a href={HELP_WHERE_TO_POST} className="underline hover:text-ink-700">Show me how</a>
    </p>
  );
}

export default function SocialAccounts() {
  const [s, setS] = useState<State | null>(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [picked, setPicked] = useState<string[]>([]);

  const [yt, setYt] = useState<YouTubeState | null>(null);
  const loadYouTube = useCallback(async () => {
    try {
      const res = await fetch("/api/youtube/channels", { cache: "no-store" });
      if (!res.ok) { setYt(null); return; }
      setYt((await res.json()) as YouTubeState);
    } catch {
      setYt(null);
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/social/connections", { cache: "no-store" });
      if (!res.ok) { setS(null); return; }
      const d = (await res.json()) as State;
      setS(d);
      if (d.pending) setPicked(d.pending.filter((p) => !p.connected).slice(0, 1).map((p) => p.id));
    } catch {
      setS(null);
    }
  }, []);

  useEffect(() => {
    void loadYouTube();
    // Back from Google (?youtube=connected / ?youtube_error=<code>).
    const yq = new URLSearchParams(window.location.search);
    if (yq.get("youtube") === "connected") setMsg({ type: "success", text: "YouTube channel connected." });
    const ye = youtubeConnectError(yq.get("youtube_error"));
    if (ye) setMsg({ type: "error", text: ye });
    if (yq.get("youtube") || yq.get("youtube_error")) {
      yq.delete("youtube"); yq.delete("youtube_error");
      const rest = yq.toString();
      window.history.replaceState(null, "", window.location.pathname + (rest ? `?${rest}` : "") + window.location.hash);
    }
  }, [loadYouTube]);

  useEffect(() => {
    void load();
    // Messages from the Facebook round trip (?social=choose / ?social=error&reason=…).
    const q = new URLSearchParams(window.location.search);
    const social = q.get("social");
    if (social === "error") setMsg({ type: "error", text: q.get("reason") || "Couldn’t connect to Facebook." });
    if (social) {
      q.delete("social"); q.delete("reason");
      const rest = q.toString();
      window.history.replaceState(null, "", window.location.pathname + (rest ? `?${rest}` : "") + window.location.hash);
    }
  }, [load]);

  const metaOpen = !!s && s.allowed;
  const ytOpen = !!yt && yt.open;
  // A broker sent here to connect a channel (#social-accounts): this part comes in
  // after the page has loaded, so the browser had nothing to scroll to.
  const comeIntoView = ytOpen && !metaOpen && !yt?.oneAtATime;
  useEffect(() => {
    if (comeIntoView && window.location.hash === "#social-accounts") document.getElementById("social-accounts")?.scrollIntoView();
  }, [comeIntoView]);
  if (!metaOpen && !ytOpen) return null;

  async function disconnectYouTube(c: YouTubeChannel) {
    if (!window.confirm(`Disconnect ${c.title ?? "this channel"}? The Portal deletes its stored YouTube permission right away. Videos already on YouTube stay there.`)) return;
    setBusy(c.id); setMsg(null);
    try {
      const res = await fetch(`/api/youtube/channels?id=${encodeURIComponent(c.id)}`, { method: "DELETE" });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d?.error ?? "Couldn\u2019t disconnect.");
      setMsg({ type: "success", text: `Disconnected ${c.title ?? "the channel"}.` });
      await loadYouTube();
    } catch (e) {
      setMsg({ type: "error", text: e instanceof Error ? e.message : "Couldn\u2019t disconnect." });
    } finally { setBusy(""); }
  }

  async function choose() {
    if (picked.length === 0) return;
    setBusy("choose"); setMsg(null);
    try {
      const res = await fetch("/api/social/connections", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "choose", pageIds: picked }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d?.error ?? "Couldn’t save.");
      setMsg({ type: "success", text: `Connected ${d.saved} Page${d.saved === 1 ? "" : "s"}.` });
      await load();
    } catch (e) {
      setMsg({ type: "error", text: e instanceof Error ? e.message : "Couldn’t save." });
    } finally { setBusy(""); }
  }

  async function discard() {
    setBusy("discard");
    await fetch("/api/social/connections", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "discard" }) }).catch(() => null);
    setBusy("");
    await load();
  }

  async function disconnect(c: Connection) {
    if (!window.confirm(`Disconnect ${c.page_name ?? "this Page"}? The portal deletes its stored Facebook access right away, and any posts scheduled to it are cancelled.`)) return;
    setBusy(c.id); setMsg(null);
    try {
      const res = await fetch(`/api/social/connections?id=${encodeURIComponent(c.id)}`, { method: "DELETE" });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d?.error ?? "Couldn’t disconnect.");
      setMsg({ type: "success", text: `Disconnected ${c.page_name ?? "the Page"}.` });
      await load();
    } catch (e) {
      setMsg({ type: "error", text: e instanceof Error ? e.message : "Couldn’t disconnect." });
    } finally { setBusy(""); }
  }

  const connectBtn = "inline-flex items-center gap-2 bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-semibold px-4 py-2.5 rounded-ctl transition-colors duration-fast ease-quiet";

  return (
    <section id="social-accounts" className="bg-white border border-hairline rounded-card shadow-elev-1 p-6 mb-5 scroll-mt-6">
      <div className="flex items-center gap-2 mb-1">
        <h2 className="text-h2 text-ink-900">Social accounts</h2>
        {s?.isAdmin && <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-ink-100 text-ink-600">Admin only for now</span>}
      </div>
      <p className="text-ink-500 text-sm mb-5">
        {metaOpen && ytOpen
          ? "Connect your YouTube channel, and your Facebook Page with its linked Instagram account, to publish videos and reels straight from the Portal."
          : metaOpen
            ? "Connect your Facebook Page and its linked Instagram account to post finished reels straight from the portal."
            : yt?.oneAtATime
              ? "Connect your YouTube channel to publish videos and reels straight from the Portal."
              : "Connect your YouTube channel to publish listing videos and listing films straight from the Portal."}
        {" "}We only publish what you choose &mdash; we never read your messages, comments or followers.
      </p>

      {msg && (
        <div className={`mb-4 px-4 py-3 rounded-card border text-sm ${msg.type === "success" ? "bg-success-50 border-success-200 text-success-700" : "bg-danger-50 border-danger-200 text-danger-600"}`}>
          {msg.text}
        </div>
      )}
      {ytOpen && yt && (
        <div className="mb-6">
          <p className="label-caps mb-2">YouTube</p>
          {yt.error && <p className="mb-2 text-sm text-danger-700">{yt.error}</p>}
          {yt.channels.length > 0 && (
            <ul className="divide-y divide-hairline mb-3">
              {yt.channels.map((c) => (
                <li key={c.id} className="py-3 flex items-center gap-3">
                  {c.thumbnailUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={c.thumbnailUrl} alt="" className="h-10 w-10 rounded-full bg-ink-100 object-cover" />
                  ) : (
                    <span className="h-10 w-10 rounded-full bg-ink-100" />
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-ink-900 truncate">{c.title ?? c.handle ?? "YouTube channel"}</p>
                    {c.needsReconnect
                      ? <p className="text-xs font-semibold text-danger-700">YouTube needs this channel connected again.</p>
                      : <p className="text-xs text-ink-500">{c.scope === "office" ? "Your office\u2019s channel" : c.handle ?? "Your channel"}</p>}
                  </div>
                  {c.needsReconnect && c.scope === "mine" && (
                    <a href="/api/youtube/connect" className="text-xs font-semibold text-danger-700 hover:underline">Connect again</a>
                  )}
                  {c.scope === "mine" && (
                    <button onClick={() => void disconnectYouTube(c)} disabled={!!busy}
                      className="text-xs text-danger-600 hover:text-danger-700 disabled:opacity-50">
                      {busy === c.id ? "Disconnecting\u2026" : "Disconnect"}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {yt.oneAtATime && yt.channels.length > 0 ? (
            <p className="text-ink-500 text-xs">This account connects one channel at a time. To use a different one, disconnect this channel first.</p>
          ) : (
          <>
          <a href="/api/youtube/connect" className="inline-flex items-center gap-2 bg-ink-900 hover:bg-ink-800 text-white text-sm font-semibold px-4 py-2.5 rounded-ctl transition-colors duration-fast ease-quiet">
            {yt.channels.some((c) => c.scope === "mine") ? "Connect another YouTube channel" : "Connect a YouTube channel"}
          </a>
          {yt.oneAtATime ? (
            <p className="text-ink-500 text-xs mt-2">Google asks which account and channel to use. One sign-in connects one channel.</p>
          ) : (
            <div className="mt-3 max-w-xl rounded-card border border-hairline bg-ink-50 px-4 py-3 text-sm text-ink-600">
              <p className="font-semibold text-ink-900">It takes about a minute</p>
              <ol className="mt-1.5 list-decimal space-y-1 pl-5">
                <li>Click the button above. Google opens.</li>
                <li>Choose the Google account your channel is under. If Google shows more than one channel, pick the one for your listings.</li>
                <li>Tick both boxes, so the Portal can upload to it, then click Continue.</li>
              </ol>
              <p className="mt-1.5">You come back here with your channel listed. One sign-in connects one channel.</p>
              <p className="mt-1.5 text-xs text-ink-500">
                No channel yet? Make one free first: sign in at youtube.com, click your picture at the top right, then Create a channel.
              </p>
            </div>
          )}
          </>
          )}
          <p className="text-ink-500 text-xs mt-2">
            By connecting a channel you agree to the{" "}
            <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer" className="underline">YouTube Terms of Service</a>.
            See our <a href="/privacy" target="_blank" rel="noopener noreferrer" className="underline">Privacy Policy</a> and the{" "}
            <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer" className="underline">Google Privacy Policy</a>.
          </p>
        </div>
      )}

      {metaOpen && s && (
      <>
      {ytOpen && <p className="label-caps mb-2">Facebook &amp; Instagram</p>}
      {s.error && <p className="mb-4 text-sm text-danger-700">{s.error}</p>}

      {!s.configured ? (
        <div className="px-4 py-3 rounded-card border border-warn-300 bg-warn-50 text-sm text-warn-800">
          Facebook isn&rsquo;t configured on the portal yet.
          {s.missing?.length ? <> Missing in Vercel: <code className="text-xs">{s.missing.join(", ")}</code>. See <code className="text-xs">docs/meta-setup.md</code>.</> : null}
        </div>
      ) : (
        <>
          {s.pending && (
            <div className="mb-5 border border-accent-300 bg-accent-50 rounded-card p-4">
              <p className="text-sm font-semibold text-ink-900 mb-1">Pick the Page to connect</p>
              {s.pending.length === 0 ? (
                <div className="text-sm text-ink-600 space-y-1.5">
                  <p>
                    Facebook did not show any Pages for this login. The Portal can post to a Facebook Page, not to a personal
                    profile. Create a Page for your business (free, five minutes), then try again.{" "}
                    <a href="https://www.facebook.com/pages/create" target="_blank" rel="noopener noreferrer" className="underline hover:text-ink-800">Create a Page</a>
                  </p>
                  <p className="text-xs text-ink-500">Already have a Page? Click Connect again and tick it when Facebook asks which Pages to allow.</p>
                </div>
              ) : (
                <ul className="divide-y divide-hairline mt-2">
                  {s.pending.map((p) => (
                    <li key={p.id} className="py-2.5 flex items-center gap-3">
                      <input type="checkbox" className="h-4 w-4 accent-accent-500" checked={picked.indexOf(p.id) >= 0}
                        onChange={(e) => setPicked((cur) => e.target.checked ? cur.concat(p.id) : cur.filter((x) => x !== p.id))} />
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={pagePicture(p.id)} alt="" className="h-8 w-8 rounded-full bg-ink-100 object-cover" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-ink-900 truncate">{p.name}{p.connected && <span className="text-xs font-normal text-ink-500"> &middot; already connected</span>}</p>
                        {p.ig_user_id
                          ? <p className="text-xs text-ink-500">{p.ig_username ? `Instagram @${p.ig_username}` : "Instagram linked"}</p>
                          : <NoInstagramNote />}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {s.pendingError && <p className="text-sm text-danger-700 mt-2">{s.pendingError}</p>}
              <div className="flex gap-3 mt-3">
                <button onClick={() => void choose()} disabled={picked.length === 0 || !!busy}
                  className="bg-accent-500 hover:bg-accent-400 disabled:opacity-50 text-ink-950 text-sm font-semibold px-4 py-2 rounded-ctl">
                  {busy === "choose" ? "Connecting…" : "Connect selected"}
                </button>
                <button onClick={() => void discard()} disabled={!!busy} className="text-sm text-ink-500 hover:text-ink-700">Cancel</button>
              </div>
            </div>
          )}

          {s.connections.length > 0 && (
            <ul className="divide-y divide-hairline mb-4">
              {s.connections.map((c) => (
                <li key={c.id} className="py-3 flex items-center gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={pagePicture(c.page_id)} alt="" className="h-10 w-10 rounded-full bg-ink-100 object-cover" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-ink-900 truncate">{c.page_name ?? "Facebook Page"}</p>
                    {c.ig_user_id
                      ? <p className="text-xs text-ink-500">{c.ig_username ? `@${c.ig_username}` : "Instagram linked"}</p>
                      : <><p className="text-xs text-ink-500">Facebook only for now</p><NoInstagramNote /></>}
                  </div>
                  <button onClick={() => void disconnect(c)} disabled={!!busy}
                    className="text-xs text-danger-600 hover:text-danger-700 disabled:opacity-50">
                    {busy === c.id ? "Disconnecting…" : "Disconnect"}
                  </button>
                </li>
              ))}
            </ul>
          )}

          <a href="/api/meta/connect" className={connectBtn}>
            {s.connections.length ? "Connect another Page" : "Connect Facebook & Instagram"}
          </a>
          <p className="text-ink-500 text-xs mt-2">
            To post to Instagram, your Instagram must be a business or creator account (not a personal one) and be linked to the Page.{" "}
            <a href={HELP_WHERE_TO_POST} className="underline hover:text-ink-700">Show me how</a>{" · "}
            <a href="/privacy" className="underline hover:text-ink-700">Privacy</a>
          </p>
          <PersonalInstagramHowTo />
        </>
      )}
      </>
      )}
    </section>
  );
}
