import { createClient as createServiceClient } from "@supabase/supabase-js";
import { formatDayKey } from "@/lib/datetime";
import { BROKER_DIGEST_ENABLED } from "@/lib/exposure/config";
import { DIGEST_MIN_BOATS, digestHtml, digestSubject, nextSendDay, tooFewNote, type DigestBoat } from "@/lib/exposure/digest";
import { digestRecipients, previewIssue, readIssues, type DigestIssue } from "@/lib/exposure/digestServer";
import { OWNER_EMAIL } from "@/lib/ownerNotice";
import { requireAdminPage } from "@/lib/requireAdminPage";
import DigestControls from "./DigestControls";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const day = (key: string) => formatDayKey(key, { weekday: "long", month: "long", day: "numeric" });

function outcome(i: DigestIssue): string {
  if (i.status === "sent") return `Sent to ${i.sent_count ?? 0}${i.failed_count ? `, ${i.failed_count} failed` : ""}`;
  if (i.status === "approved") return "Approved, waiting for Thursday 8:00 AM Eastern";
  if (i.status === "ready") return "Waiting for your approval";
  if (i.status === "sending") return "The send started but did not report back. It is never sent again by itself: check Admin → Emails.";
  return i.note ?? (i.status === "failed" ? "Failed" : "Skipped");
}

/** The weekly "Just photographed" email: this week's issue, its preview and approval, and what became of the earlier ones. */
export default async function AdminDigestPage() {
  await requireAdminPage();
  const svc = createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  const sendOn = nextSendDay(new Date());

  let issues: DigestIssue[] | null = null;
  let boats: DigestBoat[] = [];
  let problem: string | null = null;
  let audience: number | null = null;
  try {
    const [read, people] = await Promise.all([readIssues(svc), digestRecipients(svc)]);
    issues = read;
    audience = people.length;
    const built = issues?.find((i) => i.send_on === sendOn);
    boats = built ? built.boats : await previewIssue(svc, "page");
  } catch (e) {
    problem = e instanceof Error ? e.message : String(e);
  }
  const issue = issues?.find((i) => i.send_on === sendOn) ?? null;
  const earlier = (issues ?? []).filter((i) => i.send_on !== sendOn);

  return (
    <div className="px-6 py-8 max-w-5xl mx-auto">
      <h1 className="text-display text-ink-900">Just photographed</h1>
      <p className="text-ink-500 text-sm mt-1 max-w-2xl">
        A weekly email to every broker and assistant with the boats added to Recently Photographed in the last 7 days. Built on Wednesday, sent Thursday at 8:00 AM Eastern, and only if you approve that week&rsquo;s issue.
      </p>

      {!BROKER_DIGEST_ENABLED && (
        <p className="mt-5 rounded-ctl border border-hairline bg-ink-100 px-4 py-3 text-sm text-ink-700">The weekly email is switched off. Nothing is built or sent. Below is what an issue would hold today.</p>
      )}
      {issues === null && !problem && (
        <p className="mt-3 rounded-ctl border border-hairline bg-ink-100 px-4 py-3 text-sm text-ink-700">Issues can&rsquo;t be saved or approved yet: the database change 20261229b_broker_digest.sql hasn&rsquo;t been applied.</p>
      )}
      {problem && <p className="mt-3 rounded-ctl border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-700">{problem}</p>}

      <div className="mt-6 grid md:grid-cols-2 gap-6">
        <div>
          <p className="label-caps mb-2">{issue ? `Issue for ${day(sendOn)}` : "Preview as of now"}</p>
          {boats.length > 0 ? (
            <>
              <p className="text-sm text-ink-700 mb-2">&ldquo;{digestSubject(boats.length)}&rdquo;</p>
              <div className="border border-hairline rounded-card shadow-elev-1 overflow-hidden bg-ink-50">
                <iframe srcDoc={digestHtml(boats, { unsubToken: "preview" })} title="Just photographed preview" sandbox="" className="w-full" style={{ height: 760, border: "none", background: "#f7f8f9" }} />
              </div>
            </>
          ) : !problem && <p className="text-sm text-ink-600">No boats yet.</p>}
        </div>
        <div className="space-y-5">
          <div className="bg-white border border-hairline rounded-card shadow-elev-1 p-5 text-sm text-ink-600">
            <h2 className="text-h2 text-ink-900 mb-1">{day(sendOn)}</h2>
            <p>{issue ? outcome(issue) : boats.length < DIGEST_MIN_BOATS && !problem ? tooFewNote(boats.length) : "Not built yet. It is built on Wednesday morning."}</p>
            {audience !== null && <p className="mt-2">{audience} {audience === 1 ? "person" : "people"} would get it. Anyone who unsubscribed from this email, or from Portal emails altogether, is left out.</p>}
          </div>
          <DigestControls
            sendOn={issue ? sendOn : null}
            status={issue?.status ?? null}
            sendLabel={`${day(sendOn)}, 8:00 AM Eastern`}
            canTest={boats.length > 0}
            enabled={BROKER_DIGEST_ENABLED}
            testTo={OWNER_EMAIL}
          />
          {earlier.length > 0 && (
            <div className="bg-white border border-hairline rounded-card shadow-elev-1 p-5">
              <h2 className="text-h2 text-ink-900 mb-2">Earlier issues</h2>
              <ul className="divide-y divide-hairline text-sm">
                {earlier.map((i) => (
                  <li key={i.send_on} className="py-2">
                    <p className="font-medium text-ink-900">{day(i.send_on)} · {i.boats.length} {i.boats.length === 1 ? "boat" : "boats"}</p>
                    <p className="text-ink-600">{outcome(i)}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
