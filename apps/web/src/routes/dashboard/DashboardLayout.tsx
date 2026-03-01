import { Link, NavLink, Outlet } from "react-router-dom";

import { DashboardConciergeWidget } from "./DashboardConciergeWidget";

type NavItem = {
  to: string;
  label: string;
  end?: boolean;
};

const navItems: NavItem[] = [
  { to: "/dashboard", label: "Overview", end: true },
  { to: "/dashboard/profile", label: "Profile" },
  { to: "/dashboard/messages", label: "Messages" },
  { to: "/dashboard/matches", label: "Matches" },
  { to: "/dashboard/stakes", label: "Date Stakes" },
  { to: "/dashboard/verification", label: "Verification" },
  { to: "/dashboard/payments", label: "Payments" },
  { to: "/dashboard/privacy", label: "Privacy" },
  { to: "/dashboard/settings", label: "Settings" },
];

const mobileItems: NavItem[] = [
  { to: "/dashboard", label: "Home", end: true },
  { to: "/dashboard/profile", label: "Profile" },
  { to: "/dashboard/messages", label: "Messages" },
  { to: "/dashboard/matches", label: "Matches" },
  { to: "/dashboard/stakes", label: "Stakes" },
  { to: "/dashboard/settings", label: "Settings" },
];

function navClass(isActive: boolean): string {
  return [
    "inline-flex items-center rounded-xl px-3 py-2 text-sm font-semibold transition",
    isActive
      ? "bg-[var(--verami-color-primary)] text-white shadow-[0_8px_20px_rgba(79,70,229,0.35)]"
      : "text-slate-700 hover:bg-white/70 hover:text-[var(--verami-color-primary)]",
  ].join(" ");
}

export function DashboardLayout() {
  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top_left,rgba(79,70,229,0.14),rgba(243,244,246,1)_42%),radial-gradient(circle_at_top_right,rgba(255,107,87,0.12),rgba(243,244,246,0.9)_45%)] pb-20 md:pb-8">
      <div className="mx-auto flex w-full max-w-7xl gap-6 px-4 py-6 md:px-6 md:py-8">
        <aside className="hidden w-72 shrink-0 rounded-3xl border border-white/70 bg-white/75 p-4 shadow-[0_20px_60px_rgba(15,23,42,0.08)] backdrop-blur md:block">
          <Link to="/dashboard" className="mb-4 flex items-center gap-3 rounded-2xl bg-white p-3 shadow-sm">
            <img src="/media/verami/verami_logo_mark.svg" alt="Verami" className="h-8 w-8" />
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">Verami</p>
              <p className="text-sm font-semibold text-slate-900">Client Hub</p>
            </div>
          </Link>
          <p className="mb-3 text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Your account</p>
          <nav className="flex flex-col gap-1">
            {navItems.map((item) => (
              <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => navClass(isActive)}>
                {item.label}
              </NavLink>
            ))}
          </nav>
        </aside>

        <main className="min-w-0 flex-1">
          <div className="mb-4 rounded-3xl border border-white/70 bg-white/80 px-5 py-4 shadow-[0_20px_60px_rgba(15,23,42,0.08)] backdrop-blur">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Verami Account</p>
            <p className="text-lg font-semibold text-slate-900">Everything important in one place</p>
          </div>
          <Outlet />
        </main>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-white/70 bg-white/95 px-2 py-2 shadow-[0_-6px_30px_rgba(15,23,42,0.08)] backdrop-blur md:hidden">
        <div className="mx-auto grid max-w-3xl grid-cols-5 gap-1">
          {mobileItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                [
                  "inline-flex items-center justify-center rounded-lg px-2 py-2 text-xs font-semibold transition",
                  isActive
                    ? "bg-[var(--verami-color-primary)] text-white shadow-[0_6px_16px_rgba(79,70,229,0.35)]"
                    : "text-slate-700 hover:bg-slate-100",
                ].join(" ")
              }
            >
              {item.label}
            </NavLink>
          ))}
        </div>
      </nav>

      <DashboardConciergeWidget />
    </div>
  );
}
