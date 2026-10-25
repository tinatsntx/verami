import { CalendarDaysIcon, ChatBubbleLeftRightIcon, Cog6ToothIcon, CreditCardIcon, HeartIcon, HomeIcon, LockClosedIcon, ShieldCheckIcon, Squares2X2Icon, UserCircleIcon } from "@heroicons/react/24/outline";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";

import { DashboardConciergeWidget } from "./DashboardConciergeWidget";
import "../../styles/warm-spark.css";

const navItems = [
  { to: "/dashboard", label: "Home", icon: HomeIcon, end: true },
  { to: "/dashboard/profile", label: "Profile", icon: UserCircleIcon },
  { to: "/dashboard/messages", label: "Messages", icon: ChatBubbleLeftRightIcon },
  { to: "/dashboard/matches", label: "Matches", icon: HeartIcon },
  { to: "/dashboard/stakes", label: "Date Stakes", icon: CalendarDaysIcon },
  { to: "/dashboard/verification", label: "Verification", icon: ShieldCheckIcon },
  { to: "/dashboard/payments", label: "Payments", icon: CreditCardIcon },
  { to: "/dashboard/privacy", label: "Privacy", icon: LockClosedIcon },
  { to: "/dashboard/settings", label: "Settings", icon: Cog6ToothIcon },
];

export function DashboardLayout() {
  const location = useLocation();
  const warmSurface = /^\/dashboard(?:\/(?:matches|verification))?\/?$/.test(location.pathname);
  const moreActive = navItems.slice(4).some((item) => location.pathname.startsWith(item.to));
  return (
    <div className={`${warmSurface ? "spark-member-canvas" : "verami-canvas"} min-h-screen pb-[calc(10rem+env(safe-area-inset-bottom))] md:pb-24`}>
      <div className={`${warmSurface ? "warm-spark spark-dashboard" : ""} mx-auto flex w-full max-w-7xl gap-7 px-4 py-5 md:px-6 md:py-8`}>
        <aside className="sticky top-8 hidden h-fit w-60 shrink-0 rounded-3xl border border-slate-200/80 bg-white p-4 md:block">
          <Link to="/dashboard" className="mb-6 flex items-center gap-2 px-3 py-2">
            <img src="/media/verami/verami_logo_mark.svg" alt="" className="h-9 w-9" />
            <span className="text-xl font-semibold tracking-tight text-brand-900">verami</span>
          </Link>
          <p className="mb-3 px-3 text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Your space</p>
          <nav aria-label="Account navigation" className="flex flex-col gap-1">
            {navItems.map((item) => (
              <NavLink key={item.to} to={item.to} end={item.end}
                className={({ isActive }) => `flex min-h-12 items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600 ${isActive ? "bg-brand-50 text-brand-800" : "text-slate-600 hover:bg-slate-50"}`}>
                <item.icon className="h-5 w-5" aria-hidden="true" />{item.label}
              </NavLink>
            ))}
          </nav>
        </aside>
        <main className="verami-form min-w-0 flex-1">
          <div className="mb-5 flex min-h-11 items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <Link to="/dashboard" className="flex items-center gap-2">
              <img src="/media/verami/verami_logo_mark.svg" alt="" className="h-8 w-8 md:hidden" />
              <span className="text-lg font-semibold tracking-tight text-brand-900 md:hidden">verami</span>
              <span className="hidden text-sm text-slate-500 md:inline">Connection, with intention.</span>
            </Link>
            <Link to="/dashboard/settings" className="inline-flex min-h-11 items-center gap-2 rounded-full border border-slate-200 bg-white px-3 text-sm text-slate-600">
              <Cog6ToothIcon className="h-4 w-4" aria-hidden="true" /> Account
            </Link>
          </div>
          <Outlet />
        </main>
      </div>
      <nav aria-label="Mobile navigation" className={`${warmSurface ? "warm-spark spark-member-nav" : ""} fixed inset-x-0 bottom-0 z-[60] border-t border-slate-200 bg-white px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-[0_-4px_24px_rgba(30,27,75,0.04)] md:hidden`}>
        <div className="mx-auto grid max-w-3xl grid-cols-5 gap-1">
          {navItems.slice(0, 4).map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end}
              className={({ isActive }) => `flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-[11px] font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600 ${isActive ? "bg-brand-50 text-brand-700" : "text-slate-500"}`}>
              <item.icon className="h-5 w-5" aria-hidden="true" />{item.label}
            </NavLink>
          ))}
          <details key={location.pathname} className="group relative">
            <summary className={`flex min-h-14 cursor-pointer list-none flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-[11px] font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600 [&::-webkit-details-marker]:hidden ${moreActive ? "bg-brand-50 text-brand-700" : "text-slate-500"}`}>
              <Squares2X2Icon className="h-5 w-5" aria-hidden="true" />More
            </summary>
            <div className="absolute bottom-[calc(100%+16px)] right-0 w-64 max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 bg-white p-2 shadow-xl">
              {navItems.slice(4).map((item) => (
                <NavLink key={item.to} to={item.to} className={({ isActive }) => `flex min-h-12 items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium ${isActive ? "bg-brand-50 text-brand-700" : "text-slate-700 hover:bg-slate-50"}`}>
                  <item.icon className="h-5 w-5" aria-hidden="true" />{item.label}
                </NavLink>
              ))}
            </div>
          </details>
        </div>
      </nav>
      <DashboardConciergeWidget />
    </div>
  );
}
