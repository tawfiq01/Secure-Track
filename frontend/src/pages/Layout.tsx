import { Fragment, useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../lib/AuthContext";
import { useTheme } from "../lib/ThemeContext";
import { api } from "../lib/api";
import { initials } from "../lib/ui";
import { BrandMark } from "../components/BrandMark";

function SunIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M2 12h2M20 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
      <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z" />
    </svg>
  );
}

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
      { to: "/configuration/branding", label: "Branding" },
    ],
  },
];

export function Layout() {
  const { user, signOut } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [unreadCount, setUnreadCount] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();

  // The sidebar is an off-canvas drawer below 900px (global.css): close it
  // whenever a nav link is followed, and on Escape.
  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  useEffect(() => {
    api
      .countUnreadNotifications()
      .then((res) => setUnreadCount(res.count))
      .catch(() => undefined);
  }, []);

  return (
    <div className="app-shell">
      <header className="mobile-topbar">
        <button
          type="button"
          className="mobile-menu-button"
          aria-label="Open menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(true)}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
        <div className="mobile-topbar-brand">
          <BrandMark />
          SecureTrack
        </div>
        {unreadCount > 0 && <span className="nav-badge">{unreadCount}</span>}
      </header>
      <button
        type="button"
        className={menuOpen ? "sidebar-backdrop open" : "sidebar-backdrop"}
        aria-label="Close menu"
        onClick={() => setMenuOpen(false)}
      />
      <aside className={menuOpen ? "sidebar open" : "sidebar"}>
        <div className="sidebar-brand">
          <BrandMark />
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
          <div className="sidebar-footer-actions">
            <button type="button" className="btn btn-secondary btn-sm btn-block" onClick={toggleTheme}>
              {theme === "dark" ? <SunIcon /> : <MoonIcon />}
              {theme === "dark" ? "Light mode" : "Dark mode"}
            </button>
            <NavLink to="/account" className="btn btn-secondary btn-sm btn-block">
              Change password
            </NavLink>
          </div>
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
