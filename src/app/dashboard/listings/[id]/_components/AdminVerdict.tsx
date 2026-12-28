"use client";

import { createContext, useContext, useEffect } from "react";
import type { LayoutChoice } from "@/lib/layoutV2/server";

/** The server's answer about the viewer: which layout, and whether they are an admin. */
export type Verdict = { isAdmin: boolean } & LayoutChoice;

/** Set by BrokerListingPage; receives the server's answer. */
export const AdminVerdictContext = createContext<(verdict: Verdict) => void>(() => {});

/** Rendered by page.tsx's AdminCheck on the server: carries its answer to the page. Draws nothing. */
export function AdminVerdict({ isAdmin, v2, offer, note }: Verdict) {
  const report = useContext(AdminVerdictContext);
  useEffect(() => { report({ isAdmin, v2, offer, note }); }, [report, isAdmin, v2, offer, note]);
  return null;
}
