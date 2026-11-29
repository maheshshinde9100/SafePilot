import { useMemo, useState } from "react";
import { NavLink } from "react-router-dom";
import {
  Activity,
  Bell,
  Car,
  FileClock,
  Gauge,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Radar,
  SlidersHorizontal,
  SquareTerminal,
  UserCog,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useSocket } from "../context/WebSocketContext";

const GROUPS = [
  {
    label: "Monitor",
    items: [
      { to: "/dashboard", label: "Overview", icon: LayoutDashboard, roles: ["admin", "owner", "driver", "user"] },
      { to: "/telemetry", label: "Telemetry", icon: Activity, roles: ["admin", "owner", "driver", "user"] },
      { to: "/alerts", label: "Alerts", icon: Bell, roles: ["admin", "owner", "driver", "user"] },
      { to: "/adas", label: "ADAS Perception", icon: Radar, roles: ["admin", "owner"] },
      { to: "/location", label: "Location", icon: MapPin, roles: ["admin", "owner"] },
    ],
  },
  {
    label: "Fleet",
    items: [
      { to: "/garage", label: "Garage", icon: Car, roles: ["admin", "owner"] },
      { to: "/owner-drivers", label: "Drivers", icon: Users, roles: ["admin", "owner"] },
    ],
  },
  {
    label: "Control",
    items: [
      { to: "/controls", label: "Remote Controls", icon: SlidersHorizontal, roles: ["admin", "owner"] },
      { to: "/vehicle-control", label: "Vehicle Control", icon: Gauge, roles: ["admin", "owner"] },
      { to: "/remote-control", label: "Direct Control", icon: SquareTerminal, roles: ["admin", "owner"] },
    ],
  },
  {
    label: "System",
    items: [
      { to: "/admin", label: "Admin Center", icon: UserCog, roles: ["admin"] },
      { to: "/users", label: "Users", icon: Users, roles: ["admin"] },
    ],
  },
  {
    label: "Account",
    items: [
      { to: "/records", label: "My Records", icon: FileClock, roles: ["driver"] },
      { to: "/profile", label: "Profile", icon: UserRound, roles: ["driver", "owner", "admin"] },
    ],
  },
];

export default function Shell({ children }) {
  const { role, user, logout } = useAuth();
  const { connected } = useSocket();
  const [menu, setMenu] = useState(false);

  const groups = useMemo(
    () =>
      GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => i.roles.includes(role)) })).filter(
        (g) => g.items.length
      ),
    [role]
  );
  const items = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  const initials = (user?.name || user?.email || "U").slice(0, 1).toUpperCase();

  return (
    <div className="min-h-screen bg-canvas">
      <header className="sticky top-0 z-40 border-b border-line bg-canvas/95 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-[1440px] items-center gap-2 px-3 sm:px-5 lg:px-6">
          <NavLink to="/dashboard" className="flex shrink-0 items-center gap-2.5" onClick={() => setMenu(false)}>
            <img src="/brand.svg" alt="" className="h-7 w-7 rounded-[6px]" />
            <span className="leading-none">
              <span className="block text-[13px] font-medium tracking-tight text-ink">SafePilot</span>
              <span className="mt-1 hidden text-[9px] uppercase tracking-[0.16em] text-ink-3 sm:block">
                Rental Safety OS
              </span>
            </span>
          </NavLink>

          <nav className="hidden flex-1 items-center justify-center gap-0.5 lg:flex" aria-label="Primary">
            {items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                aria-label={item.label}
                title={item.label}
                className={({ isActive }) =>
                  `group relative flex h-9 w-9 items-center justify-center rounded-md transition-colors duration-150 ${
                    isActive ? "bg-accent/15 text-accent-soft" : "text-ink-3 hover:bg-white/[0.05] hover:text-ink"
                  }`
                }
              >
                <item.icon size={16} strokeWidth={1.9} />
                <span className="pointer-events-none absolute left-1/2 top-full z-50 mt-1.5 -translate-x-1/2 whitespace-nowrap rounded-[4px] border border-line bg-surface px-2 py-1 text-[10px] font-medium text-ink-2 opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                  {item.label}
                </span>
              </NavLink>
            ))}
          </nav>

          <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
            <span className="flex h-8 items-center gap-1.5 rounded-[4px] border border-line px-2">
              <Activity size={11} className={connected ? "text-emerald-400" : "text-ink-3"} />
              <span className="hidden text-[10px] font-medium uppercase tracking-[0.08em] text-ink-3 sm:inline">
                {connected ? "Live" : "Offline"}
              </span>
            </span>

            <NavLink
              to="/profile"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-line bg-white/[0.03] text-[11px] font-medium uppercase text-ink-2 transition-colors hover:border-[#464646] hover:text-ink"
              title={user?.name || user?.email || "Account"}
              aria-label="Account"
            >
              {initials}
            </NavLink>

            <button onClick={logout} className="btn btn-ghost h-8 w-8 px-0" title="Sign out" aria-label="Sign out">
              <LogOut size={14} />
            </button>

            <button
              onClick={() => setMenu((v) => !v)}
              className="btn btn-ghost h-8 w-8 px-0 lg:hidden"
              aria-label={menu ? "Close menu" : "Open menu"}
              aria-expanded={menu}
            >
              {menu ? <X size={17} /> : <Menu size={17} />}
            </button>
          </div>
        </div>

        {menu && (
          <div className="absolute inset-x-0 top-full border-t border-line bg-canvas lg:hidden">
            <nav
              className="mx-auto max-h-[65vh] w-full max-w-[1440px] space-y-4 overflow-y-auto px-3 py-4 sm:px-5"
              aria-label="Mobile"
            >
              {groups.map((group) => (
                <div key={group.label}>
                  <div className="px-1 pb-1.5 text-[9px] font-medium uppercase tracking-[0.16em] text-ink-3/80">
                    {group.label}
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {group.items.map((item) => (
                      <NavLink
                        key={item.to}
                        to={item.to}
                        onClick={() => setMenu(false)}
                        className={({ isActive }) =>
                          `flex items-center gap-2.5 rounded-md px-2.5 py-2.5 text-[12px] font-medium transition-colors ${
                            isActive ? "bg-accent/15 text-accent-soft" : "text-ink-2 hover:bg-white/[0.05] hover:text-ink"
                          }`
                        }
                      >
                        <item.icon size={15} strokeWidth={1.9} className="shrink-0 text-ink-3" />
                        <span className="truncate">{item.label}</span>
                      </NavLink>
                    ))}
                  </div>
                </div>
              ))}
            </nav>
          </div>
        )}
      </header>

      <main className="pb-4">{children}</main>
    </div>
  );
}