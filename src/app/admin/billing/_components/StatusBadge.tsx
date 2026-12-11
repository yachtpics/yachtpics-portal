import { Badge } from "@/components/ui";
import { STATUS_LABEL, type InvoiceStatus } from "@/lib/books/types";

/** paidBy ("Zelle", "Zelle + Check") is added to the Paid label: "Paid · Zelle". */
export default function StatusBadge({ status, overdue, paidBy }: { status: InvoiceStatus; overdue?: boolean; paidBy?: string }) {
  if (overdue) return <Badge tone="danger">{STATUS_LABEL.overdue}</Badge>;
  const tone = status === "paid" ? "success" : status === "partial" ? "warn" : status === "sent" ? "info" : "neutral";
  return <Badge tone={tone}>{STATUS_LABEL[status]}{status === "paid" && paidBy ? ` · ${paidBy}` : ""}</Badge>;
}
