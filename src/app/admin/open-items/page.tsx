import { notFound } from "next/navigation";
import { requireAdminPage } from "@/lib/requireAdminPage";
import { booksServiceClient, lookupBillingStaff } from "@/lib/books/staff";
import OpenItemsBoard from "./_components/OpenItemsBoard";

export const dynamic = "force-dynamic";

export default async function OpenItemsPage() {
  // Role check lives in the page, not only the layout — see requireAdminPage.
  const { userId } = await requireAdminPage();
  // Owner only: it lists his clients and invoices, and the two books stay separate.
  const found = await lookupBillingStaff(booksServiceClient(), userId).catch(() => null);
  if (!found || found.state !== "ok" || !found.staff.isOwner) notFound();
  return (
    <div className="px-6 py-8 max-w-4xl mx-auto">
      <div className="mb-8">
        <h1 className="text-display text-ink-900">Open items</h1>
        <p className="text-ink-500 mt-1 text-sm">
          Boats not sent yet, boats sent without an invoice, and invoices past due. This is the email that goes to
          Charlie every morning at 6:30 Eastern, as it reads right now.
        </p>
      </div>
      <OpenItemsBoard />
    </div>
  );
}
