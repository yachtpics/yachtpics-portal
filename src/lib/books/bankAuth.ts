import { NextResponse } from "next/server";
import { requireBillingStaff } from "./staff";
import { bad } from "./api";
import { loadBankSettings, type BankSettings } from "./bankAlerts";

type Ok = Extract<Awaited<ReturnType<typeof requireBillingStaff>>, { error?: undefined }> & { settings: BankSettings };

/** For /api/admin/books/bank-alerts/*: billing staff whose login has Payments to match switched on. */
export async function requireBankAlerts(): Promise<Ok | { error: NextResponse }> {
  const auth = await requireBillingStaff();
  if (auth.error) return { error: auth.error };
  const settings = await loadBankSettings(auth.admin, auth.staff.profileId);
  if (!settings || !settings.enabled) return { error: bad("Payments to match isn't switched on for this login.", 403) };
  return { admin: auth.admin, staff: auth.staff, settings };
}
