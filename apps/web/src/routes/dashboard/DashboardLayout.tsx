import { NavLink, Outlet } from "react-router-dom";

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
  { to: "/dashboard/settings", label: "Settings" },
];

function navClass(isActive: boolean): string {
  return [
    "inline-flex items-center rounded-lg px-3 py-2 text-sm font-medium transition",
    isActive ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100",
  ].join(" ");
}

export function DashboardLayout() {
  return (
    <div className="min-h-screen bg-slate-100 pb-20 md:pb-6">
      <div className="mx-auto flex w-full max-w-7xl gap-6 px-4 py-6 md:px-6">
        <aside className="hidden w-64 shrink-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:block">
          <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Your account</p>
          <nav className="flex flex-col gap-1">
            {navItems.map((item) => (
              <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => navClass(isActive)}>
                {item.label}
              </NavLink>
            ))}
          </nav>
        </aside>

        <main className="min-w-0 flex-1">
          <Outlet />
        </main>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 px-2 py-2 backdrop-blur md:hidden">
        <div className="mx-auto grid max-w-3xl grid-cols-5 gap-1">
          {mobileItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                [
                  "inline-flex items-center justify-center rounded-md px-2 py-2 text-xs font-medium transition",
                  isActive ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100",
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
