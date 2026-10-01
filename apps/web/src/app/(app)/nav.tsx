"use client";

import Link from "next/link";
import type { ComponentType, SVGProps } from "react";
import { usePathname, useRouter } from "next/navigation";

type IconProps = SVGProps<SVGSVGElement>;

function icon(paths: React.ReactNode): ComponentType<IconProps> {
  function Icon(props: IconProps) {
    return (
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
        {...props}
      >
        {paths}
      </svg>
    );
  }
  return Icon;
}

const DashboardIcon = icon(
  <>
    <rect x="3" y="3" width="7" height="7" rx="1" />
    <rect x="14" y="3" width="7" height="7" rx="1" />
    <rect x="3" y="14" width="7" height="7" rx="1" />
    <rect x="14" y="14" width="7" height="7" rx="1" />
  </>,
);

const SourcesIcon = icon(
  <>
    <circle cx="12" cy="12" r="3" />
    <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
    <path d="M5 5l2.5 2.5M16.5 16.5L19 19M19 5l-2.5 2.5M7.5 16.5L5 19" />
  </>,
);

const LeadsIcon = icon(
  <>
    <circle cx="9" cy="8" r="3.5" />
    <path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" />
    <path d="M16 4.6a3.5 3.5 0 0 1 0 6.8" />
    <path d="M17.5 14.5c2.1.8 3.5 2.8 3.5 5.5" />
  </>,
);

const PipelineIcon = icon(
  <>
    <rect x="3" y="4" width="5" height="16" rx="1" />
    <rect x="9.5" y="4" width="5" height="11" rx="1" />
    <rect x="16" y="4" width="5" height="7" rx="1" />
  </>,
);

const CampaignsIcon = icon(
  <>
    <path d="M21 3L10.5 13.5" />
    <path d="M21 3l-6.5 18-4-8-8-4L21 3z" />
  </>,
);

const AnalyticsIcon = icon(
  <>
    <path d="M3 21h18" />
    <rect x="5" y="11" width="3.5" height="7" rx="0.8" />
    <rect x="10.2" y="6" width="3.5" height="12" rx="0.8" />
    <rect x="15.5" y="14" width="3.5" height="4" rx="0.8" />
  </>,
);

const SettingsIcon = icon(
  <>
    <path d="M4 6h16M4 12h16M4 18h16" />
    <circle cx="9" cy="6" r="2" fill="var(--surface-1)" />
    <circle cx="15" cy="12" r="2" fill="var(--surface-1)" />
    <circle cx="8" cy="18" r="2" fill="var(--surface-1)" />
  </>,
);

const LINKS = [
  { href: "/dashboard", label: "Dashboard", Icon: DashboardIcon },
  { href: "/sources", label: "Sources", Icon: SourcesIcon },
  { href: "/leads", label: "Leads", Icon: LeadsIcon },
  { href: "/pipeline", label: "Pipeline", Icon: PipelineIcon },
  { href: "/campaigns", label: "Campaigns", Icon: CampaignsIcon },
  { href: "/analytics", label: "Analytics", Icon: AnalyticsIcon },
  { href: "/settings", label: "Settings", Icon: SettingsIcon },
];

export function Nav() {
  const pathname = usePathname();
  const router = useRouter();

  async function logout() {
    await fetch("/api/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <aside className="sticky top-0 flex h-screen w-56 shrink-0 flex-col border-r border-border bg-surface-1">
      <Link
        href="/dashboard"
        className="flex items-center gap-2.5 border-b border-border px-4 py-4"
      >
        <svg width="22" height="22" viewBox="0 0 48 48" fill="none" aria-hidden>
          <defs>
            <linearGradient id="nav-sun" x1="0" y1="0" x2="48" y2="48">
              <stop offset="0%" stopColor="#FFD166" />
              <stop offset="100%" stopColor="#FF7A1A" />
            </linearGradient>
          </defs>
          <circle cx="24" cy="24" r="10" fill="url(#nav-sun)" />
          <g stroke="url(#nav-sun)" strokeWidth="3" strokeLinecap="round">
            <path d="M24 4v7" />
            <path d="M24 37v7" />
            <path d="M4 24h7" />
            <path d="M37 24h7" />
            <path d="M9.9 9.9l5 5" />
            <path d="M33.1 33.1l5 5" />
            <path d="M38.1 9.9l-5 5" />
            <path d="M14.9 33.1l-5 5" />
          </g>
        </svg>
        <span className="text-[13px] font-semibold uppercase tracking-[0.22em] text-ink">
          Sol Monitor
        </span>
      </Link>

      <nav className="flex flex-1 flex-col gap-1 px-3 py-4">
        {LINKS.map(({ href, label, Icon }) => (
          <Link
            key={href}
            href={href}
            className={`sidebar-link ${pathname.startsWith(href) ? "sidebar-link-active" : ""}`}
          >
            <Icon className="shrink-0 opacity-80" />
            {label}
          </Link>
        ))}
      </nav>

      <div className="border-t border-border px-3 py-3">
        <button onClick={logout} className="btn btn-ghost w-full justify-start">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
            <path d="M16 17l5-5-5-5" />
            <path d="M21 12H9" />
          </svg>
          Sign out
        </button>
      </div>
    </aside>
  );
}
