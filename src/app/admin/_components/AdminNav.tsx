"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import {
  LayoutGrid,
  Users,
  CreditCard,
  UserCheck,
  Building2,
  Ship,
  Camera,
  Image as ImageIcon,
  Receipt,
  BarChart3,
  Mail,
  Clapperboard,
  Megaphone,
  Lightbulb,
  Newspaper,
  Lock,
  Trash2,
  Wand2,
  Repeat,
  MonitorPlay,
  Share2,
  Tags,
  Tag,
  Anchor,
  ListChecks,
  ClipboardList,
  HardDrive,
  CalendarRange,
  Film,
  Youtube,
  Video,
  type LucideIcon,
} from "lucide-react";

interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /**
   * What the mobile bar calls it. The bar only has room for one word and takes
   * the first by default — which would label Reel Studio "Reel", right beside
   * "Reels".
   */
  short?: string;
  /** Only for logins that keep a book in Billing (billing_staff). */
  billingOnly?: boolean;
  /** Only for the owner's login (billing_staff.is_owner). */
  ownerOnly?: boolean;
}

const navItems: NavItem[] = [
  { label: "Overview", href: "/admin", icon: LayoutGrid },
  { label: "Brokers", href: "/admin/brokers", icon: Users },
  { label: "Trials", href: "/admin/trials", icon: CreditCard },
  { label: "Rates", href: "/admin/rates", icon: Tag },
  { label: "Assistants", href: "/admin/assistants", icon: UserCheck },
  { label: "Brokerages", href: "/admin/brokerages", icon: Building2 },
  { label: "Listings", href: "/admin/listings", icon: Ship },
  { label: "Photo Categories", href: "/admin/photo-categories", icon: Tags, short: "Categories" },
  { label: "Shows", href: "/admin/shows", icon: Anchor },
  { label: "Recently Photographed", href: "/admin/showcase", icon: Camera },
  { label: "Galleries", href: "/admin/galleries", icon: ImageIcon },
  // Billing replaced "Shoots & Invoices" (/admin/shoots, removed Nov 7 — the
  // old shoots and invoices tables were never used).
  { label: "Billing", href: "/admin/billing", icon: Receipt, billingOnly: true },
  { label: "Open items", href: "/admin/open-items", icon: ClipboardList, short: "Open", ownerOnly: true },
  { label: "Metrics", href: "/admin/metrics", icon: BarChart3 },
  { label: "Video metrics", href: "/admin/video-metrics", icon: Film, short: "Videos" },
  { label: "Jobs", href: "/admin/jobs", icon: ListChecks },
  { label: "Storage", href: "/admin/storage", icon: HardDrive },
  { label: "Reels", href: "/admin/reels", icon: Clapperboard },
  { label: "Reel Studio", href: "/admin/reel-studio", icon: Wand2, short: "Studio" },
  { label: "In Review", href: "/admin/reels/review", icon: CalendarRange, short: "Review" },
  { label: "Showroom Loop", href: "/admin/showroom", icon: MonitorPlay, short: "Showroom" },
  { label: "Reel Service", href: "/admin/reel-service", icon: Repeat, short: "Service" },
  { label: "Social Accounts", href: "/dashboard/profile#social-accounts", icon: Share2, short: "Social" },
  { label: "YouTube", href: "/admin/youtube", icon: Youtube },
  { label: "Screen recorder", href: "/admin/recorder", icon: Video, short: "Recorder" },
  { label: "Email Log", href: "/admin/emails", icon: Mail },
  { label: "Deletion Log", href: "/admin/deletions", icon: Trash2 },
  { label: "Announce", href: "/admin/announce", icon: Megaphone },
  { label: "Tips", href: "/admin/tips", icon: Lightbulb },
  { label: "News", href: "/admin/news", icon: Newspaper },
  { label: "Admin Users", href: "/admin/users", icon: Lock },
];

/**
 * Nav order — most-used first, so the pages Charlie actually lives in are
 * reachable immediately (and on mobile, without swiping the bar sideways).
 *
 * One list drives both the desktop sidebar and the mobile bar (they were two
 * identical copies). If the mobile bar ever needs a different order, split it
 * back out then.
 *
 * Anything not listed keeps its `navItems` order and follows on behind.
 */
const NAV_PRIORITY = [
  "/admin/brokers",
  "/admin/assistants",
  "/admin/listings",
  "/admin/billing",
  "/admin/open-items",
  "/admin/photo-categories",
  "/admin/shows",
  "/admin/metrics",
  "/admin/video-metrics",
  "/admin/reels",
  "/admin/reel-studio",
  "/admin/reels/review",
  "/admin/reel-service",
  "/admin/emails",
];

/** Stable sort: listed hrefs lead in the given order, the rest keep theirs. */
function orderBy(priority: string[]): NavItem[] {
  return [...navItems].sort((a, b) => {
    const ia = priority.indexOf(a.href);
    const ib = priority.indexOf(b.href);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return 0;
  });
}

