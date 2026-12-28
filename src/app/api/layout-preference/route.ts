import { NextRequest, NextResponse } from "next/server";
import { demoGuard } from "@/lib/demoServer";
import { layoutRules, switchBackOpen } from "@/lib/layoutV2/config";
import { createClient } from "@/lib/supabase/server";

/**
 * "Switch back" / "Try the new layout": saves the signed-in person's own
 * choice, with their own sign-in (RLS on layout_preferences; no service role).
 * Only while switching back is open (src/lib/layoutV2/config.ts).
 */
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  { const demo = demoGuard(user); if (demo) return demo; }

  const body = (await req.json().catch(() => null)) as { usePrevious?: unknown } | null;
  if (typeof body?.usePrevious !== "boolean") return NextResponse.json({ error: "Bad request" }, { status: 400 });
  if (!switchBackOpen(layoutRules("listing")) && !switchBackOpen(layoutRules("myListings"))) {
    return NextResponse.json({ error: "There's only one layout to use right now." }, { status: 409 });
  }

  const { error } = await supabase.from("layout_preferences").upsert(
    { profile_id: user.id, use_previous: body.usePrevious, changed_at: new Date().toISOString() },
    { onConflict: "profile_id" }
  );
  if (error) {
    console.warn(`[layout-preference] ${error.message}`);
    return NextResponse.json({ error: "That didn't save. Please try again in a moment." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
