import {
  LayoutGrid,
  Ship,
  Camera,
  Users,
  CreditCard,
  UserRound,
  Lightbulb,
  Newspaper,
  HelpCircle,
  Building2,
  Clapperboard,
  Globe,
  type LucideIcon,
} from "lucide-react";

/** The broker / assistant menu: what is in it, and how the new layout groups it. Drawn by DashboardNav. */
export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Short label for the cramped mobile tab bar. */
  short: string;
}

const brokerNavItems: NavItem[] = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutGrid, short: "Home" },
  { label: "My Listings", href: "/dashboard/listings", icon: Ship, short: "Listings" },
  { label: "Website", href: "/dashboard/website", icon: Globe, short: "Website" },
  { label: "Recently Photographed", href: "/dashboard/showcase", icon: Camera, short: "Recent" },
  { label: "Team", href: "/dashboard/team", icon: Users, short: "Team" },
  { label: "Billing", href: "/dashboard/billing", icon: CreditCard, short: "Billing" },
  { label: "My Profile", href: "/dashboard/profile", icon: UserRound, short: "Profile" },
  { label: "News", href: "/dashboard/news", icon: Newspaper, short: "News" },
  { label: "Tips", href: "/dashboard/tips", icon: Lightbulb, short: "Tips" },
  { label: "Help", href: "/dashboard/help", icon: HelpCircle, short: "Help" },
];

const assistantNavItems: NavItem[] = [
  { label: "Listings", href: "/dashboard/listings", icon: Ship, short: "Listings" },
  { label: "Website", href: "/dashboard/website", icon: Globe, short: "Website" },
  { label: "Recently Photographed", href: "/dashboard/showcase", icon: Camera, short: "Recent" },
  { label: "My Brokers", href: "/dashboard/brokers", icon: Users, short: "Brokers" },
  { label: "My Profile", href: "/dashboard/profile", icon: UserRound, short: "Profile" },
  { label: "News", href: "/dashboard/news", icon: Newspaper, short: "News" },
  { label: "Tips", href: "/dashboard/tips", icon: Lightbulb, short: "Tips" },
  { label: "Help", href: "/dashboard/help", icon: HelpCircle, short: "Help" },
];

export interface NavViewer {
  role: string;
  isBrokerageAdmin?: boolean;
  /** Reel Service: the broker (or one an assistant works for) is enrolled or has delivered reels. */
  showReels?: boolean;
  /** Read-only demo: no "Recently Photographed" (other brokers' boats). */
  hideShowcase?: boolean;
}

/** Every item this viewer has, in the order of the plain (ungrouped) menu. */
export function navItemsFor({ role, isBrokerageAdmin, showReels, hideShowcase }: NavViewer): NavItem[] {
  const roleNavItems = (role === "assistant" ? assistantNavItems : brokerNavItems)
    .filter((i) => !(hideShowcase && i.href === "/dashboard/showcase"));
  // "Your Reels" (Reel Service) sits right after the listings item.
  const listingsAt = roleNavItems.findIndex((i) => i.href === "/dashboard/listings");
  const baseNavItems = showReels
    ? [
        ...roleNavItems.slice(0, listingsAt + 1),
        { label: "Your Reels", href: "/dashboard/reels", icon: Clapperboard, short: "Reels" } as NavItem,
        ...roleNavItems.slice(listingsAt + 1),
      ]
    : roleNavItems;
  return isBrokerageAdmin
    ? [baseNavItems[0], { label: "Brokerage", href: "/dashboard/brokerage", icon: Building2, short: "Brokerage" } as NavItem, ...baseNavItems.slice(1)]
    : baseNavItems;
}

export interface NavGroup {
  title: string;
  items: NavItem[];
}

const BOATS = ["/dashboard/listings", "/dashboard/reels", "/dashboard/website", "/dashboard/showcase"];
const OFFICE = ["/dashboard/brokerage", "/dashboard/brokers", "/dashboard/team", "/dashboard/billing"];

/**
 * The new layout's three headings. Same items, minus the dashboard home (My
 * Listings takes its place). Anything not named above goes under "You", so a
 * new item can't go missing.
 */
export function groupNavItems(items: NavItem[]): NavGroup[] {
  const shown = items.filter((i) => i.href !== "/dashboard");
  const pick = (hrefs: string[]) => shown.filter((i) => hrefs.includes(i.href)).sort((a, b) => hrefs.indexOf(a.href) - hrefs.indexOf(b.href));
  return [
    { title: "Your boats", items: pick(BOATS) },
    { title: "Your office", items: pick(OFFICE) },
    { title: "You", items: shown.filter((i) => !BOATS.includes(i.href) && !OFFICE.includes(i.href)) },
  ].filter((g) => g.items.length > 0);
}
