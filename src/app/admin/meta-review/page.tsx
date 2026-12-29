import { requireAdminPage } from "@/lib/requireAdminPage";
import ReviewAccount from "./ReviewAccount";

export const dynamic = "force-dynamic";

/**
 * Create or reset the two logins outside reviewers use: Meta's App Review and
 * Google's OAuth verification (docs/meta-setup.md, "Meta review account" and
 * "Google review account"). Admin only and not in the menu.
 */
export default async function ReviewAccountsPage() {
  await requireAdminPage();
  return (
    <div className="max-w-2xl">
      <h1 className="text-h1 text-ink-900 mb-2">Reviewer accounts</h1>
      <p className="text-sm text-ink-600 mb-8">
        These are the logins Meta&apos;s and Google&apos;s reviewers use. Each one can only see one sample boat and one sample
        reel. Neither can send email, reach billing or see any broker&apos;s listings.
      </p>

      <section className="mb-10" aria-labelledby="google-account">
        <h2 id="google-account" className="text-h2 text-ink-900 mb-1">Google review account</h2>
        <p className="text-sm text-ink-600 mb-4">For testing YouTube: connect a channel, upload the sample reel, disconnect.</p>
        <ReviewAccount kind="google" giveTo="You will send this to Google's review team." />
      </section>

      <section aria-labelledby="meta-account">
        <h2 id="meta-account" className="text-h2 text-ink-900 mb-1">Meta review account</h2>
        <p className="text-sm text-ink-600 mb-4">For testing Facebook and Instagram posting.</p>
        <ReviewAccount kind="meta" giveTo="You will give this to Meta in the review form." />
      </section>
    </div>
  );
}
