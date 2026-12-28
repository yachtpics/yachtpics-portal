import { requireAdminPage } from "@/lib/requireAdminPage";
import MetaReviewAccount from "./MetaReviewAccount";

export const dynamic = "force-dynamic";

/**
 * Create or reset the login Meta's App Review reviewers use (docs/meta-setup.md,
 * "Meta review account"). Admin only and not in the menu.
 */
export default async function MetaReviewPage() {
  await requireAdminPage();
  return (
    <div className="max-w-2xl">
      <h1 className="text-h1 text-ink-900 mb-2">Meta review account</h1>
      <p className="text-sm text-ink-600 mb-6">
        This is the login Meta&apos;s reviewers use to test Facebook and Instagram posting. It can only see one sample
        boat and one sample reel. It cannot send email, reach billing or see any broker&apos;s listings.
      </p>
      <MetaReviewAccount />
    </div>
  );
}
