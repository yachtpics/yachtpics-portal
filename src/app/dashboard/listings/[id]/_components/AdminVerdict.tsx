"use client";

import { createContext, useContext, useEffect } from "react";

/** Set by BrokerListingPage; receives the server's answer to "is this an admin?". */
export const AdminVerdictContext = createContext<(isAdmin: boolean) => void>(() => {});

/** Rendered by page.tsx's AdminCheck on the server: carries its answer to the page. Draws nothing. */
export function AdminVerdict({ isAdmin }: { isAdmin: boolean }) {
  const report = useContext(AdminVerdictContext);
  useEffect(() => { report(isAdmin); }, [report, isAdmin]);
  return null;
}
