import type { NextRequest } from "next/server";
import { WEBSITE_INQUIRY_ON_BOAT_PAGES } from "@/lib/exposure/config";
import { siteOptions, siteInquire } from "@/lib/exposure/siteEndpoints";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public, from yachtpics.com boat pages only. See src/lib/exposure/siteEndpoints.ts. */
export async function POST(req: NextRequest) {
  return siteInquire(req, WEBSITE_INQUIRY_ON_BOAT_PAGES);
}

export async function OPTIONS(req: NextRequest) {
  return siteOptions(req, WEBSITE_INQUIRY_ON_BOAT_PAGES);
}

// No fetch made while answering this route is ever served from the Next.js
// fetch cache (Nov 2026: cached internal calls froze the daily jobs for two weeks).
export const fetchCache = "force-no-store";
