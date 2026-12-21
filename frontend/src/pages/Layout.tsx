import { Fragment, useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../lib/AuthContext";
import { api } from "../lib/api";
import { initials } from "../lib/ui";

const NAV_ITEMS = [
  { to: "/", label: "Dashboard", end: true },
  { to: "/products", label: "Products" },
  { to: "/clients", label: "Clients" },
  { to: "/vulnerabilities", label: "Vulnerabilities" },
  { to: "/security-tests", label: "Security testing" },
  { to: "/client-findings", label: "Client findings" },
  { to: "/integrations", label: "Integrations" },
  { to: "/database-permissions", label: "Database permissions" },
  { to: "/actions", label: "Actions" },
  { to: "/management-board", label: "Management board" },
  { to: "/reminders", label: "Reminders" },
  { to: "/notifications", label: "Notifications", badge: true },
  { to: "/employees", label: "Employees" },
  { to: "/migration", label: "Migration" },
  {
    to: "/configuration",
    label: "Configuration",
    children: [
      { to: "/configuration/categories", label: "Technology categories" },
      { to: "/configuration/technologies", label: "Technologies" },
      { to: "/configuration/dependencies", label: "Dependencies" },
      { to: "/configuration/database-types", label: "Database types" },
      { to: "/configuration/vulnerability-categories", label: "Vulnerability categories" },
      { to: "/configuration/roles", label: "Roles" },
    ],
  },
];

export function Layout() {
  const { user, signOut } = useAuth();
  const [unreadCount, setUnreadCount] = useState(0);
  const location = useLocation();

  useEffect(() => {
    api
      .countUnreadNotifications()
      .then((res) => setUnreadCount(res.count))
      .catch(() => undefined);
  }, []);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <span className="sidebar-brand-mark">ST</span>
          SecureTrack
        </div>
        <nav className="sidebar-nav">
          {NAV_ITEMS.map((item) => (
            <Fragment key={item.to}>
              <NavLink
                to={item.to}
                end={item.end}
                className={({ isActive }) => (isActive ? "active" : undefined)}
              >
                {item.label}
                {item.badge && unreadCount > 0 && <span className="nav-badge">{unreadCount}</span>}
              </NavLink>
              {item.children && location.pathname.startsWith(item.to) &&
                item.children.map((child) => (
                  <NavLink
                    key={child.to}
                    to={child.to}
                    className={({ isActive }) => (isActive ? "sidebar-subnav-link active" : "sidebar-subnav-link")}
                  >
                    {child.label}
                  </NavLink>
                ))}
            </Fragment>
          ))}
        </nav>
        <div className="sidebar-footer">
          {user && (
            <div className="sidebar-user">
              <span className="sidebar-user-avatar">{initials(user.displayName)}</span>
              <div>
                <div className="sidebar-user-name">{user.displayName}</div>
                <div className="sidebar-user-role">@{user.username}</div>
              </div>
            </div>
          )}
          <button type="button" className="btn btn-secondary btn-sm btn-block" onClick={() => signOut()}>
            Sign out
          </button>
        </div>
      </aside>
      <main className="app-main">
        <Outlet />
      </main>
    </div>
  );
}
