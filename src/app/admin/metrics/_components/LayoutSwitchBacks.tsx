import type { SupabaseClient } from "@supabase/supabase-js";
import { LAYOUT_SWITCH_BACK_DAYS, LAYOUT_V2_LIVE_ON } from "@/lib/layoutV2/config";

type Row = {
  profile_id: string;
  changed_at: string;
  profiles: { first_name: string | null; last_name: string | null; display_email: string | null; role: string | null } | null;
};

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" });

/** Which brokers and assistants chose "Switch back to the previous layout". `service`: the page's service-role client. */
export default async function LayoutSwitchBacks({ service }: { service: SupabaseClient }) {
  let rows: Row[] | null = null;
  if (LAYOUT_V2_LIVE_ON) {
    const { data, error } = await service
      .from("layout_preferences")
      .select("profile_id, changed_at, profiles(first_name, last_name, display_email, role)")
      .eq("use_previous", true)
      .order("changed_at", { ascending: false });
    // null = the table isn't there (or couldn't be read): say so, never "nobody".
    if (!error) rows = ((data ?? []) as unknown as Row[]).filter((r) => r.profiles?.role === "broker" || r.profiles?.role === "assistant");
  }

  return (
    <div className="mt-8 bg-white border border-hairline rounded-card shadow-elev-1 overflow-hidden">
      <div className="px-6 py-4 border-b border-hairline">
        <h2 className="text-h2 text-ink-900">Layout: who switched back</h2>
        <p className="text-xs text-ink-500 mt-0.5">
          {!LAYOUT_V2_LIVE_ON
            ? "Not live yet. Brokers and assistants still have the previous layout."
            : `The new layout went live ${day(`${LAYOUT_V2_LIVE_ON}T12:00:00Z`)}. Brokers and assistants can switch back for ${LAYOUT_SWITCH_BACK_DAYS} days.`}
        </p>
      </div>
      {LAYOUT_V2_LIVE_ON && (
        rows === null ? (
          <p className="px-6 py-5 text-sm text-ink-600">Couldn&rsquo;t read who switched back. The database step (20261228_layout_preferences.sql) may not have been run.</p>
        ) : rows.length === 0 ? (
          <p className="px-6 py-5 text-sm text-ink-600">Nobody is on the previous layout.</p>
        ) : (
          <>
            <p className="px-6 pt-5 text-sm font-medium text-ink-900">{rows.length} on the previous layout</p>
            <ul className="px-6 pt-2 pb-5 space-y-1.5 text-sm text-ink-700">
              {rows.map((r) => (
                <li key={r.profile_id}>
                  {[r.profiles?.first_name, r.profiles?.last_name].filter(Boolean).join(" ") || r.profiles?.display_email || "Unknown"}
                  <span className="text-ink-500"> · {r.profiles?.role} · switched back {day(r.changed_at)}</span>
                </li>
              ))}
            </ul>
          </>
        )
      )}
    </div>
  );
}