const sidebarNavItems = orderBy(NAV_PRIORITY);
const mobileNavItems = sidebarNavItems;

function isActive(pathname: string, href: string) {
  if (pathname === href) return true;
  if (href === "/admin" || !pathname.startsWith(href)) return false;
  // A more specific item owns its own pages (In Review lives under Reels).
  return !navItems.some((n) => n.href !== href && n.href.startsWith(href) && pathname.startsWith(n.href));
}

export default function AdminNav({ showBilling = false, showOwner = false }: { showBilling?: boolean; showOwner?: boolean }) {
  const pathname = usePathname();
  const visible = (items: NavItem[]) => items.filter((n) => (!n.billingOnly || showBilling) && (!n.ownerOnly || showOwner));
  const router = useRouter();

  const handleSignOut = async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/auth/login");
  };

  return (
    <>
      {/* Mobile top bar */}
      <div className="md:hidden print:hidden fixed top-0 left-0 right-0 z-40 bg-ink-950 border-b border-hairline-inverse px-4 py-3 flex items-center justify-between">
        <span className="flex items-baseline gap-2.5">
          <span className="text-white text-[0.8125rem] font-light uppercase tracking-caps-wide leading-none">
            YachtPics
          </span>
          <span className="text-[0.5625rem] font-medium uppercase tracking-caps-wide text-accent-300/80 leading-none">
            Admin
          </span>
        </span>
        <button
          onClick={handleSignOut}
          className="text-ink-400 hover:text-white text-xs font-medium transition-colors duration-base ease-quiet px-2 py-1 rounded-ctl"
        >
          Sign out
        </button>
      </div>

      {/* Mobile bottom tab bar */}
      <div className="md:hidden print:hidden fixed bottom-0 left-0 right-0 z-40 bg-ink-950 border-t border-hairline-inverse flex items-stretch overflow-x-auto">
        {visible(mobileNavItems).map((item) => {
          const active = isActive(pathname, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`relative flex-1 min-w-[5rem] flex flex-col items-center justify-center py-3.5 gap-1.5 transition-colors duration-base ease-quiet ${
                active ? "text-white" : "text-ink-400"
              }`}
            >
              {active && <span aria-hidden className="absolute top-0 inset-x-2 h-0.5 bg-accent-500" />}
              <item.icon size={28} strokeWidth={active ? 2 : 1.75} aria-hidden />
              <span className="text-[11.5px] font-medium leading-none">{item.short ?? item.label.split(" ")[0]}</span>
            </Link>
          );
        })}
      </div>

      {/* Spacer so content clears the fixed top bar on mobile */}
      <div className="md:hidden print:hidden h-12" />

      {/* Desktop sidebar */}
      {/* Desktop sidebar — pinned. `self-start` stops the flex parent stretching
          it to full page height (a full-height element has nothing to stick to),
          `h-screen` holds it to the viewport, and `overflow-y-auto` lets the nav
          scroll on its own if the list outgrows a short window. Without this the
          nav scrolled away and you had to scroll a 200-photo listing back to the
          top just to change page. */}
      <aside className="hidden md:flex print:hidden flex-col w-60 shrink-0 bg-ink-950 border-r border-hairline-inverse-soft sticky top-0 self-start h-screen overflow-y-auto px-4 py-7">
        {/* Wordmark lockup — thin, wide-tracked, hairline rule, small caps */}
        <div className="px-3 pt-1">
          <span className="block text-white text-[0.9375rem] font-light uppercase tracking-caps-wide leading-none">
            YachtPics
          </span>
          <span aria-hidden className="mt-3.5 block h-px w-14 bg-white/25" />
          <span className="mt-3.5 block text-[0.625rem] font-medium uppercase tracking-caps-wide text-accent-300/80 leading-none">
            Admin
          </span>
          <p className="text-ink-400 text-xs mt-3">Internal panel</p>
        </div>

        <div className="border-t border-hairline-inverse-soft my-4" />

        <nav className="flex-1 space-y-0.5">
          {visible(sidebarNavItems).map((item) => {
            const active = isActive(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`relative flex items-center px-3 py-2 rounded-ctl text-sm transition-colors duration-base ease-quiet focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${
                  active
                    ? "bg-white/[0.05] text-white font-medium"
                    : "text-ink-400 hover:text-white hover:bg-white/[0.03]"
                }`}
              >
                {active && <span aria-hidden className="absolute left-0 top-2 bottom-2 w-px bg-accent-400" />}
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-hairline-inverse pt-4">
          <button
            onClick={handleSignOut}
            className="text-ink-400 hover:text-ink-200 text-xs transition-colors duration-base ease-quiet px-2"
          >
            Sign out
          </button>
        </div>
      </aside>
    </>
  );
}
